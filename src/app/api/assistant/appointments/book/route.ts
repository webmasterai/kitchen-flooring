import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import type { AppointmentServiceType } from "@/lib/assistant/db/types";
import {
  sendAppointmentConfirmation,
  syncAppointmentToGoogleCalendar,
} from "@/lib/assistant/integrations";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp, hashIp } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const ip = clientIp(request.headers);
    const maxRequests = process.env.NODE_ENV === "production" ? 10 : 100;
    const limited = rateLimit(`book_appt:${hashIp(ip)}`, maxRequests, 15 * 60_000);
    if (!limited.ok) {
      return NextResponse.json(
        { ok: false, error: "Too many booking requests. Please wait or call (860) 757-3330." },
        { status: 429 },
      );
    }

    const body = await request.json();
    const {
      conversationId,
      serviceType,
      appointmentDate,
      slotTime,
      customerName,
      customerEmail,
      customerPhone,
      customerAddress,
      notes,
    } = body;

    // Validation
    if (!serviceType || !appointmentDate || !slotTime || !customerName || !customerEmail || !customerPhone) {
      return NextResponse.json(
        { ok: false, error: "Please complete all required fields (Name, Email, Phone, Date, and Time)." },
        { status: 400 },
      );
    }

    if (serviceType === "in_home_measurement") {
      if (!customerAddress) {
        return NextResponse.json(
          { ok: false, error: "A street address is required for in-home measurements." },
          { status: 400 },
        );
      }
      const addr = customerAddress.toLowerCase();
      const hasOtherState = /\b(fl|florida|ca|california|tx|texas|nj|new jersey|ma|massachusetts|ny|new york|nc|sc|ohio|il|illinois)\b/i.test(addr);
      const isCt = /\b(ct|connecticut|newington|hartford|wethersfield|new britain|rocky hill|berlin|farmington|glastonbury|avon|simsbury|southington|06\d{3})\b/i.test(addr);
      if (hasOtherState && !isCt) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Our in-home measurement team serves Central Connecticut & Greater Hartford. For locations outside CT, please call (860) 757-3330 or choose Showroom Consultation.",
          },
          { status: 400 },
        );
      }
    }

    // Atomic creation in DB
    try {
      const appointment = await assistantDb.createAppointmentAtomic({
        conversationId: conversationId || undefined,
        serviceType: serviceType as AppointmentServiceType,
        appointmentDate,
        slotTime,
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: customerAddress ? customerAddress.trim() : undefined,
        status: "confirmed",
        notificationStatus: "simulated",
        notes: notes ? notes.trim() : undefined,
      });

      // Synchronize with Google Calendar and send confirmation (graceful fallback)
      let calendarEventId: string | undefined = undefined;
      try {
        const calSync = await syncAppointmentToGoogleCalendar(appointment);
        calendarEventId = calSync.eventId;
      } catch (calErr) {
        console.warn("[Google Calendar Sync Warning]:", calErr);
      }

      try {
        await sendAppointmentConfirmation(appointment);
      } catch (notifyErr) {
        console.warn("[Appointment Notification Warning]:", notifyErr);
      }

      // Add to conversation transcript if linked
      if (conversationId) {
        await assistantDb.addMessage(
          conversationId,
          "assistant",
          `Confirmed! Your ${serviceType === "showroom_visit" ? "Showroom Consultation" : "In-Home Measurement"} is scheduled for ${appointmentDate} at ${slotTime} (Newington local time). Confirmation code: #${appointment.id.slice(0, 8).toUpperCase()}.`,
        );
      }

      return NextResponse.json({
        ok: true,
        appointment: {
          ...appointment,
          calendarEventId,
        },
        confirmationCode: `#APT-${appointment.id.slice(0, 8).toUpperCase()}`,
        message: "Your appointment has been confirmed! A calendar invite and confirmation have been generated.",
      });
    } catch (atomicErr: unknown) {
      if ((atomicErr as { message?: string })?.message === "SLOT_ALREADY_BOOKED") {
        return NextResponse.json(
          {
            ok: false,
            code: "SLOT_ALREADY_BOOKED",
            error: "Sorry, this time slot was just booked by another customer. Please choose another available slot.",
          },
          { status: 409 },
        );
      }
      if ((atomicErr as { message?: string })?.message?.startsWith("DATABASE_UNAVAILABLE")) {
        return NextResponse.json(
          {
            ok: false,
            code: "SERVICE_TEMPORARILY_UNAVAILABLE",
            error: "Our online appointment system is temporarily undergoing maintenance. Please call (860) 757-3330 to schedule your appointment.",
          },
          { status: 503 },
        );
      }
      throw atomicErr;
    }
  } catch (err: unknown) {
    console.error("[Appointment Booking Error]:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to book appointment. Please try again or call our showroom." },
      { status: 500 },
    );
  }
}
