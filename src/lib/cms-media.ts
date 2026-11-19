import { readdir, stat, unlink, writeFile, mkdir } from "fs/promises";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { sanitizeMediaFolder, safeResolveMediaFile } from "./cms-path-security";

const PUBLIC_MEDIA_DIR = path.join(process.cwd(), "public", "media");
const CONTENT_DIR = path.join(process.cwd(), "content");
const MANIFEST_PATH = path.join(process.cwd(), "content", "import", "manifest.json");

export type MediaAsset = {
  path: string; // e.g. /media/gallery/photo.jpg
  filename: string;
  folder: string;
  bytes: number;
  updatedAt: string;
  sourceUrl?: string;
  pageSource?: string;
  references: string[]; // List of content paths referencing this file
};

let manifestCache: Map<string, { sourceUrl: string; pageSource?: string }> | null = null;

function getManifestMap() {
  if (manifestCache) return manifestCache;
  manifestCache = new Map();
  if (existsSync(MANIFEST_PATH)) {
    try {
      const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
      const items = manifest.images || manifest;
      items.forEach((item: { localPath: string; sourceUrl: string; pageSource?: string }) => {
        let p = item.localPath.replace(/^public\//, "/");
        if (!p.startsWith("/")) p = "/" + p;
        manifestCache!.set(p, { sourceUrl: item.sourceUrl, pageSource: item.pageSource });
        manifestCache!.set(path.basename(p), { sourceUrl: item.sourceUrl, pageSource: item.pageSource });
      });
    } catch {
      // ignore
    }
  }
  return manifestCache;
}

export async function getAllMediaReferences(): Promise<Map<string, Set<string>>> {
  const refMap = new Map<string, Set<string>>();

  async function scan(dir: string, rel: string) {
    if (!existsSync(dir)) return;
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        await scan(full, path.join(rel, e.name));
      } else if (e.name.endsWith(".json")) {
        const raw = await import("fs/promises").then((f) => f.readFile(full, "utf8"));
        const matches = raw.match(/\/media\/[a-zA-Z0-9_\-\.\/]+/g) || [];
        const contentFile = path.join(rel, e.name).replace(/\\/g, "/");
        for (const m of matches) {
          if (!refMap.has(m)) refMap.set(m, new Set());
          refMap.get(m)!.add(contentFile);
          const base = path.basename(m);
          if (!refMap.has(base)) refMap.set(base, new Set());
          refMap.get(base)!.add(contentFile);
        }
      }
    }
  }

  await scan(CONTENT_DIR, "");
  return refMap;
}

