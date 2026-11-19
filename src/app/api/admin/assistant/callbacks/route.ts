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
    const status = searchParams.get("status") || undefined;
    const callbacks = await assistantDb.listCallbackRequests(status);

    return NextResponse.json({ ok: true, callbacks });
  } catch (err: unknown) {
    console.error("[Admin Callbacks GET Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to list callbacks." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { id, status, assignedTo, staffNotes } = body;

    if (!id) {
      return NextResponse.json({ ok: false, error: "Missing callback ID." }, { status: 400 });
    }

    const updated = await assistantDb.updateCallbackRequest(id, {
      status,
      assignedTo,
      staffNotes,
    });

    if (!updated) {
      return NextResponse.json({ ok: false, error: "Callback request not found." }, { status: 404 });
    }

    return NextResponse.json({ ok: true, callback: updated });
  } catch (err: unknown) {
    console.error("[Admin Callbacks PATCH Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to update callback." }, { status: 500 });
  }
}

