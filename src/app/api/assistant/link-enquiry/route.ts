import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { conversationId, enquiryId } = body;

    if (!conversationId || !enquiryId) {
      return NextResponse.json({ ok: false, error: "Missing conversationId or enquiryId." }, { status: 400 });
    }

    await assistantDb.linkEnquiry(conversationId, enquiryId);

    // Also record link in transcript
    await assistantDb.addMessage(
      conversationId,
      "assistant",
      `Quote inquiry registered with reference #${enquiryId.slice(0, 8)}. Our Newington team will review your project details.`,
    );

    return NextResponse.json({ ok: true, message: "Enquiry linked to conversation transcript." });
  } catch (err: unknown) {
    console.error("[Link Enquiry Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to link enquiry." }, { status: 500 });
  }
}

