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
    const { conversationId, content } = body;

    if (!conversationId || !content || !content.trim()) {
      return NextResponse.json(
        { ok: false, error: "Conversation ID and message content are required." },
        { status: 400 },
      );
    }

    // Ensure staff takeover is recorded
    await assistantDb.startStaffHandoff(
      conversationId,
      session.userId,
      session.name,
      "Staff replied directly in conversation",
    );

    // Add staff message to transcript
    const message = await assistantDb.addMessage(
      conversationId,
      "staff",
      content.trim(),
      { staffUserId: session.userId },
      session.name,
    );

    return NextResponse.json({
      ok: true,
      message,
      staffName: session.name,
    });
  } catch (err: unknown) {
    console.error("[Admin Staff Reply Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to send staff reply." }, { status: 500 });
  }
}

