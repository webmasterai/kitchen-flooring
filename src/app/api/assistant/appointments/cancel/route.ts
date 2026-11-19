import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import { getCurrentSession } from "@/lib/cms-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { appointmentId, reason, sessionToken, customerEmail, customerPhone } = body;

    if (!appointmentId) {
      return NextResponse.json({ ok: false, error: "Missing appointment ID." }, { status: 400 });
    }

    const apt = await assistantDb.getAppointment(appointmentId);
    if (!apt) {
      return NextResponse.json({ ok: false, error: "Appointment not found." }, { status: 404 });
    }

    // Authorization: staff session OR conversation session token OR customer contact matching
    const staffSession = await getCurrentSession();
    let isAuthorized = !!staffSession;

    if (!isAuthorized && sessionToken && apt.conversationId) {
      const conv = await assistantDb.getConversation(apt.conversationId);
      if (conv && conv.sessionToken === sessionToken) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized && (customerEmail || customerPhone)) {
      if (
        (customerEmail && customerEmail.trim().toLowerCase() === apt.customerEmail.toLowerCase()) ||
        (customerPhone && customerPhone.replace(/\D/g, "") === apt.customerPhone.replace(/\D/g, ""))
      ) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized: Invalid session or contact details for this appointment." },
        { status: 403 },
      );
    }

    const cancelled = await assistantDb.cancelAppointment(appointmentId, reason || "Cancelled by customer");

    return NextResponse.json({
      ok: true,
      appointment: cancelled,
      message: "Appointment cancelled successfully. The slot has been released.",
    });
  } catch (err: unknown) {
    console.error("[Appointment Cancel Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to cancel appointment." }, { status: 500 });
  }
}


