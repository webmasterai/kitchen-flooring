import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import type { AppointmentServiceType } from "@/lib/assistant/db/types";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date");
    const serviceType = (searchParams.get("serviceType") || "showroom_visit") as AppointmentServiceType;

    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { ok: false, error: "Please provide a valid date in YYYY-MM-DD format." },
        { status: 400 },
      );
    }

    const availableSlots = await assistantDb.listAvailableSlots(date, serviceType);

    return NextResponse.json({
      ok: true,
      date,
      serviceType,
      timezone: "America/New_York (Newington Local Time, ET)",
      availableSlots,
    });
  } catch (err: unknown) {
    console.error("[Availability API Error]:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to load availability slots." },
      { status: 500 },
    );
  }
}

