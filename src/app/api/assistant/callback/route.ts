import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import { notifyStaffOfCallback } from "@/lib/assistant/integrations";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp, hashIp } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const ip = clientIp(request.headers);
    const maxRequests = process.env.NODE_ENV === "production" ? 10 : 100;
    const limited = rateLimit(`callback:${hashIp(ip)}`, maxRequests, 10 * 60_000);
    if (!limited.ok) {
      return NextResponse.json(
        { ok: false, error: "Too many callback requests. Please call us directly at (860) 757-3330." },
        { status: 429 },
      );
    }

    const body = await request.json();
    const { conversationId, customerName, phone, email, preferredTime, notes } = body;

    if (!customerName || !phone) {
      return NextResponse.json(
        { ok: false, error: "Please provide your name and phone number." },
        { status: 400 },
      );
    }

    // Ensure conversation exists
    let convId = conversationId;
    let summary = "Customer requested callback";
    if (convId) {
      const conv = await assistantDb.getConversation(convId);
      if (conv) {
        summary = conv.projectSummary;
      }
    } else {
      const conv = await assistantDb.getOrCreateConversation(`cb_${Date.now()}`);
      convId = conv.id;
    }

    const callback = await assistantDb.createCallbackRequest({
      conversationId: convId,
      customerName: customerName.trim(),
      phone: phone.trim(),
      email: email ? email.trim() : undefined,
      preferredTime: preferredTime ? preferredTime.trim() : undefined,
      notes: notes ? notes.trim() : undefined,
      projectSummary: summary,
      status: "pending",
      notificationStatus: "simulated",
    });

    // Notify staff
    await notifyStaffOfCallback(callback);

    // Add a system message in the conversation transcript
    await assistantDb.addMessage(
      convId,
      "assistant",
      `Request sent! Our Newington showroom team has received your callback request for ${customerName} (${phone}). We will contact you ${preferredTime ? `during ${preferredTime}` : "promptly"}.`,
    );

    return NextResponse.json({
      ok: true,
      callbackId: callback.id,
      message: "Request sent. Our Newington showroom team will contact you promptly.",
    });
  } catch (err: unknown) {
    console.error("[Callback Request Error]:", err);
    return NextResponse.json(
      { ok: false, error: "Unable to process callback request at this time." },
      { status: 500 },
    );
  }
}
