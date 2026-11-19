import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import { getCurrentSession } from "@/lib/cms-auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type"); // "leads" | "appointments"

    if (type === "leads") {
      const csv = await assistantDb.exportLeadsCsv();
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="kfd-assistant-leads-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    if (type === "appointments") {
      const csv = await assistantDb.exportAppointmentsCsv();
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="kfd-assistant-appointments-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    return NextResponse.json({ ok: false, error: "Invalid export type. Use 'leads' or 'appointments'." }, { status: 400 });
  } catch (err: unknown) {
    console.error("[Admin Export CSV Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to export CSV." }, { status: 500 });
  }
}

