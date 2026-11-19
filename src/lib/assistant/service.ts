import { assistantConfig } from "./config";
import { assistantDb } from "./db";
import {
  extractConversationState,
  generateDeterministicReply,
  isComplaintMessage,
  getShowroomCallLink,
} from "./mock-engine";
import { AssistantChatRequest, AssistantChatResponse, BookingAction } from "./types";
import { searchKnowledge } from "./rag/retrieval";
import {
  buildGroundedSystemPrompt,
  formatSourcesForResponse,
  buildInsufficientEvidenceReply,
  isSufficientEvidence,
  FormattedSource,
} from "./rag/grounding";
import type { RetrievalResult } from "./rag/types";
import {
  calculateUsageCost,
  createPricingSnapshot,
  estimateReservationCost,
  getModelPricingRates,
} from "./pricing";
import { sendBudgetAlertNotification } from "./integrations";

/**
 * Core AI Sales Assistant Service:
 * - Saves customer questions and assistant replies to private conversation records.
 * - Handles conversational in-chat appointment booking (America/New_York time).
 * - Real RAG: Grounds all responses in verified published CMS knowledge chunks.
 * - Handles staff takeover: when staff is active, automated replies are paused.
 * - Privacy Guardrail: Filters contact information (phone, email, address) and photo data
 *   from external model payloads.
 * - Fallback to deterministic mock engine whenever external API key is unset or provider is 'mock'.
 */

// In-flight concurrency deduplication map for identical request IDs
const inFlightRequests = new Map<string, Promise<AssistantChatResponse>>();

export async function processAssistantChat(
  req: AssistantChatRequest,
): Promise<AssistantChatResponse> {
  const dedupeKey = req.requestId || req.clientMessageId;
  if (dedupeKey) {
    const active = inFlightRequests.get(dedupeKey);
    if (active) {
      // Parallel duplicate request arrived while first request is still in flight:
      // Await and share the exact same execution promise (no duplicate OpenAI calls or DB records)
      return await active;
    }

    const promise = executeAssistantChat(req, dedupeKey);
    inFlightRequests.set(dedupeKey, promise);
    try {
      return await promise;
    } finally {
      inFlightRequests.delete(dedupeKey);
    }
  }

  const generatedId = "req_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
  return executeAssistantChat(req, generatedId);
}

