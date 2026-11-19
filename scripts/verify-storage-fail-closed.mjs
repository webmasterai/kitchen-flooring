// scripts/verify-storage-fail-closed.mjs
// Verifies that when ASSISTANT_POSTGRES_ENABLED=true but PostgreSQL is unreachable,
// the system blocks silent writes to stale JSON and throws StorageUnavailableError (HTTP 503).

import assert from "assert";
import { existsSync, readFileSync, statSync } from "fs";
import path from "path";

async function testFailClosed() {
  console.log("===============================================================================");
  console.log(" VERIFYING FAIL-CLOSED STORAGE SAFETY (PREVENTING SILENT STALE JSON WRITES)");
  console.log("===============================================================================\n");

  const dbPath = path.join(process.cwd(), "data", "assistant-db.json");
  assert(existsSync(dbPath), "assistant-db.json exists");
  const initialMtime = statSync(dbPath).mtimeMs;
  const initialData = JSON.parse(readFileSync(dbPath, "utf8"));

  // 1. Simulate PostgreSQL Explicitly Enabled but Unreachable
  process.env.ASSISTANT_POSTGRES_ENABLED = "true";
  process.env.DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:5432/nonexistent_test_db";

  console.log("--- 1. Testing Storage Gate & Error Throwing ---");
  const { createJiti } = await import("jiti");
  const jiti = createJiti(import.meta.url, {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  });
  const { assistantDb, StorageUnavailableError } = jiti("../src/lib/assistant/db/index.ts");

  let threwExpected = false;
  try {
    // Attempt an operation that would otherwise write or fallback to JSON
    await assistantDb.getOrCreateConversation("fail_closed_test_session");
  } catch (err) {
    if (err instanceof StorageUnavailableError || err?.statusCode === 503 || err?.name === "StorageUnavailableError") {
      threwExpected = true;
      console.log(`[PASS] Operation threw StorageUnavailableError (HTTP ${err.statusCode}): "${err.message}"`);
    } else {
      console.error("Caught unexpected error:", err);
    }
  }
  assert(threwExpected, "assistantDb.getOrCreateConversation MUST reject with StorageUnavailableError when Postgres enabled but unreachable");

  // 2. Verify JSON File Was NOT Modified (Zero Silent Writes)
  console.log("\n--- 2. Verifying Zero Writes to JSON File ---");
  const afterMtime = statSync(dbPath).mtimeMs;
  assert.strictEqual(afterMtime, initialMtime, "JSON file modification time must be identical (no writes occurred)");

  const afterData = JSON.parse(readFileSync(dbPath, "utf8"));
  const foundTestSession = afterData.conversations.some((c) => c.sessionToken === "fail_closed_test_session");
  assert.strictEqual(foundTestSession, false, "Test session must NOT exist in JSON database");
  console.log("[PASS] Zero writes occurred to data/assistant-db.json during PostgreSQL outage");

  // 3. Verify Diagnostics Output Reflects Fail-Closed Protection
  console.log("\n--- 3. Verifying Diagnostics Reporting ---");
  const diag = await assistantDb.getStorageDiagnostics();
  assert.strictEqual(diag.engine, "postgresql", "Diagnostics engine reports postgresql when enabled");
  assert.strictEqual(diag.postgresReachable, false, "Diagnostics reports postgres unreachable");
  assert(diag.activeStorageTarget.includes("Fail-Closed"), "Diagnostics indicates Fail-Closed active storage target");
  console.log(`[PASS] Diagnostics correctly reports: ${diag.activeStorageTarget}`);

  console.log("\n===============================================================================");
  console.log(" ALL FAIL-CLOSED TESTS PASSED: SILENT FALLBACK TO STALE JSON IS PREVENTED");
  console.log("===============================================================================\n");
}

testFailClosed().catch((err) => {
  console.error("FAIL-CLOSED TEST FAILED:", err);
  process.exit(1);
});
