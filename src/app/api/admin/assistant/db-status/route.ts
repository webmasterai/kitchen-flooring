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
    const diagnostics = await assistantDb.getStorageDiagnostics();
    return NextResponse.json({ ok: true, diagnostics });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: "Failed to retrieve storage diagnostics: " + String(err) },
      { status: 500 },
    );
  }
}