async function executeAssistantChat(
  req: AssistantChatRequest,
  callRequestId: string,
): Promise<AssistantChatResponse> {
  const sessionToken = req.sessionToken || "default_session";
  const conv = req.conversationId
    ? await assistantDb.getConversation(req.conversationId)
    : await assistantDb.getOrCreateConversation(sessionToken);

  const conversationId = conv ? conv.id : (await assistantDb.getOrCreateConversation(sessionToken)).id;

  // Idempotency: check if request with this ID was already processed in DB
  if (req.requestId || req.clientMessageId) {
    const existingUsage = await assistantDb.getUsageRecordByRequestId(callRequestId);
    if (existingUsage && existingUsage.status === "completed") {
      const convMessages = await assistantDb.getMessages(conversationId);
      const lastAssistantMsg = [...convMessages].reverse().find((m) => m.sender === "assistant");
      if (lastAssistantMsg) {
        return {
          ok: true,
          reply: lastAssistantMsg.content,
          conversationId,
          sessionToken,
          status: conv?.status || "active",
          mode: "live",
          provider: existingUsage.provider,
          requestId: callRequestId,
          clientMessageId: req.clientMessageId,
          assistantMessageId: lastAssistantMsg.id,
          links: (lastAssistantMsg.metadata?.links as unknown[]) as AssistantChatResponse["links"],
          suggestedActions: (lastAssistantMsg.metadata?.suggestedActions as string[]) || [],
          usage: {
            inputTokens: existingUsage.inputTokens,
            cachedInputTokens: existingUsage.cachedInputTokens,
            outputTokens: existingUsage.outputTokens,
            totalTokens: existingUsage.totalTokens,
            isUsageUnknown: existingUsage.isUsageUnknown,
          },
          estimatedCostUsd: existingUsage.estimatedCostUsd,
        };
      }
    }
  }

  // 1. Check if conversation is in human takeover mode
  const activeHandoff = await assistantDb.getActiveHandoff(conversationId);
  const isTakeover = conv?.status === "staff_takeover" || !!activeHandoff;

  // 2. Record user message in DB
  const userRecord = await assistantDb.addMessage(conversationId, "user", req.message, {
    clientMessageId: req.clientMessageId,
  });

  // 3. If in human takeover mode, pause automated assistant replies
  if (isTakeover) {
    const callLink = getShowroomCallLink();
    return {
      ok: true,
      reply:
        "A Newington showroom team member has taken over this conversation to assist you personally. Please hold on while they reply.",
      conversationId,
      sessionToken,
      status: "staff_takeover",
      isStaffTakeover: true,
      mode: "live",
      provider: "Human Staff Takeover",
      userMessageId: userRecord.id,
      clientMessageId: req.clientMessageId,
      links: [{ label: callLink.label, href: callLink.href }],
    };
  }

  // 3b. Retrieve past messages from DB to construct rich conversational history (preserving bookingAction metadata across turns)
  const dbMessages = await assistantDb.getMessages(conversationId);
  // Exclude the user message we just saved at step 2 (index dbMessages.length - 1)
  const pastDbMessages = dbMessages.slice(0, -1).map((m) => ({
    role: m.sender as "user" | "assistant" | "system",
    content: m.content,
    bookingAction: m.metadata?.bookingAction as BookingAction | undefined,
  }));

  const effectiveHistory = pastDbMessages.length > 0 ? pastDbMessages : (req.history || []);

  // 3c. Perform Real RAG Retrieval over PostgreSQL full-text knowledge chunks
  let retrieval: RetrievalResult = { query: req.message, chunks: [], sources: [], isSufficient: false };
  try {
    retrieval = await searchKnowledge(req.message, 4);
  } catch (ragErr) {
    console.warn("[Assistant Service] RAG retrieval warning:", ragErr);
  }

  const sourcesUsed: FormattedSource[] = formatSourcesForResponse(retrieval.chunks);

  // 4. Check budget controls & concurrency reservation before calling provider
  const budgetStatus = await assistantDb.getBudgetStatus();
  if (!budgetStatus.enabled) {
    const callLink = getShowroomCallLink();
    return {
      ok: true,
      reply:
        "Our automated assistant is temporarily paused for catalog and policy updates. Our Newington specialists are on hand to help you directly at " +
        callLink.display +
        " or via the estimate request form.",
      conversationId,
      sessionToken,
      status: "active",
      mode: "mock",
      provider: "Rules Fallback (Assistant Paused)",
      links: [
        { label: "Request a Free Estimate", href: "/request-quote" },
        { label: callLink.label, href: callLink.href },
      ],
      suggestedActions: ["Request an estimate", "Talk to our team"],
      estimateAction: {
        service: "other",
        label: "Request an Estimate",
        notes: "Inquiry during assistant scheduled pause.",
      },
      sourcesUsed: [],
    };
  }

  const model = assistantConfig.model || "gpt-4o-mini";
  const reservedCost = estimateReservationCost(model);
  const provider = assistantConfig.provider;
  const apiKey = assistantConfig.apiKey;

  let isBudgetExceeded = false;
  if (provider !== "mock" && apiKey) {
    const reservation = await assistantDb.reserveBudgetOrBlock({
      requestId: callRequestId,
      conversationId,
      provider,
      model,
      reservedCostUsd: reservedCost,
      rates: getModelPricingRates(model),
    });

    if (!reservation.allowed) {
      isBudgetExceeded = true;
      sendBudgetAlertNotification("exceeded_100", reservation.budgetStatus).catch(() => {});
    } else if (reservation.budgetStatus.isWarning80) {
      sendBudgetAlertNotification("warning_80", reservation.budgetStatus).catch(() => {});
    }
  }

  let response: AssistantChatResponse;

  if (provider === "mock" || !apiKey || isBudgetExceeded) {
    if (isBudgetExceeded) {
      const callLink = getShowroomCallLink();
      const fallback = buildInsufficientEvidenceReply(req.message);
      response = {
        ok: true,
        reply:
          "Thank you for contacting Kitchen & Flooring Depot! To ensure you receive accurate pricing, material availability, and expert design guidance, our Newington showroom specialists prepare every project estimate personally. You can submit your project details below for a free estimate or speak directly with our design team at " +
          callLink.display +
          ". We look forward to working with you on your home improvement project!",
        links: [
          { label: "Request a Free Estimate", href: "/request-quote" },
          { label: callLink.label, href: callLink.href },
          ...fallback.links.slice(0, 2),
        ],
        suggestedActions: ["Request an estimate", "Call our showroom", "Book showroom visit"],
        estimateAction: {
          service: "other",
          label: "Request an Estimate",
          notes: "Customer inquiry routed to staff estimate intake.",
        },
        mode: "mock",
        provider: "Staff Estimate & Showroom Fallback",
        sourcesUsed: [],
      };
    } else {
      // Check if query is completely unknown to both KFD keywords and RAG
      const qLower = req.message.toLowerCase();
      const isKnownDomain =
        qLower.includes("kitchen") ||
        qLower.includes("floor") ||
        qLower.includes("counter") ||
        qLower.includes("granite") ||
        qLower.includes("quartz") ||
        qLower.includes("marble") ||
        qLower.includes("cabinet") ||
        qLower.includes("vanit") ||
        qLower.includes("tile") ||
        qLower.includes("hardwood") ||
        qLower.includes("vinyl") ||
        qLower.includes("laminate") ||
        qLower.includes("remodel") ||
        qLower.includes("estimate") ||
        qLower.includes("quote") ||
        qLower.includes("book") ||
        qLower.includes("appointment") ||
        qLower.includes("schedule") ||
        qLower.includes("visit") ||
        qLower.includes("measure") ||
        qLower.includes("team") ||
        qLower.includes("human") ||
        qLower.includes("talk") ||
        qLower.includes("call") ||
        qLower.includes("phone") ||
        qLower.includes("hour") ||
        qLower.includes("address") ||
        qLower.includes("where") ||
        qLower.includes("hi") ||
        qLower.includes("hello") ||
        qLower.includes("price") ||
        qLower.includes("cost") ||
        qLower.includes("faq");

      const hasInFlightBooking = effectiveHistory.some(
        (m) => m.bookingAction && m.bookingAction.step !== "confirmed",
      );

      const sufficient = isSufficientEvidence(retrieval);

      if (!isKnownDomain && !hasInFlightBooking && !sufficient) {
        const fallback = buildInsufficientEvidenceReply(req.message);
        response = {
          ok: true,
          reply: fallback.reply,
          links: fallback.links,
          suggestedActions: fallback.suggestedActions,
          mode: "mock",
          provider: "KFD Grounded Knowledge Engine",
          sourcesUsed: [],
        };
      } else {
        response = await generateDeterministicReply(req.message, effectiveHistory, conversationId);
        // Append retrieved sources to links if not already present
        const existingHrefs = new Set((response.links || []).map((l) => l.href));
        const extraLinks = sourcesUsed
          .filter((s) => !existingHrefs.has(s.urlPath))
          .map((s) => ({ label: s.title, href: s.urlPath }));

        response.links = [...(response.links || []), ...extraLinks].slice(0, 4);
        response.sourcesUsed = sourcesUsed;
      }
    }
  } else {
    try {
      if (provider === "openai") {
        response = await callOpenAICompatible(
          req,
          apiKey,
          "https://api.openai.com/v1",
          retrieval,
          conversationId,
          callRequestId,
        );
      } else if (provider === "gemini") {
        response = await callGeminiCompatible(req, apiKey, retrieval, conversationId);
      } else if (provider === "anthropic") {
        response = await callAnthropicCompatible(req, apiKey, retrieval, conversationId);
      } else {
        response = await generateDeterministicReply(req.message, effectiveHistory, conversationId);
        response.sourcesUsed = sourcesUsed;
      }
    } catch (err: unknown) {
      await assistantDb.releaseUsageReservation(callRequestId);
      console.error("[Assistant Service] External provider error, falling back to mock engine:", err);
      response = await generateDeterministicReply(req.message, effectiveHistory, conversationId);
      response.sourcesUsed = sourcesUsed;
    }
  }

  // 4b. Strip unrelated promotional actions if this message is a confirmed appointment or customer complaint
  const isConfirmed = response.bookingAction?.step === "confirmed";
  const isComplaint = isComplaintMessage(req.message);
  if (isConfirmed || isComplaint) {
    response.estimateAction = undefined;
    if (isConfirmed) {
      response.suggestedActions = ["Directions to Showroom", "Call Showroom Directly"];
    }
  }

  // 5. Save assistant reply in DB with sourcesUsed metadata
  const assistantRecord = await assistantDb.addMessage(conversationId, "assistant", response.reply, {
    links: response.links,
    suggestedActions: response.suggestedActions,
    estimateAction: response.estimateAction,
    bookingAction: response.bookingAction,
    sourcesUsed: response.sourcesUsed || sourcesUsed,
    usage: response.usage,
    estimatedCostUsd: response.estimatedCostUsd,
  });

  // 6. Update project summary in conversation record if extracted from state
  const state = extractConversationState(req.message, effectiveHistory);
  if (state.room || state.service !== "other" || state.statedBudget || state.location || state.timeline) {
    const summaryParts: string[] = [];
    if (state.room) summaryParts.push(`Room: ${state.room}`);
    if (state.service !== "other") summaryParts.push(`Service: ${state.service}`);
    if (state.style) summaryParts.push(`Style: ${state.style}`);
    if (state.statedBudget || state.budget) summaryParts.push(`Budget: ${state.statedBudget || state.budget}`);
    if (state.location) summaryParts.push(`Location: ${state.location}`);
    if (state.timeline) summaryParts.push(`Timeline: ${state.timeline}`);

    const summary = summaryParts.join(" | ");
    await assistantDb.updateConversationSummary(conversationId, summary, {
      customerRoom: state.room,
      customerService: state.service,
      customerStyle: state.style,
      statedBudget: state.statedBudget,
      customerLocation: state.location,
      customerTimeline: state.timeline,
      statedSize: state.dimensions,
    });
  }

  return {
    ...response,
    conversationId,
    sessionToken,
    status: "active",
    userMessageId: userRecord.id,
    assistantMessageId: assistantRecord.id,
    clientMessageId: req.clientMessageId,
    requestId: callRequestId,
  };
}

