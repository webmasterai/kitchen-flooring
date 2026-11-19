import { NextResponse } from "next/server";
import { assistantConfig } from "@/lib/assistant/config";
import { assistantDb, StorageUnavailableError } from "@/lib/assistant/db";
import { processAssistantChat } from "@/lib/assistant/service";
import { AssistantChatRequest } from "@/lib/assistant/types";
import { getCurrentSession } from "@/lib/cms-auth";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp, hashIp } from "@/lib/security";

export const runtime = "nodejs";

// GET: Fetch recent messages and status for a conversation (used for polling live staff replies)
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const conversationId = searchParams.get("conversationId");
    const sessionToken = searchParams.get("sessionToken") || request.headers.get("x-session-token");

    if (!conversationId) {
      return NextResponse.json({ ok: false, error: "Missing conversationId" }, { status: 400 });
    }

    const conv = await assistantDb.getConversation(conversationId);
    if (!conv) {
      return NextResponse.json({ ok: false, error: "Conversation not found" }, { status: 404 });
    }

    // Protection: another visitor cannot read this conversation
    const cmsSession = await getCurrentSession();
    if (!cmsSession && (!sessionToken || conv.sessionToken !== sessionToken)) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized access to conversation." },
        { status: 403 },
      );
    }

    const after = searchParams.get("after");
    const messages = await assistantDb.getMessages(conversationId, after || undefined);
    const activeHandoff = await assistantDb.getActiveHandoff(conversationId);

    let handoffState: "none" | "waiting" | "assigned" | "active" = "none";
    let assignedStaff: string | undefined = undefined;

    if (conv.status === "staff_takeover" || activeHandoff?.status === "active") {
      handoffState = "active";
      assignedStaff = activeHandoff?.staffName || (conv.metadata?.assignedStaff as string) || "Showroom Specialist";
    } else if (conv.status === "needs_staff") {
      if (conv.metadata?.assignedStaff || conv.metadata?.assignedTo) {
        handoffState = "assigned";
        assignedStaff = String(conv.metadata.assignedStaff || conv.metadata.assignedTo);
      } else {
        handoffState = "waiting";
      }
    }

    return NextResponse.json({
      ok: true,
      status: conv.status,
      isStaffTakeover: conv.status === "staff_takeover",
      handoffState,
      assignedStaff,
      projectSummary: conv.projectSummary,
      serverTime: Date.now(),
      messages: messages.map((m) => ({
        id: m.id,
        role: m.sender,
        content: m.content,
        createdAt: new Date(m.createdAt).getTime(),
        staffName: m.staffName,
        links: (m.metadata?.links as unknown[]) || [],
        suggestedActions: (m.metadata?.suggestedActions as string[]) || [],
        estimateAction: m.metadata?.estimateAction || undefined,
        bookingAction: m.metadata?.bookingAction || undefined,
      })),
    });
  } catch (err: unknown) {
    if (err instanceof StorageUnavailableError || (err instanceof Error && err.name === "StorageUnavailableError")) {
      return NextResponse.json(
        {
          ok: false,
          error: "Assistant storage is temporarily unavailable. Please call our showroom at (860) 757-3330.",
          storageUnavailable: true,
        },
        { status: 503, headers: { "Retry-After": "30" } },
      );
    }
    console.error("[API Assistant Chat GET Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to load messages." }, { status: 500 });
  }
}

// POST: Send a message to the assistant
export async function POST(request: Request) {
  try {
    const ip = clientIp(request.headers);
    const limited = rateLimit(
      `assistant:${hashIp(ip)}`,
      assistantConfig.rateLimitMaxRequests,
      assistantConfig.rateLimitWindowMs,
    );

    if (!limited.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: "You have sent too many requests. Please wait a moment or call our showroom at (860) 757-3330.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil((limited.resetAt - Date.now()) / 1000)),
          },
        },
      );
    }

    let body: AssistantChatRequest;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { ok: false, error: "Invalid JSON request format." },
        { status: 400 },
      );
    }

    const message = (body.message || "").trim();
    if (!message) {
      return NextResponse.json(
        { ok: false, error: "Message cannot be empty." },
        { status: 400 },
      );
    }

    if (message.length > assistantConfig.maxQueryLength) {
      return NextResponse.json(
        {
          ok: false,
          error: `Message is too long (maximum ${assistantConfig.maxQueryLength} characters).`,
        },
        { status: 400 },
      );
    }

    if (body.conversationId) {
      const conv = await assistantDb.getConversation(body.conversationId);
      if (!conv) {
        return NextResponse.json({ ok: false, error: "Conversation not found." }, { status: 404 });
      }
      const cmsSession = await getCurrentSession();
      if (!cmsSession && (!body.sessionToken || conv.sessionToken !== body.sessionToken)) {
        return NextResponse.json(
          { ok: false, error: "Unauthorized: Invalid conversation session token." },
          { status: 403 },
        );
      }
    }

    const response = await processAssistantChat({
      message,
      conversationId: body.conversationId,
      sessionToken: body.sessionToken,
      clientMessageId: body.clientMessageId,
      requestId: body.requestId,
      history: body.history || [],
      currentPath: body.currentPath,
    });

    return NextResponse.json(response);
  } catch (err: unknown) {
    if (err instanceof StorageUnavailableError || (err instanceof Error && err.name === "StorageUnavailableError")) {
      console.warn("[API Assistant Chat] Storage unavailable (fail-closed active):", (err as Error)?.message);
      return NextResponse.json(
        {
          ok: false,
          error: "The assistant service is temporarily undergoing maintenance or storage connection is unavailable. Please submit an estimate on our contact page or call our showroom directly at (860) 757-3330.",
          storageUnavailable: true,
        },
        { status: 503, headers: { "Retry-After": "30" } },
      );
    }
    console.error("[API Assistant Chat Error]:", err);
    return NextResponse.json(
      {
        ok: false,
        error: "Assistant is momentarily unavailable. You can always submit an estimate on our contact page or call (860) 757-3330.",
      },
      { status: 500 },
    );
  }
}
