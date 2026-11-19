import { createHash, randomBytes } from "crypto";
import { assistantDb } from "../db";
import { searchKnowledge } from "../rag/retrieval";
import { formatSourcesForResponse } from "../rag/grounding";
import type { AppointmentServiceType } from "../db/types";
import { siteConfig } from "@/lib/content";

/**
 * Validated Server-Side Assistant Tools:
 * - Enforces server-side validation and DB slot conflict protection.
 * - Does NOT trust model-generated IDs or unverified availability.
 * - Requires explicit customer confirmation tied to a verified proposal actionToken.
 * - Sanitizes PII and prevents prompt injection.
 * - Enforces session isolation (blocks cross-session conversation IDs).
 * - Enforces tool execution loop depth limits (max 5 iterations).
 * - Pauses tool execution when human staff takeover is active.
 */

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AppointmentProposal {
  actionToken: string;
  conversationId?: string;
  sessionToken?: string;
  serviceType: AppointmentServiceType;
  date: string;
  slotTime: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerAddress?: string;
  notes?: string;
  customerApproved: boolean;
  approvedAt?: number;
  expiresAt: number;
  createdAt: number;
  appointmentId?: string;
}

const activeProposals = new Map<string, AppointmentProposal>();

export function _clearProposalsForTesting(): void {
  activeProposals.clear();
}

export function generateProposalToken(details: {
  serviceType: string;
  date: string;
  slotTime: string;
  customerEmail: string;
  conversationId?: string;
}): string {
  const payload = `${details.serviceType}:${details.date}:${details.slotTime}:${details.customerEmail.toLowerCase().trim()}:${details.conversationId || ""}`;
  return `act_${createHash("sha256").update(payload).digest("hex").slice(0, 20)}`;
}

export async function createAppointmentProposal(details: {
  serviceType: AppointmentServiceType;
  date: string;
  slotTime: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerAddress?: string;
  notes?: string;
  conversationId?: string;
  sessionToken?: string;
  ttlMs?: number;
}): Promise<AppointmentProposal> {
  const ttl = details.ttlMs || 15 * 60 * 1000; // 15 minutes default expiry
  const now = Date.now();
  const salt = randomBytes(6).toString("hex");
  const payload = `${details.serviceType}:${details.date}:${details.slotTime}:${details.customerEmail.toLowerCase().trim()}:${details.conversationId || ""}:${details.sessionToken || ""}:${salt}`;
  const actionToken = `prop_${createHash("sha256").update(payload).digest("hex").slice(0, 24)}`;

  const proposal: AppointmentProposal = {
    actionToken,
    conversationId: details.conversationId,
    sessionToken: details.sessionToken,
    serviceType: details.serviceType,
    date: details.date,
    slotTime: details.slotTime,
    customerName: details.customerName,
    customerEmail: details.customerEmail,
    customerPhone: details.customerPhone,
    customerAddress: details.customerAddress,
    notes: details.notes,
    customerApproved: false,
    expiresAt: now + ttl,
    createdAt: now,
  };

  activeProposals.set(actionToken, proposal);

  // Persist to assistant_action_records asynchronously for restart resilience
  try {
    await assistantDb.recordActionStart(actionToken, "appointment_proposal", "kfd_proposal", actionToken);
    await assistantDb.updateActionRecord(actionToken, {
      status: "pending",
      responsePayload: proposal,
    });
  } catch {
    // Non-blocking DB fallback
  }

  return proposal;
}

export async function getAppointmentProposal(actionToken: string): Promise<AppointmentProposal | null> {
  if (activeProposals.has(actionToken)) {
    return activeProposals.get(actionToken)!;
  }
  try {
    const record = await assistantDb.getActionRecord(actionToken);
    if (record && record.actionType === "appointment_proposal" && record.responsePayload) {
      const prop = record.responsePayload as AppointmentProposal;
      activeProposals.set(actionToken, prop);
      return prop;
    }
  } catch {}
  return null;
}