/**
 * Strips phone numbers, email addresses, and street addresses to protect customer privacy.
 */
function sanitizePiiForLlm(text: string): string {
  return text
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[EMAIL_REDACTED]")
    .replace(/\b(?:\+?1[-.\s]?)?\(?[2-9]\d{2}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, "[PHONE_REDACTED]")
    .replace(/\b\d+\s+([A-Za-z]+|[A-Za-z]+\s+[A-Za-z]+)\s+(Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way)\b/gi, "[ADDRESS_REDACTED]");
}

async function callOpenAICompatible(
  req: AssistantChatRequest,
  apiKey: string,
  baseUrl: string,
  retrieval: RetrievalResult,
  conversationId?: string,
  callRequestId?: string,
): Promise<AssistantChatResponse> {
  const model = assistantConfig.model || "gpt-4o-mini";
  const sanitizedMessage = sanitizePiiForLlm(req.message);
  const sourcesUsed = formatSourcesForResponse(retrieval.chunks);

  const messages = [
    { role: "system", content: buildGroundedSystemPrompt(retrieval) },
    ...(req.history || []).slice(-6).map((m) => ({
      role: m.role === "staff" ? "assistant" : m.role,
      content: sanitizePiiForLlm(m.content),
    })),
    { role: "user", content: sanitizedMessage },
  ];

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.2,
      max_tokens: 450,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    if (callRequestId) {
      await assistantDb.releaseUsageReservation(callRequestId);
    }
    throw new Error(`OpenAI API error: ${res.statusText}`);
  }

  const json = await res.json();
  const reply = json.choices?.[0]?.message?.content || "";
  const mockFallback = await generateDeterministicReply(req.message, req.history, conversationId);

  // Extract usage & compute cost using official rates
  const rawUsage = json.usage
    ? {
        promptTokens: json.usage.prompt_tokens,
        cachedTokens: json.usage.prompt_tokens_details?.cached_tokens ?? 0,
        completionTokens: json.usage.completion_tokens,
        totalTokens: json.usage.total_tokens,
      }
    : null;

  const pricingSnapshot = createPricingSnapshot("openai", model);
  const costResult = calculateUsageCost(rawUsage, pricingSnapshot);

  if (callRequestId && conversationId) {
    await assistantDb.reconcileUsage({
      requestId: callRequestId,
      providerRequestId: json.id || res.headers.get("x-request-id") || callRequestId,
      inputTokens: costResult.inputTokens,
      cachedInputTokens: costResult.cachedInputTokens,
      outputTokens: costResult.outputTokens,
      totalTokens: costResult.totalTokens,
      isUsageUnknown: costResult.isUsageUnknown,
      estimatedCostUsd: costResult.estimatedCostUsd,
    });
  }

  return {
    ok: true,
    reply,
    mode: "live",
    provider: `OpenAI (${model})`,
    links: mockFallback.links,
    suggestedActions: mockFallback.suggestedActions,
    estimateAction: mockFallback.estimateAction,
    bookingAction: mockFallback.bookingAction,
    sourcesUsed,
    usage: {
      inputTokens: costResult.inputTokens,
      cachedInputTokens: costResult.cachedInputTokens,
      outputTokens: costResult.outputTokens,
      totalTokens: costResult.totalTokens,
      isUsageUnknown: costResult.isUsageUnknown,
    },
    estimatedCostUsd: costResult.estimatedCostUsd,
  };
}

