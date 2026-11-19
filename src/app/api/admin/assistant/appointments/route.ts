import { NextResponse } from "next/server";
import { assistantDb, StorageUnavailableError } from "@/lib/assistant/db";
import { getCurrentSession } from "@/lib/cms-auth";
import {
  syncAppointmentToGoogleCalendar,
  sendAppointmentConfirmation,
} from "@/lib/assistant/integrations";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date") || undefined;
    const status = searchParams.get("status") || undefined;
    const serviceType = searchParams.get("serviceType") || undefined;

    const appointments = await assistantDb.listAppointments({ date, status, serviceType });

    return NextResponse.json({ ok: true, appointments });
  } catch (err: unknown) {
    if (err instanceof StorageUnavailableError || (err instanceof Error && err.name === "StorageUnavailableError")) {
      return NextResponse.json(
        { ok: false, error: "Database storage is temporarily unreachable.", storageUnavailable: true },
        { status: 503 }
      );
    }
    console.error("[Admin Appointments GET Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to list appointments." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { id, action, newDate, newSlotTime, reason } = body;

    if (!id || !action) {
      return NextResponse.json({ ok: false, error: "Missing ID or action." }, { status: 400 });
    }

    if (action === "confirm") {
      const confirmed = await assistantDb.confirmAppointment(id, session.name);

      // Trigger calendar and notification dispatches
      const calendarSync = await syncAppointmentToGoogleCalendar(confirmed);
      const notificationSync = await sendAppointmentConfirmation(confirmed);

      const notifStatus = notificationSync.email.ok && notificationSync.sms.ok
        ? (notificationSync.email.status === "synced" ? "synced" : "simulated")
        : "failed";

      await assistantDb.updateAppointmentSyncStatus(
        id,
        calendarSync.eventId,
        notifStatus,
      );

      return NextResponse.json({
        ok: true,
        message: "Appointment confirmed by staff.",
        appointment: confirmed,
        calendarSync,
        notificationSync,
      });
    }

    if (action === "reject" || action === "cancel") {
      const cancelReason = reason || (action === "reject" ? `Rejected by staff (${session.name})` : `Cancelled by staff (${session.name})`);
      if (action === "reject") {
        await assistantDb.rejectAppointment(id, cancelReason);
      } else {
        await assistantDb.cancelAppointment(id, cancelReason);
      }
      return NextResponse.json({
        ok: true,
        message: action === "reject" ? "Appointment rejected and slot released." : "Appointment cancelled and slot released.",
      });
    }

    if (action === "reschedule") {
      if (!newDate || !newSlotTime) {
        return NextResponse.json(
          { ok: false, error: "newDate and newSlotTime are required to reschedule." },
          { status: 400 },
        );
      }
      const updated = await assistantDb.rescheduleAppointment(id, newDate, newSlotTime);

      // Trigger updated calendar sync and confirmation notification
      const calendarSync = await syncAppointmentToGoogleCalendar(updated);
      const notificationSync = await sendAppointmentConfirmation(updated);

      await assistantDb.updateAppointmentSyncStatus(
        id,
        calendarSync.eventId,
        notificationSync.email.ok ? "synced" : "failed",
      );

      return NextResponse.json({
        ok: true,
        message: "Appointment rescheduled successfully.",
        appointment: updated,
        calendarSync,
        notificationSync,
      });
    }

    if (action === "sync_calendar") {
      const apt = await assistantDb.getAppointment(id);
      if (!apt) return NextResponse.json({ ok: false, error: "Appointment not found." }, { status: 404 });

      const syncResult = await syncAppointmentToGoogleCalendar(apt);
      if (syncResult.eventId) {
        await assistantDb.updateAppointmentSyncStatus(id, syncResult.eventId);
      }
      return NextResponse.json({ ok: true, syncResult });
    }

    if (action === "send_notification") {
      const apt = await assistantDb.getAppointment(id);
      if (!apt) return NextResponse.json({ ok: false, error: "Appointment not found." }, { status: 404 });

      const notificationResult = await sendAppointmentConfirmation(apt);
      const notifStatus = notificationResult.email.ok ? (notificationResult.email.status === "synced" ? "synced" : "simulated") : "failed";
      await assistantDb.updateAppointmentSyncStatus(id, undefined, notifStatus);
      return NextResponse.json({ ok: true, notificationResult });
    }

    return NextResponse.json({ ok: false, error: `Invalid action: ${action}` }, { status: 400 });
  } catch (err: unknown) {
    if (err instanceof StorageUnavailableError || (err instanceof Error && err.name === "StorageUnavailableError")) {
      return NextResponse.json(
        { ok: false, error: "Database storage is temporarily unreachable.", storageUnavailable: true },
        { status: 503 }
      );
    }
    console.error("[Admin Appointments PATCH Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to update appointment: " + String(err) }, { status: 500 });
  }
}