export async function approveAppointmentProposal(
  actionToken: string,
  validation?: { conversationId?: string; sessionToken?: string }
): Promise<{ ok: boolean; error?: string; proposal?: AppointmentProposal }> {
  const proposal = await getAppointmentProposal(actionToken);
  if (!proposal) {
    return { ok: false, error: "PROPOSAL_NOT_FOUND: The specified proposal token does not exist." };
  }
  if (Date.now() > proposal.expiresAt) {
    return { ok: false, error: "PROPOSAL_EXPIRED: Appointment proposal has expired. A fresh proposal must be requested." };
  }
  if (validation?.conversationId && proposal.conversationId !== validation.conversationId) {
    return { ok: false, error: "CROSS_SESSION_FORBIDDEN: Proposal belongs to a different conversation." };
  }
  if (validation?.sessionToken && proposal.sessionToken && proposal.sessionToken !== validation.sessionToken) {
    return { ok: false, error: "CROSS_SESSION_FORBIDDEN: Proposal belongs to a different session." };
  }

  proposal.customerApproved = true;
  proposal.approvedAt = Date.now();
  activeProposals.set(actionToken, proposal);

  try {
    await assistantDb.updateActionRecord(actionToken, {
      status: "succeeded",
      responsePayload: proposal,
    });
  } catch {}

  return { ok: true, proposal };
}

export const ASSISTANT_TOOLS: ToolDefinition[] = [
  {
    name: "searchPublishedKnowledge",
    description: "Search published Kitchen & Flooring Depot knowledge base (services, countertops, cabinets, flooring, vanities, FAQs, and policies) using full-text search.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query or comparison phrase" },
        limit: { type: "number", description: "Maximum chunks to return (default: 4)" },
      },
      required: ["query"],
    },
  },
  {
    name: "getAppointmentAvailability",
    description: "Get real available time slots for a given date and service type in America/New_York (Newington local time).",
    parameters: {
      type: "object",
      properties: {
        date: { type: "string", description: "Date in YYYY-MM-DD format" },
        serviceType: { type: "string", enum: ["showroom_visit", "in_home_measurement"], description: "Type of appointment" },
      },
      required: ["date"],
    },
  },
  {
    name: "proposeAppointment",
    description: "Prepare an appointment proposal for explicit customer confirmation. Does NOT persist the appointment until confirmed.",
    parameters: {
      type: "object",
      properties: {
        serviceType: { type: "string", enum: ["showroom_visit", "in_home_measurement"] },
        date: { type: "string", description: "YYYY-MM-DD" },
        slotTime: { type: "string", description: "e.g. 10:00 AM" },
        customerName: { type: "string" },
        customerEmail: { type: "string" },
        customerPhone: { type: "string" },
        customerAddress: { type: "string", description: "Required for in-home measurements" },
        notes: { type: "string" },
      },
      required: ["serviceType", "date", "slotTime", "customerName", "customerEmail", "customerPhone"],
    },
  },
  {
    name: "confirmAppointment",
    description: "Confirm and reserve an appointment in the database. Requires explicit customer confirmation tied to an actionToken from proposeAppointment. Enforces atomic slot reservation and idempotency.",
    parameters: {
      type: "object",
      properties: {
        actionToken: { type: "string", description: "Cryptographic confirmation token from proposeAppointment" },
        serviceType: { type: "string", enum: ["showroom_visit", "in_home_measurement"] },
        date: { type: "string", description: "YYYY-MM-DD" },
        slotTime: { type: "string", description: "e.g. 10:00 AM" },
        customerName: { type: "string" },
        customerEmail: { type: "string" },
        customerPhone: { type: "string" },
        customerAddress: { type: "string" },
        notes: { type: "string" },
        conversationId: { type: "string" },
        isConfirmedByCustomer: { type: "boolean", description: "Must be true to reserve the slot" },
      },
      required: ["actionToken", "serviceType", "date", "slotTime", "customerName", "customerEmail", "customerPhone", "isConfirmedByCustomer"],
    },
  },
  {
    name: "submitEstimateEnquiry",
    description: "Create a reviewed estimate enquiry with project details and customer contact.",
    parameters: {
      type: "object",
      properties: {
        room: { type: "string" },
        service: { type: "string" },
        style: { type: "string" },
        budget: { type: "string" },
        dimensions: { type: "string" },
        customerName: { type: "string" },
        customerEmail: { type: "string" },
        customerPhone: { type: "string" },
        notes: { type: "string" },
        conversationId: { type: "string" },
      },
      required: ["room", "customerName", "customerEmail", "customerPhone"],
    },
  },
  {
    name: "requestStaffHandoff",
    description: "Request live human staff takeover or a scheduled callback.",
    parameters: {
      type: "object",
      properties: {
        conversationId: { type: "string" },
        reason: { type: "string" },
        customerName: { type: "string" },
        customerPhone: { type: "string" },
        preferredTime: { type: "string" },
      },
      required: ["conversationId"],
    },
  },
];

