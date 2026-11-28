import path from "path";
import { existsSync } from "fs";

function isStandaloneCwd(cwd: string): boolean {
  const normalized = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  return normalized.endsWith("/.next/standalone") || normalized.includes("/.next/standalone/");
}

function safeExists(targetPath: string): boolean {
  return existsSync(/*turbopackIgnore: true*/ targetPath);
}

/**
 * Resolves the persistent writable data directory across runtime environments:
 * 1. Explicit DATA_DIR environment variable (e.g. /app/data in Docker / Coolify)
 * 2. /app/data container volume mount (when running in container)
 * 3. Parent project root data directory when executed from inside .next/standalone
 * 4. Default to process.cwd()/data
 */
export function getDataDir(): string {
  // 1. Explicit environment variable
  if (process.env.DATA_DIR && process.env.DATA_DIR.trim()) {
    return path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR.trim());
  }

  // 2. Standard persistent container volume mount
  if (safeExists("/app/data")) {
    return "/app/data";
  }

  // 3. Never store persistent data inside .next/standalone
  const cwd = process.cwd();
  if (isStandaloneCwd(cwd)) {
    const standaloneMarker = `${path.sep}.next${path.sep}standalone`;
    const idx = cwd.lastIndexOf(standaloneMarker);
    if (idx !== -1) {
      const projectRoot = cwd.slice(0, idx) || path.sep;
      return path.join(/*turbopackIgnore: true*/ projectRoot, "data");
    }
    return path.resolve(/*turbopackIgnore: true*/ cwd, "..", "..", "data");
  }

  // 4. Default to process.cwd()/data
  return path.join(/*turbopackIgnore: true*/ cwd, "data");
}

export function getAssistantDbPath(): string {
  return path.join(/*turbopackIgnore: true*/ getDataDir(), "assistant-db.json");
}

export function getKnowledgeChunksPath(): string {
  return path.join(/*turbopackIgnore: true*/ getDataDir(), "knowledge-chunks.json");
}

export function getMigrationsDir(): string {
  if (process.env.MIGRATIONS_DIR && safeExists(process.env.MIGRATIONS_DIR)) {
    return path.resolve(/*turbopackIgnore: true*/ process.env.MIGRATIONS_DIR);
  }
  if (safeExists("/app/migrations")) {
    return "/app/migrations";
  }
  const cwd = process.cwd();
  const cwdMigrations = path.join(/*turbopackIgnore: true*/ cwd, "migrations");
  if (safeExists(cwdMigrations)) {
    return cwdMigrations;
  }
  if (isStandaloneCwd(cwd)) {
    const standaloneMarker = `${path.sep}.next${path.sep}standalone`;
    const idx = cwd.lastIndexOf(standaloneMarker);
    if (idx !== -1) {
      const projectRoot = cwd.slice(0, idx) || path.sep;
      return path.join(/*turbopackIgnore: true*/ projectRoot, "migrations");
    }
    return path.resolve(/*turbopackIgnore: true*/ cwd, "..", "..", "migrations");
  }
  return cwdMigrations;
}
