import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import { getCurrentSession } from "@/lib/cms-auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    // Single conversation details + full transcript
    if (id) {
      const conv = await assistantDb.getConversation(id);
      if (!conv) {
        return NextResponse.json({ ok: false, error: "Conversation not found." }, { status: 404 });
      }

      const after = searchParams.get("after");
      const messages = await assistantDb.getMessages(id, after || undefined);
      const linkedEnquiryId = await assistantDb.getLinkedEnquiry(id);
      const activeHandoff = await assistantDb.getActiveHandoff(id);

      // Check for associated callbacks and appointments
      const callbacks = await assistantDb.listCallbackRequests();
      const linkedCallbacks = callbacks.filter((c) => c.conversationId === id);

      const appointments = await assistantDb.listAppointments();
      const linkedAppointments = appointments.filter((a) => a.conversationId === id);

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
        conversation: conv,
        messages,
        handoffState,
        assignedStaff,
        linkedEnquiryId,
        activeHandoff,
        linkedCallbacks,
        linkedAppointments,
        serverTime: Date.now(),
      });
    }

    // List conversations with priority ordering (Urgent unacknowledged first, then needs_staff, then latest updated)
    const status = searchParams.get("status") || undefined;
    const rawConversations = await assistantDb.listConversations({ status, limit: 100 });

    const sortedConversations = [...rawConversations].sort((a, b) => {
      const aUrgent = Boolean(a.metadata?.isUrgent || a.metadata?.isComplaint);
      const bUrgent = Boolean(b.metadata?.isUrgent || b.metadata?.isComplaint);
      const aAck = Boolean(a.metadata?.acknowledged);
      const bAck = Boolean(b.metadata?.acknowledged);

      if (aUrgent && !aAck && (!bUrgent || bAck)) return -1;
      if (bUrgent && !bAck && (!aUrgent || aAck)) return 1;

      if (a.status === "needs_staff" && b.status !== "needs_staff") return -1;
      if (b.status === "needs_staff" && a.status !== "needs_staff") return 1;

      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

    return NextResponse.json({ ok: true, conversations: sortedConversations });
  } catch (err: unknown) {
    console.error("[Admin Conversations Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to load conversations." }, { status: 500 });
  }
}

