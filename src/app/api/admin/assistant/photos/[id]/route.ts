import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { getCurrentSession } from "@/lib/cms-auth";
import { getDataDir } from "@/lib/data-dir";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;

  // Prevent directory traversal attacks
  const safeId = path.basename(id);
  const filePath = path.join(getDataDir(), "private-uploads", safeId);

  if (!existsSync(filePath)) {
    return NextResponse.json({ ok: false, error: "Photo not found" }, { status: 404 });
  }

  try {
    const fileBuffer = await readFile(filePath);
    const ext = path.extname(safeId).toLowerCase();
    let contentType = "image/jpeg";
    if (ext === ".png") contentType = "image/png";
    if (ext === ".webp") contentType = "image/webp";

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-cache, no-store",
      },
    });
  } catch (err: unknown) {
    console.error("[Photo Stream Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to read photo" }, { status: 500 });
  }
}

