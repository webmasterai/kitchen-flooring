import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import { getCurrentSession } from "@/lib/cms-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { conversationId, action, notes } = body; // action: 'start' | 'end'

    if (!conversationId || !action) {
      return NextResponse.json(
        { ok: false, error: "Missing conversationId or action." },
        { status: 400 },
      );
    }

    if (action === "start") {
      const handoff = await assistantDb.startStaffHandoff(
        conversationId,
        session.userId,
        session.name,
        notes,
      );
      await assistantDb.addMessage(
        conversationId,
        "assistant",
        `Showroom team member ${session.name} has joined this conversation.`,
      );
      return NextResponse.json({ ok: true, handoff, status: "staff_takeover" });
    }

    if (action === "end") {
      await assistantDb.endStaffHandoff(conversationId);
      await assistantDb.addMessage(
        conversationId,
        "assistant",
        "Staff member has concluded live assistance. Automated project guidance has resumed.",
      );
      return NextResponse.json({ ok: true, status: "active" });
    }

    if (action === "assign") {
      const assignedName = (body.staffName as string) || session.name || "Showroom Specialist";
      await assistantDb.updateConversationSummary(
        conversationId,
        "",
        { assignedStaff: assignedName },
      );
      return NextResponse.json({ ok: true, status: "needs_staff", assignedStaff: assignedName });
    }

    if (action === "acknowledge") {
      await assistantDb.updateConversationSummary(
        conversationId,
        "",
        {
          acknowledged: true,
          acknowledgedBy: session.name,
          acknowledgedAt: new Date().toISOString(),
        },
      );
      return NextResponse.json({ ok: true, acknowledged: true });
    }

    return NextResponse.json({ ok: false, error: "Invalid action." }, { status: 400 });
  } catch (err: unknown) {
    console.error("[Admin Staff Takeover Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to update takeover state." }, { status: 500 });
  }
}

