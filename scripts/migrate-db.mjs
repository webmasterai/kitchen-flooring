import { readFile } from "fs/promises";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load DATABASE_URL from .env.local or .env if not in process.env
function getDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envLocal = path.join(__dirname, "../.env.local");
  const envMain = path.join(__dirname, "../.env");

  for (const envPath of [envLocal, envMain]) {
    if (existsSync(envPath)) {
      const content = readFileSync(envPath, "utf8");
      const match = content.match(/^DATABASE_URL=(.+)$/m);
      if (match && match[1].trim()) {
        return match[1].trim();
      }
    }
  }
  return null;
}

async function runMigrations() {
  const dbUrl = getDatabaseUrl();
  if (!dbUrl) {
    console.error("[Migration] Error: DATABASE_URL is not configured in .env.local or .env.");
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: dbUrl,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });

  try {
    const client = await pool.connect();
    try {
      console.log("[Migration] Connected to PostgreSQL successfully.");

      const migrationsDir = path.join(__dirname, "../migrations");
      const migrationFiles = [
        "001_assistant_tables.sql",
        "002_knowledge_and_settings.sql",
        "003_action_records_and_sync.sql",
        "004_usage_and_budget_tracking.sql",
      ];

      for (const file of migrationFiles) {
        const fullPath = path.join(migrationsDir, file);
        if (existsSync(fullPath)) {
          const sql = await readFile(fullPath, "utf8");
          console.log(`[Migration] Applying migrations/${file}...`);
          await client.query(sql);
        }
      }

      // Verify created tables
      const tablesRes = await client.query(`
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name LIKE 'assistant_%'
        ORDER BY table_name;
      `);
      const tableNames = tablesRes.rows.map((r) => r.table_name);
      console.log("[Migration] Verified assistant tables in PostgreSQL:", tableNames);

      // Verify unique slot constraint
      const constraintRes = await client.query(`
        SELECT indexname, indexdef 
        FROM pg_indexes 
        WHERE tablename = 'assistant_appointments' 
          AND indexname IN ('idx_unique_active_appointment_slot', 'idx_unique_active_staff_appointment_slot');
      `);
      if (constraintRes.rows.length > 0) {
        console.log("[Migration] Verified atomic slot constraints:", constraintRes.rows.map((r) => r.indexname));
      } else {
        console.warn("[Migration] Warning: active appointment slot constraint not found!");
      }

      console.log("[Migration] All migrations completed successfully!");
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("[Migration] Failed to connect or execute migrations:", err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigrations();