export async function listMediaAssets(folderFilter?: string): Promise<MediaAsset[]> {
  const assets: MediaAsset[] = [];
  const manifest = getManifestMap();
  const refMap = await getAllMediaReferences();

  async function walk(currentDir: string, currentFolder: string) {
    if (!existsSync(currentDir)) return;
    const entries = await readdir(currentDir, { withFileTypes: true });
    for (const e of entries) {
      const fullPath = path.join(currentDir, e.name);
      if (e.isDirectory()) {
        await walk(fullPath, currentFolder ? `${currentFolder}/${e.name}` : e.name);
      } else if (e.name.match(/\.(jpg|jpeg|png|webp|avif|svg)$/i)) {
        const s = await stat(fullPath);
        const webPath = `/media/${currentFolder ? `${currentFolder}/` : ""}${e.name}`;
        const prov = manifest.get(webPath) || manifest.get(e.name);
        const refs = Array.from(refMap.get(webPath) || refMap.get(e.name) || []);

        assets.push({
          path: webPath,
          filename: e.name,
          folder: currentFolder || "root",
          bytes: s.size,
          updatedAt: s.mtime.toISOString(),
          sourceUrl: prov?.sourceUrl,
          pageSource: prov?.pageSource,
          references: refs,
        });
      }
    }
  }

  await walk(PUBLIC_MEDIA_DIR, "");

  if (folderFilter && folderFilter !== "all") {
    return assets.filter((a) => a.folder.toLowerCase().includes(folderFilter.toLowerCase()));
  }

  return assets.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function validateRasterBuffer(buffer: Buffer, filename: string): { mime: string; ext: string } {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".svg") {
    throw new Error("SVG uploads are disabled for security reasons. Please upload JPG, PNG, WebP, or AVIF images.");
  }

  const allowedExts = [".jpg", ".jpeg", ".png", ".webp", ".avif"];
  if (!allowedExts.includes(ext)) {
    throw new Error("Invalid file type. Only JPG, PNG, WebP, and AVIF are allowed.");
  }

  if (buffer.length < 12) {
    throw new Error("Invalid file content: file is too small to be a valid image.");
  }

  // Check magic bytes signatures
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isWebp =
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP";
  const isAvif =
    buffer.toString("ascii", 4, 8) === "ftyp" &&
    (buffer.toString("ascii", 8, 12) === "avif" ||
      buffer.toString("ascii", 8, 12) === "avis" ||
      buffer.toString("ascii", 8, 12) === "mif1");

  // Reject disguised scripts, HTML, or SVG in header bytes
  const headerSlice = buffer.subarray(0, 1024).toString("utf8").toLowerCase();
  if (
    headerSlice.includes("<svg") ||
    headerSlice.includes("<?xml") ||
    headerSlice.includes("<!doctype html") ||
    headerSlice.includes("<html") ||
    headerSlice.includes("<script")
  ) {
    throw new Error("Disguised payload detected. The file content does not match a valid raster image.");
  }

  if (ext === ".jpg" || ext === ".jpeg") {
    if (!isJpeg) throw new Error("File content signature does not match a valid JPEG image.");
    return { mime: "image/jpeg", ext: ".jpg" };
  }
  if (ext === ".png") {
    if (!isPng) throw new Error("File content signature does not match a valid PNG image.");
    return { mime: "image/png", ext: ".png" };
  }
  if (ext === ".webp") {
    if (!isWebp) throw new Error("File content signature does not match a valid WebP image.");
    return { mime: "image/webp", ext: ".webp" };
  }
  if (ext === ".avif") {
    if (!isAvif) throw new Error("File content signature does not match a valid AVIF image.");
    return { mime: "image/avif", ext: ".avif" };
  }

  throw new Error("Invalid image format signature.");
}

export async function uploadMedia(file: File, folder = "uploads"): Promise<MediaAsset> {
  const safeFolder = sanitizeMediaFolder(folder);
  const safeName = file.name
    .toLowerCase()
    .replace(/[^a-z0-9\._\-]/g, "-")
    .replace(/-+/g, "-");

  const ext = path.extname(safeName).toLowerCase();
  if (ext === ".svg") {
    throw new Error("SVG uploads are disabled for security reasons. Please upload JPG, PNG, WebP, or AVIF images.");
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  // Validate magic bytes and content signature
  validateRasterBuffer(buffer, safeName);

  const filename = `${Date.now()}-${safeName}`;
  const targetPath = safeResolveMediaFile(PUBLIC_MEDIA_DIR, `${safeFolder}/${filename}`);

  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, buffer);

  const s = await stat(targetPath);
  const webPath = `/media/${safeFolder}/${filename}`;

  return {
    path: webPath,
    filename,
    folder: safeFolder,
    bytes: s.size,
    updatedAt: s.mtime.toISOString(),
    references: [],
  };
}

export async function deleteMediaAsset(webPath: string): Promise<void> {
  const refMap = await getAllMediaReferences();
  const refs = Array.from(refMap.get(webPath) || refMap.get(path.basename(webPath)) || []);

  if (refs.length > 0) {
    throw new Error(`Cannot delete: this asset is currently referenced in: ${refs.join(", ")}`);
  }

  const localFile = safeResolveMediaFile(PUBLIC_MEDIA_DIR, webPath);
  if (existsSync(localFile)) {
    await unlink(localFile);
  }
}
