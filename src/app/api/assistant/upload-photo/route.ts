import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp, hashIp } from "@/lib/security";
import { getDataDir } from "@/lib/data-dir";

export const runtime = "nodejs";

const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10MB
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

export async function POST(request: Request) {
  try {
    const ip = clientIp(request.headers);
    const maxRequests = process.env.NODE_ENV === "production" ? 10 : 100;
    const limited = rateLimit(`photo_upload:${hashIp(ip)}`, maxRequests, 15 * 60_000);
    if (!limited.ok) {
      return NextResponse.json(
        { ok: false, error: "Upload limit reached. Please try again shortly." },
        { status: 429 },
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { ok: false, error: "No file was provided." },
        { status: 400 },
      );
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      return NextResponse.json(
        { ok: false, error: "Only image files (JPG, PNG, WebP, HEIC) are accepted." },
        { status: 400 },
      );
    }

    if (file.size > MAX_PHOTO_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Image file exceeds the 10MB limit." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const fileExt = path.extname(file.name) || ".jpg";
    const fileId = `${randomUUID()}${fileExt}`;

    // Store in private directory (outside public folder for privacy protection)
    const privateDir = path.join(getDataDir(), "private-uploads");
    await mkdir(privateDir, { recursive: true });
    const targetPath = path.join(privateDir, fileId);

    await writeFile(targetPath, buffer);

    return NextResponse.json({
      ok: true,
      fileId,
      originalName: file.name,
      fileSize: file.size,
      mimeType: file.type,
      message: "Photo uploaded securely to private project storage.",
    });
  } catch (err: unknown) {
    console.error("[Private Photo Upload Error]:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to upload photo. Please try again." },
      { status: 500 },
    );
  }
}
