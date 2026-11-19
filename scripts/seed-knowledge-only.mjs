// Seeds RAG knowledge chunks ONLY into a target DATABASE_URL.
// Never imports chats, appointments, users, or enquiries.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import pg from "pg";

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  for (const envPath of [".env.local", ".env"]) {
    if (existsSync(envPath)) {
      const m = readFileSync(envPath, "utf8").match(/^DATABASE_URL=(.+)$/m);
      if (m?.[1]?.trim()) return m[1].trim();
    }
  }
  throw new Error("DATABASE_URL missing");
}

const dryRun = process.argv.includes("--dry-run");
const chunksPath = path.join(process.cwd(), "data", "knowledge-chunks.json");
if (!existsSync(chunksPath)) {
  console.error("FAIL: data/knowledge-chunks.json not found");
  process.exit(1);
}

const chunks = JSON.parse(readFileSync(chunksPath, "utf8"));
if (!Array.isArray(chunks) || chunks.length < 1) {
  console.error("FAIL: knowledge-chunks.json empty");
  process.exit(1);
}

console.log(`KNOWLEDGE_CHUNKS_SOURCE=${chunks.length}`);
console.log(`MODE=${dryRun ? "DRY_RUN" : "LIVE"}`);

const url = loadDatabaseUrl();
const dbName = new URL(url).pathname.replace(/^\//, "").split("?")[0];
console.log(`TARGET_DB=${dbName}`);

if (dryRun) {
  console.log("DRY_RUN_OK=true");
  process.exit(0);
}

const pool = new pg.Pool({ connectionString: url });
const client = await pool.connect();
try {
  await client.query("BEGIN");
  let upserted = 0;
  for (const kc of chunks) {
    if (!kc.id) continue;
    await client.query(
      `INSERT INTO assistant_knowledge_chunks (
         id, source_id, source_type, title, url_path, chunk_index, content, content_hash, revision, metadata, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET
         source_id = EXCLUDED.source_id,
         source_type = EXCLUDED.source_type,
         title = EXCLUDED.title,
         url_path = EXCLUDED.url_path,
         chunk_index = EXCLUDED.chunk_index,
         content = EXCLUDED.content,
         content_hash = EXCLUDED.content_hash,
         revision = EXCLUDED.revision,
         metadata = EXCLUDED.metadata,
         updated_at = NOW()`,
      [
        kc.id,
        kc.sourceId || "cms",
        kc.sourceType || "service",
        kc.title || "",
        kc.urlPath || null,
        kc.chunkIndex ?? 0,
        kc.content || "",
        kc.contentHash || "",
        kc.revision || "v1",
        JSON.stringify(kc.metadata || {}),
      ]
    );
    upserted++;
  }

  const budget = Number(process.env.AI_MONTHLY_BUDGET_USD) || 25;
  await client.query(
    `INSERT INTO assistant_settings (id, is_enabled, monthly_budget_usd, alert_80_notified_at, alert_100_notified_at, updated_at)
     VALUES ('current', true, $1, NULL, NULL, NOW())
     ON CONFLICT (id) DO UPDATE SET
       monthly_budget_usd = COALESCE(assistant_settings.monthly_budget_usd, EXCLUDED.monthly_budget_usd),
       updated_at = NOW()`,
    [budget]
  );

  await client.query("COMMIT");
  const count = await client.query("SELECT COUNT(*)::int AS c FROM assistant_knowledge_chunks");
  const conv = await client.query("SELECT COUNT(*)::int AS c FROM assistant_conversations");
  const appt = await client.query("SELECT COUNT(*)::int AS c FROM assistant_appointments");
  console.log(`KNOWLEDGE_UPSERTED=${upserted}`);
  console.log(`KNOWLEDGE_TOTAL=${count.rows[0].c}`);
  console.log(`CONVERSATIONS=${conv.rows[0].c}`);
  console.log(`APPOINTMENTS=${appt.rows[0].c}`);
  if (conv.rows[0].c !== 0 || appt.rows[0].c !== 0) {
    console.error("UNEXPECTED_BUSINESS_ROWS=true");
    process.exit(1);
  }
  console.log("SEED_KNOWLEDGE_ONLY=PASS");
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("SEED_FAILED", err.message);
  process.exit(1);
} finally {
  client.release();
  await pool.end();
}