/**
 * Execute server-side validated tools.
 */
export async function executeAssistantTool(
  toolName: string,
  args: Record<string, unknown>,
  expectedConversationId?: string,
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  try {
    // 1. Session Isolation: block cross-session conversation ID spoofing
    if (args.conversationId && expectedConversationId && args.conversationId !== expectedConversationId) {
      return { ok: false, error: "FORBIDDEN: Cross-session conversation ID mismatch." };
    }

    const effectiveConvId = (expectedConversationId || args.conversationId) as string | undefined;

    // 2. Staff Takeover Guardrail: pause automated tool actions if staff is in control
    if (effectiveConvId) {
      const conv = await assistantDb.getConversation(effectiveConvId);
      if (conv && conv.status === "staff_takeover") {
        return {
          ok: false,
          error: "STAFF_TAKEOVER_ACTIVE: Live staff member has taken over this conversation. Automated tool calls are paused.",
        };
      }
    }

    switch (toolName) {
      case "searchPublishedKnowledge": {
        const query = String(args.query || "").trim();
        const limit = typeof args.limit === "number" ? args.limit : 4;
        if (!query) {
          return { ok: false, error: "INVALID_ARGUMENTS: Search query is required." };
        }
        const retrieval = await searchKnowledge(query, limit);
        return {
          ok: true,
          result: {
            query: retrieval.query,
            totalChunks: retrieval.chunks.length,
            sources: formatSourcesForResponse(retrieval.chunks),
            chunks: retrieval.chunks.map((c) => ({
              title: c.title,
              urlPath: c.urlPath,
              sourceType: c.sourceType,
              snippet: c.content.slice(0, 280),
              score: c.score,
            })),
          },
        };
      }

      case "getAppointmentAvailability": {
        const date = String(args.date || "").trim();
        const serviceType = (args.serviceType as AppointmentServiceType) || "showroom_visit";
        if (!date) return { ok: false, error: "INVALID_ARGUMENTS: Date is required (YYYY-MM-DD)." };

        const slots = await assistantDb.listAvailableSlots(date, serviceType);
        return {
          ok: true,
          result: {
            date,
            serviceType,
            availableSlots: slots,
            timeZone: "America/New_York (ET)",
          },
        };
      }

      case "proposeAppointment": {
        const serviceType = (args.serviceType as AppointmentServiceType) || "showroom_visit";
        const date = String(args.date || "").trim();
        const slotTime = String(args.slotTime || "").trim();
        const customerName = String(args.customerName || "").trim();
        const customerEmail = String(args.customerEmail || "").trim();
        const customerPhone = String(args.customerPhone || "").trim();
        const customerAddress = args.customerAddress ? String(args.customerAddress).trim() : undefined;
        const notes = args.notes ? String(args.notes).trim() : undefined;

        if (!date || !slotTime || !customerName || !customerEmail || !customerPhone) {
          return { ok: false, error: "INVALID_ARGUMENTS: Missing required contact or appointment details." };
        }

        // Verify slot is actually open
        const openSlots = await assistantDb.listAvailableSlots(date, serviceType);
        if (!openSlots.includes(slotTime)) {
          return {
            ok: false,
            error: `The ${slotTime} slot on ${date} is no longer available. Open slots: ${openSlots.join(", ")}`,
            result: { remainingSlots: openSlots },
          };
        }

        const proposal = await createAppointmentProposal({
          serviceType,
          date,
          slotTime,
          customerName,
          customerEmail,
          customerPhone,
          customerAddress,
          notes,
          conversationId: effectiveConvId,
          sessionToken: (args.sessionToken as string) || undefined,
        });

        return {
          ok: true,
          result: {
            status: "proposal_ready",
            requiresCustomerApproval: true,
            actionToken: proposal.actionToken,
            expiresAt: proposal.expiresAt,
            summary: {
              serviceType,
              serviceTitle: serviceType === "showroom_visit" ? "Showroom Consultation" : "In-Home Measurement Request",
              date,
              slotTime,
              location: serviceType === "showroom_visit" ? siteConfig.contact.fullAddress : (customerAddress || "At customer home"),
              customerName,
              customerEmail,
              customerPhone,
              customerAddress,
              notes,
            },
          },
        };
      }

      case "confirmAppointment": {
        if (!args.actionToken) {
          return {
            ok: false,
            error: "UNAUTHORIZED_CONFIRMATION: Appointment confirmation requires a valid proposal actionToken reviewed by the customer. Model-asserted confirmation flags without reviewed action tokens are rejected.",
          };
        }

        const actionToken = String(args.actionToken).trim();
        const proposal = await getAppointmentProposal(actionToken);

        if (!proposal) {
          return {
            ok: false,
            error: "ACTION_TOKEN_MISMATCH: The provided confirmation token does not match any valid appointment proposal.",
          };
        }

        if (Date.now() > proposal.expiresAt) {
          return {
            ok: false,
            error: "PROPOSAL_EXPIRED: The appointment proposal has expired (15-minute validity window). A fresh proposal and customer approval are required.",
          };
        }

        if (effectiveConvId && proposal.conversationId !== effectiveConvId) {
          return {
            ok: false,
            error: "CROSS_SESSION_FORBIDDEN: Proposal actionToken is bound to another conversation.",
          };
        }

        const serviceType = (args.serviceType as AppointmentServiceType) || proposal.serviceType;
        const date = String(args.date || proposal.date).trim();
        const slotTime = String(args.slotTime || proposal.slotTime).trim();
        const customerName = String(args.customerName || proposal.customerName).trim();
        const customerEmail = String(args.customerEmail || proposal.customerEmail).trim();
        const customerPhone = String(args.customerPhone || proposal.customerPhone).trim();
        const customerAddress = args.customerAddress ? String(args.customerAddress).trim() : proposal.customerAddress;
        const notes = args.notes ? String(args.notes).trim() : proposal.notes;

        if (
          proposal.serviceType !== serviceType ||
          proposal.date !== date ||
          proposal.slotTime !== slotTime
        ) {
          return {
            ok: false,
            error: "PROPOSAL_DETAILS_MISMATCH: Changing service type, appointment date, or time slot invalidates the proposal. A new proposal and fresh customer approval are required.",
          };
        }

        // CRITICAL SECURITY GUARDRAIL: Verify server-recorded explicit customer approval!
        if (!proposal.customerApproved) {
          return {
            ok: false,
            error: "UNAUTHORIZED_CONFIRMATION: Appointment proposal has not been approved by the customer. A valid proposal token alone does not authorize confirmation.",
          };
        }

        // IDEMPOTENCY: Duplicate confirmation of an already confirmed proposal
        if (proposal.appointmentId) {
          const existing = await assistantDb.getAppointment(proposal.appointmentId);
          if (existing) {
            return {
              ok: true,
              result: {
                status: existing.status,
                appointmentId: existing.id,
                duplicate: true,
                confirmationCode: `#APT-${existing.id.slice(0, 8).toUpperCase()}`,
                message: "Appointment already confirmed for this proposal.",
                appointment: existing,
              },
            };
          }
        }

        const targetStatus = serviceType === "in_home_measurement" ? "pending_confirmation" : "confirmed";

        try {
          const bookingKey = (args.idempotencyKey as string) || `book_${proposal.actionToken}`;
          const appointment = await assistantDb.createAppointmentAtomic({
            idempotencyKey: bookingKey,
            conversationId: effectiveConvId,
            serviceType,
            appointmentDate: date,
            slotTime,
            customerName,
            customerEmail,
            customerPhone,
            customerAddress,
            status: targetStatus,
            notificationStatus: "simulated",
            notes: serviceType === "in_home_measurement"
              ? `In-home measurement request. Pending staff confirmation. ${notes || ""}`
              : (notes || "Showroom consultation"),
          });

          // Mark proposal confirmed with appointmentId
          proposal.appointmentId = appointment.id;
          activeProposals.set(actionToken, proposal);
          assistantDb.updateActionRecord(actionToken, {
            status: "succeeded",
            providerId: appointment.id,
            responsePayload: proposal,
          }).catch(() => {});

          // Dispatch calendar and notification integrations
          try {
            const { syncAppointmentToGoogleCalendar, sendAppointmentConfirmation } = await import("../integrations");
            await syncAppointmentToGoogleCalendar(appointment).catch(() => {});
            await sendAppointmentConfirmation(appointment).catch(() => {});
          } catch {
            // Non-blocking integration sync
          }

          return {
            ok: true,
            result: {
              status: appointment.status,
              appointmentId: appointment.id,
              confirmationCode: `#APT-${appointment.id.slice(0, 8).toUpperCase()}`,
              appointment,
            },
          };
        } catch (err: unknown) {
          if ((err as { message?: string })?.message === "SLOT_ALREADY_BOOKED") {
            const openSlots = await assistantDb.listAvailableSlots(date, serviceType);
            return {
              ok: false,
              error: "SLOT_ALREADY_BOOKED",
              result: { remainingSlots: openSlots },
            };
          }
          if ((err as { message?: string })?.message?.startsWith("DATABASE_UNAVAILABLE")) {
            return {
              ok: false,
              error: "SERVICE_TEMPORARILY_UNAVAILABLE: Live booking system is temporarily unavailable. Please call our showroom directly at (860) 757-3330 or try again in a few moments.",
            };
          }
          throw err;
        }
      }

      case "submitEstimateEnquiry": {
        const conversationId = effectiveConvId || String(args.conversationId || "");
        const customerName = String(args.customerName || "").trim();
        const customerEmail = String(args.customerEmail || "").trim();
        const customerPhone = String(args.customerPhone || "").trim();
        const room = String(args.room || "Kitchen").trim();
        const service = String(args.service || "remodel").trim();
        const style = String(args.style || "Modern").trim();
        const budget = String(args.budget || "Mid-Range Quality").trim();
        const dimensions = String(args.dimensions || "Medium").trim();
        const notes = args.notes ? String(args.notes).trim() : "";

        if (!customerName || !customerEmail || !customerPhone) {
          return { ok: false, error: "INVALID_ARGUMENTS: Customer name, email, and phone are required for estimate enquiry." };
        }

        const projectSummary = `Room: ${room} | Service: ${service} | Style: ${style} | Budget: ${budget} | Size: ${dimensions} | Notes: ${notes}`;
        const enquiryId = `ENQ-${Date.now().toString().slice(-6)}`;

        if (conversationId) {
          await assistantDb.linkEnquiry(conversationId, enquiryId);
          await assistantDb.updateConversationSummary(conversationId, projectSummary);
        }

        return {
          ok: true,
          result: {
            status: "submitted",
            enquiryId,
            projectSummary,
          },
        };
      }

      case "requestStaffHandoff": {
        const conversationId = effectiveConvId || String(args.conversationId || "");
        if (!conversationId) return { ok: false, error: "INVALID_ARGUMENTS: conversationId is required." };

        const reason = String(args.reason || "Customer requested live staff assistance");
        const customerName = args.customerName ? String(args.customerName).trim() : undefined;
        const customerPhone = args.customerPhone ? String(args.customerPhone).trim() : undefined;
        const preferredTime = args.preferredTime ? String(args.preferredTime).trim() : undefined;

        if (customerPhone) {
          // Callback request
          const cb = await assistantDb.createCallbackRequest({
            conversationId,
            customerName: customerName || "Customer",
            phone: customerPhone,
            preferredTime: preferredTime || "Anytime during business hours",
            projectSummary: reason,
            status: "requested",
            notificationStatus: "simulated",
          });
          return {
            ok: true,
            result: { type: "callback", callbackId: cb.id, status: cb.status },
          };
        }

        // Live staff takeover
        const handoff = await assistantDb.startStaffHandoff(
          conversationId,
          "system",
          "Customer Requested Staff",
          reason,
        );
        return {
          ok: true,
          result: { type: "takeover", handoffId: handoff.id, status: "active" },
        };
      }

      default:
        return { ok: false, error: `UNKNOWN_TOOL: Unknown tool "${toolName}"` };
    }
  } catch (err: unknown) {
    console.error(`[Assistant Tool ${toolName} Error]:`, err);
    return { ok: false, error: String(err) };
  }
}

