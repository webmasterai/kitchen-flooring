import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import { getCurrentSession } from "@/lib/cms-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { appointmentId, newDate, newSlotTime, sessionToken, customerEmail, customerPhone } = body;

    if (!appointmentId || !newDate || !newSlotTime) {
      return NextResponse.json(
        { ok: false, error: "Please provide appointment ID, new date, and new slot time." },
        { status: 400 },
      );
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

    try {
      const updated = await assistantDb.rescheduleAppointment(appointmentId, newDate, newSlotTime);
      return NextResponse.json({
        ok: true,
        appointment: updated,
        message: `Appointment rescheduled to ${newDate} at ${newSlotTime} (Newington local time).`,
      });
    } catch (atomicErr: unknown) {
      if ((atomicErr as { message?: string })?.message === "SLOT_ALREADY_BOOKED") {
        return NextResponse.json(
          {
            ok: false,
            code: "SLOT_ALREADY_BOOKED",
            error: "The requested reschedule slot is already booked. Please choose a different time.",
          },
          { status: 409 },
        );
      }
      throw atomicErr;
    }
  } catch (err: unknown) {
    console.error("[Appointment Reschedule Error]:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to reschedule appointment." },
      { status: 500 },
    );
  }
}