async function callGeminiCompatible(
  req: AssistantChatRequest,
  apiKey: string,
  retrieval: RetrievalResult,
  conversationId?: string,
): Promise<AssistantChatResponse> {
  const model = assistantConfig.model || "gemini-1.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const sanitizedMessage = sanitizePiiForLlm(req.message);
  const prompt = `${buildGroundedSystemPrompt(retrieval)}\n\nUser Question: ${sanitizedMessage}`;
  const sourcesUsed = formatSourcesForResponse(retrieval.chunks);

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 450, temperature: 0.2 },
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`Gemini API error: ${res.statusText}`);
  }

  const json = await res.json();
  const reply = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const mockFallback = await generateDeterministicReply(req.message, req.history, conversationId);

  return {
    ok: true,
    reply,
    mode: "live",
    provider: `Google Gemini (${model})`,
    links: mockFallback.links,
    suggestedActions: mockFallback.suggestedActions,
    estimateAction: mockFallback.estimateAction,
    bookingAction: mockFallback.bookingAction,
    sourcesUsed,
  };
}

async function callAnthropicCompatible(
  req: AssistantChatRequest,
  apiKey: string,
  retrieval: RetrievalResult,
  conversationId?: string,
): Promise<AssistantChatResponse> {
  const model = assistantConfig.model || "claude-3-5-haiku-20241022";
  const sanitizedMessage = sanitizePiiForLlm(req.message);
  const sourcesUsed = formatSourcesForResponse(retrieval.chunks);

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 450,
      system: buildGroundedSystemPrompt(retrieval),
      messages: [
        ...(req.history || []).slice(-4).map((m) => ({
          role: m.role === "assistant" || m.role === "staff" ? ("assistant" as const) : ("user" as const),
          content: sanitizePiiForLlm(m.content),
        })),
        { role: "user", content: sanitizedMessage },
      ],
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`Anthropic API error: ${res.statusText}`);
  }

  const json = await res.json();
  const reply = json.content?.[0]?.text || "";
  const mockFallback = await generateDeterministicReply(req.message, req.history, conversationId);

  return {
    ok: true,
    reply,
    mode: "live",
    provider: `Anthropic (${model})`,
    links: mockFallback.links,
    suggestedActions: mockFallback.suggestedActions,
    estimateAction: mockFallback.estimateAction,
    bookingAction: mockFallback.bookingAction,
    sourcesUsed,
  };
}