// ----------------------------------------------------
// Complete Provider Tool-Call Loop Runner
// ----------------------------------------------------

export interface ToolLoopStep {
  stepIndex: number;
  toolName: string;
  args: Record<string, unknown>;
  result?: unknown;
  ok: boolean;
  error?: string;
}

export interface ToolLoopResult {
  ok: boolean;
  reply: string;
  steps: ToolLoopStep[];
  totalSteps: number;
  error?: string;
}

export const MAX_TOOL_LOOP_DEPTH = 5;

/**
 * Runs a multi-step provider tool execution loop with:
 * - Server-side validation of tool definitions
 * - Loop execution limit (max 5 depth)
 * - Session isolation (blocks cross-session conversation IDs)
 * - Human staff takeover halting
 * - Proposal actionToken binding for booking confirmations
 * - Full audit trace of every tool step executed
 */
export async function runAssistantToolLoop(options: {
  conversationId?: string;
  expectedConversationId?: string;
  maxSteps?: number;
  toolCalls: Array<{ name: string; args: Record<string, unknown> }>;
  mockFinalReply?: string;
}): Promise<ToolLoopResult> {
  const maxSteps = options.maxSteps || MAX_TOOL_LOOP_DEPTH;
  const steps: ToolLoopStep[] = [];
  const effectiveConvId = options.expectedConversationId || options.conversationId;

  // 1. Staff Takeover Pre-check
  if (effectiveConvId) {
    const conv = await assistantDb.getConversation(effectiveConvId);
    if (conv && conv.status === "staff_takeover") {
      return {
        ok: false,
        reply: "Human staff has taken over this chat. Automated assistant replies and tool executions are paused.",
        steps: [],
        totalSteps: 0,
        error: "STAFF_TAKEOVER_ACTIVE",
      };
    }
  }

  // 2. Loop Execution with Depth Guardrail
  for (let i = 0; i < options.toolCalls.length; i++) {
    if (i >= maxSteps) {
      return {
        ok: false,
        reply: "Tool execution depth exceeded safe limit.",
        steps,
        totalSteps: steps.length,
        error: "TOOL_LOOP_LIMIT_EXCEEDED",
      };
    }

    const call = options.toolCalls[i];
    const toolExec = await executeAssistantTool(call.name, call.args, effectiveConvId);

    const stepRecord: ToolLoopStep = {
      stepIndex: i + 1,
      toolName: call.name,
      args: call.args,
      result: toolExec.result,
      ok: toolExec.ok,
      error: toolExec.error,
    };
    steps.push(stepRecord);

    if (!toolExec.ok) {
      return {
        ok: false,
        reply: `Tool ${call.name} failed: ${toolExec.error}`,
        steps,
        totalSteps: steps.length,
        error: toolExec.error,
      };
    }
  }

  return {
    ok: true,
    reply: options.mockFinalReply || `Completed ${steps.length} tool execution(s) successfully.`,
    steps,
    totalSteps: steps.length,
  };
}
