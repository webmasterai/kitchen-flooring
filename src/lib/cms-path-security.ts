import path from "path";
import { realpathSync, existsSync } from "fs";

/**
 * Validates and safely normalizes a content module path (e.g., "home", "services", "pages/about").
 * Strictly rejects directory traversal, absolute paths, Windows drive letters, UNC paths,
 * and dangerous characters.
 */
export function sanitizeContentModule(modulePath: string): string {
  if (!modulePath || typeof modulePath !== "string") {
    throw new Error("SECURITY_ERROR: Module path must be a non-empty string.");
  }

  // Reject Windows drive letters (e.g. C:, D:) or UNC network paths (\\server\share, //server/share)
  if (/^[a-zA-Z]:/.test(modulePath) || modulePath.startsWith("\\\\") || modulePath.startsWith("//")) {
    throw new Error("SECURITY_ERROR: Absolute drive or UNC paths are prohibited.");
  }

  // Normalize forward and back slashes to single forward slash
  const normalized = modulePath.replace(/\\/g, "/");

  // Reject directory traversal segments
  const segments = normalized.split("/").filter(Boolean);
  if (segments.some((seg) => seg === ".." || seg === ".")) {
    throw new Error("SECURITY_ERROR: Directory traversal sequences are prohibited.");
  }

  // Whitelist safe characters: alphanumeric, dashes, and underscores per segment
  for (const seg of segments) {
    const cleanSeg = seg.replace(/\.json$/i, "");
    if (!/^[a-zA-Z0-9_\-]+$/.test(cleanSeg)) {
      throw new Error(`SECURITY_ERROR: Invalid characters in module path segment: "${seg}".`);
    }
  }

  return segments.join("/").replace(/\.json$/i, "");
}

/**
 * Resolves a content module path within the target base directory (e.g. content/ or data/drafts/)
 * and ensures strict boundary containment.
 */
export function safeResolveContent(baseDir: string, modulePath: string): string {
  const cleanModule = sanitizeContentModule(modulePath);
  const resolvedBase = path.resolve(baseDir);
  const target = path.resolve(resolvedBase, `${cleanModule}.json`);

  const rel = path.relative(resolvedBase, target);
  if (rel.startsWith("..") || path.isAbsolute(rel) || target === resolvedBase) {
    throw new Error("SECURITY_ERROR: Target path escapes allowed base directory.");
  }

  verifyNoSymlinkEscape(target, resolvedBase);

  return target;
}

/**
 * Validates a media destination folder name within public/media.
 */
export function sanitizeMediaFolder(folder?: string): string {
  if (!folder || typeof folder !== "string") {
    return "uploads";
  }

  if (/^[a-zA-Z]:/.test(folder) || folder.startsWith("\\\\") || folder.startsWith("//")) {
    throw new Error("SECURITY_ERROR: Absolute drive or UNC paths are prohibited.");
  }

  const normalized = folder.replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean);
  if (segments.some((seg) => seg === ".." || seg === ".")) {
    throw new Error("SECURITY_ERROR: Directory traversal sequences are prohibited.");
  }

  for (const seg of segments) {
    if (!/^[a-zA-Z0-9_\-]+$/.test(seg)) {
      throw new Error(`SECURITY_ERROR: Invalid media folder name: "${seg}".`);
    }
  }

  return segments.join("/") || "uploads";
}

/**
 * Validates and safely resolves an asset deletion or upload destination file path within public/media.
 */
export function safeResolveMediaFile(publicMediaDir: string, webOrRelPath: string): string {
  if (!webOrRelPath || typeof webOrRelPath !== "string") {
    throw new Error("SECURITY_ERROR: Media path must be a non-empty string.");
  }

  if (/^[a-zA-Z]:/.test(webOrRelPath) || webOrRelPath.startsWith("\\\\") || webOrRelPath.startsWith("//")) {
    throw new Error("SECURITY_ERROR: Absolute drive or UNC paths are prohibited.");
  }

  const normalized = webOrRelPath.replace(/\\/g, "/");
  // Strip leading /media/ or media/
  const cleanRel = normalized.replace(/^\/?media\//, "").replace(/^\/+/, "");

  const segments = cleanRel.split("/").filter(Boolean);
  if (segments.length === 0 || segments.some((seg) => seg === ".." || seg === ".")) {
    throw new Error("SECURITY_ERROR: Directory traversal or empty media path.");
  }

  for (const seg of segments) {
    if (!/^[a-zA-Z0-9_\.\-]+$/.test(seg)) {
      throw new Error(`SECURITY_ERROR: Invalid characters in media path: "${seg}".`);
    }
  }

  const resolvedBase = path.resolve(publicMediaDir);
  const target = path.resolve(resolvedBase, segments.join(path.sep));

  const rel = path.relative(resolvedBase, target);
  if (rel.startsWith("..") || path.isAbsolute(rel) || target === resolvedBase) {
    throw new Error("SECURITY_ERROR: Target path escapes public media directory.");
  }

  verifyNoSymlinkEscape(target, resolvedBase);

  return target;
}

/**
 * Checks nearest existing ancestor directory to ensure symlinks do not escape the root container.
 */
function verifyNoSymlinkEscape(target: string, resolvedBase: string): void {
  if (!existsSync(resolvedBase)) return;
  const realBase = realpathSync(resolvedBase);

  let current = target;
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  if (existsSync(current)) {
    const realCurrent = realpathSync(current);
    if (realCurrent !== realBase && !realCurrent.startsWith(realBase + path.sep)) {
      throw new Error("SECURITY_ERROR: Symlink escape detected outside base directory.");
    }
  }
}
