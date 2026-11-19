import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import { getCurrentSession } from "@/lib/cms-auth";

export const runtime = "nodejs";

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const schedule = await assistantDb.getAvailabilitySchedule();
    return NextResponse.json({ ok: true, schedule });
  } catch (err: unknown) {
    console.error("[Admin Availability GET Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to load availability." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { id, startTime, endTime, isActive, capacity } = body;

    if (!id) {
      return NextResponse.json({ ok: false, error: "Missing slot ID." }, { status: 400 });
    }

    await assistantDb.updateAvailabilitySlot(id, {
      startTime,
      endTime,
      isActive,
      capacity,
    });

    return NextResponse.json({ ok: true, message: "Availability updated." });
  } catch (err: unknown) {
    console.error("[Admin Availability PATCH Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to update availability." }, { status: 500 });
  }
}

