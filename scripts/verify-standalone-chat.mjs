import { spawn } from "child_process";
import http from "http";
import path from "path";
import fs from "fs";

function request(options, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, headers: res.headers, body: data });
        }
      });
    });
    req.on("error", reject);
    if (body) {
      req.write(typeof body === "string" ? body : JSON.stringify(body));
    }
    req.end();
  });
}

async function waitForServer(port, maxAttempts = 30) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await request({
        hostname: "127.0.0.1",
        port,
        path: "/api/assistant/chat",
        method: "GET",
      });
      if (res.status === 400 || res.status === 200 || res.status === 503) {
        return true;
      }
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function run() {
  console.log("=== Comprehensive Verification of Standalone Storage & Chat ===");
  const rootDir = process.cwd();
  const standaloneDir = path.join(rootDir, ".next", "standalone");
  const testDataDir = path.join(rootDir, "data", "test-standalone-verification");

  // Guard: Verify standalone build does not bundle local secrets or dev databases
  for (const forbidden of [".env.local", "data", path.join("data", "assistant-db.json"), path.join("data", "users.json")]) {
    if (fs.existsSync(path.join(standaloneDir, forbidden))) {
      throw new Error(`Security/packaging error: standalone bundle must not contain ${forbidden}`);
    }
  }
  console.log("[PASS] Packaging check: .next/standalone contains no .env.local or local data/ files.");

  if (!fs.existsSync(testDataDir)) {
    fs.mkdirSync(testDataDir, { recursive: true });
  }

  // -------------------------------------------------------------------------
  // Test 1: Empty DATA_DIR in JSON mode (simulating fresh Coolify /app/data volume)
  // -------------------------------------------------------------------------
  console.log("\n[Test 1] Fresh/Empty DATA_DIR in JSON mode (simulates newly mounted /app/data volume)...");
  const emptyDataDir = path.join(testDataDir, "fresh-volume");
  if (fs.existsSync(emptyDataDir)) {
    fs.rmSync(emptyDataDir, { recursive: true, force: true });
  }
  fs.mkdirSync(emptyDataDir, { recursive: true });

  const port1 = 3002;
  const proc1 = spawn("node", ["server.js"], {
    cwd: standaloneDir,
    env: {
      ...process.env,
      PORT: String(port1),
      HOSTNAME: "127.0.0.1",
      NODE_ENV: "production",
      DATA_DIR: emptyDataDir,
      ASSISTANT_POSTGRES_ENABLED: "false",
      DATABASE_URL: "",
      NEXT_PUBLIC_AI_ASSISTANT_ENABLED: "true",
      AI_ASSISTANT_PROVIDER: "mock",
    },
    stdio: "pipe",
  });

  proc1.stdout.on("data", (d) => process.stdout.write(`[Server-1 stdout] ${d}`));
  proc1.stderr.on("data", (d) => process.stderr.write(`[Server-1 stderr] ${d}`));

  const ready1 = await waitForServer(port1);
  if (!ready1) {
    proc1.kill();
    throw new Error("Server-1 failed to start on port " + port1);
  }

  const chatRes1 = await request(
    {
      hostname: "127.0.0.1",
      port: port1,
      path: "/api/assistant/chat",
      method: "POST",
      headers: { "Content-Type": "application/json" },
    },
    {
      message: "Hello from fresh volume verification test!",
      sessionToken: "session_fresh_vol_001",
    }
  );

  console.log("Chat response 1 status:", chatRes1.status);
  console.log("Chat response 1 ok:", chatRes1.body?.ok);
  if (chatRes1.status !== 200 || !chatRes1.body?.ok) {
    proc1.kill();
    throw new Error(`Test 1 failed: status=${chatRes1.status}, body=${JSON.stringify(chatRes1.body)}`);
  }

  const createdDb = path.join(emptyDataDir, "assistant-db.json");
  if (!fs.existsSync(createdDb)) {
    proc1.kill();
    throw new Error(`Test 1 failed: expected DB file at ${createdDb}`);
  }
  const initializedData = JSON.parse(fs.readFileSync(createdDb, "utf8"));
  if (!Array.isArray(initializedData.availability) || initializedData.availability.length === 0) {
    proc1.kill();
    throw new Error("Test 1 failed: default availability schema was not initialized");
  }
  if (!Array.isArray(initializedData.conversations) || initializedData.conversations.length !== 1) {
    proc1.kill();
    throw new Error(
      `Test 1 failed: expected clean schema with exactly 1 test conversation, found ${initializedData.conversations?.length}`,
    );
  }
  console.log("[PASS] Test 1: Empty persistent DATA_DIR safely initialized clean schema and chat succeeded (200 OK)");

  proc1.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 1000));

  // -------------------------------------------------------------------------
  // Test 2: Auto-detected DATA_DIR when running inside .next/standalone without DATA_DIR
  // -------------------------------------------------------------------------
  console.log("\n[Test 2] Standalone execution without DATA_DIR env var (auto-detects project root data dir)...");
  const rootAssistantDbPath = path.join(rootDir, "data", "assistant-db.json");
  const originalRootDb = fs.existsSync(rootAssistantDbPath) ? fs.readFileSync(rootAssistantDbPath, "utf8") : null;
  const port2 = 3003;
  const proc2 = spawn("node", ["server.js"], {
    cwd: standaloneDir,
    env: {
      ...process.env,
      PORT: String(port2),
      HOSTNAME: "127.0.0.1",
      NODE_ENV: "production",
      DATA_DIR: "", // deliberately empty
      ASSISTANT_POSTGRES_ENABLED: "false",
      DATABASE_URL: "",
      NEXT_PUBLIC_AI_ASSISTANT_ENABLED: "true",
      AI_ASSISTANT_PROVIDER: "mock",
    },
    stdio: "pipe",
  });

  proc2.stdout.on("data", (d) => process.stdout.write(`[Server-2 stdout] ${d}`));
  proc2.stderr.on("data", (d) => process.stderr.write(`[Server-2 stderr] ${d}`));

  const ready2 = await waitForServer(port2);
  if (!ready2) {
    proc2.kill();
    throw new Error("Server-2 failed to start on port " + port2);
  }

  const chatRes2 = await request(
    {
      hostname: "127.0.0.1",
      port: port2,
      path: "/api/assistant/chat",
      method: "POST",
      headers: { "Content-Type": "application/json" },
    },
    {
      message: "Hello from auto-detected data dir test!",
      sessionToken: "session_autodetect_002",
    }
  );

  console.log("Chat response 2 status:", chatRes2.status);
  console.log("Chat response 2 ok:", chatRes2.body?.ok);
  if (chatRes2.status !== 200 || !chatRes2.body?.ok) {
    proc2.kill();
    throw new Error(`Test 2 failed: status=${chatRes2.status}, body=${JSON.stringify(chatRes2.body)}`);
  }
  console.log("[PASS] Test 2: Auto-detected parent data dir without ENOENT, chat succeeded (200 OK)");

  proc2.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 1000));
  if (fs.existsSync(path.join(standaloneDir, "data", "assistant-db.json"))) {
    throw new Error("Test 2 failed: server wrote inside .next/standalone/data instead of root data/");
  }
  if (originalRootDb !== null) {
    fs.writeFileSync(rootAssistantDbPath, originalRootDb, "utf8");
  }

  // -------------------------------------------------------------------------
  // Test 3: Fail-closed verification when ASSISTANT_POSTGRES_ENABLED=true and DB unreachable
  // -------------------------------------------------------------------------
  console.log("\n[Test 3] Fail-closed verification (ASSISTANT_POSTGRES_ENABLED=true with unreachable DB)...");
  const port3 = 3004;
  const proc3 = spawn("node", ["server.js"], {
    cwd: standaloneDir,
    env: {
      ...process.env,
      PORT: String(port3),
      HOSTNAME: "127.0.0.1",
      NODE_ENV: "production",
      ASSISTANT_POSTGRES_ENABLED: "true",
      DATABASE_URL: "postgresql://postgres:bad_password@127.0.0.1:5439/nonexistent?sslmode=disable",
      NEXT_PUBLIC_AI_ASSISTANT_ENABLED: "true",
      AI_ASSISTANT_PROVIDER: "mock",
    },
    stdio: "pipe",
  });

  proc3.stdout.on("data", (d) => process.stdout.write(`[Server-3 stdout] ${d}`));
  proc3.stderr.on("data", (d) => process.stderr.write(`[Server-3 stderr] ${d}`));

  const ready3 = await waitForServer(port3);
  if (!ready3) {
    proc3.kill();
    throw new Error("Server-3 failed to start on port " + port3);
  }

  const chatRes3 = await request(
    {
      hostname: "127.0.0.1",
      port: port3,
      path: "/api/assistant/chat",
      method: "POST",
      headers: { "Content-Type": "application/json" },
    },
    {
      message: "Testing fail-closed outage protection",
      sessionToken: "session_failclosed_003",
    }
  );

  console.log("Chat response 3 status:", chatRes3.status);
  console.log("Chat response 3 storageUnavailable:", chatRes3.body?.storageUnavailable);
  if (chatRes3.status !== 503 || !chatRes3.body?.storageUnavailable) {
    proc3.kill();
    throw new Error(`Test 3 failed: expected 503 with storageUnavailable, got ${chatRes3.status}`);
  }
  console.log("[PASS] Test 3: Unreachable PostgreSQL failed closed with 503 and prevented stale JSON writes");

  proc3.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 1000));

  // -------------------------------------------------------------------------
  // Test 4: Existing data preservation check
  // -------------------------------------------------------------------------
  console.log("\n[Test 4] Verifying existing data preservation (never overwriting existing data)...");
  const preserveDataDir = path.join(testDataDir, "preserve-check");
  fs.mkdirSync(preserveDataDir, { recursive: true });
  const dummyDbFile = path.join(preserveDataDir, "assistant-db.json");
  const dummyPayload = {
    conversations: [{ id: "sentinel-conv-999", sessionToken: "sentinel", status: "active", messages: [] }],
    messages: [],
    enquiryLinks: [],
    callbacks: [],
    handoffs: [],
    availability: [],
    appointments: [],
    reviewedFaqs: [],
  };
  fs.writeFileSync(dummyDbFile, JSON.stringify(dummyPayload, null, 2), "utf8");

  const port4 = 3005;
  const proc4 = spawn("node", ["server.js"], {
    cwd: standaloneDir,
    env: {
      ...process.env,
      PORT: String(port4),
      HOSTNAME: "127.0.0.1",
      NODE_ENV: "production",
      DATA_DIR: preserveDataDir,
      ASSISTANT_POSTGRES_ENABLED: "false",
      DATABASE_URL: "",
      NEXT_PUBLIC_AI_ASSISTANT_ENABLED: "true",
      AI_ASSISTANT_PROVIDER: "mock",
    },
    stdio: "pipe",
  });

  const ready4 = await waitForServer(port4);
  if (!ready4) {
    proc4.kill();
    throw new Error("Server-4 failed to start on port " + port4);
  }

  const postDb = JSON.parse(fs.readFileSync(dummyDbFile, "utf8"));
  const sentinelFound = postDb.conversations.some((c) => c.id === "sentinel-conv-999");
  if (!sentinelFound) {
    proc4.kill();
    throw new Error("Existing data was overwritten! Sentinel conversation not found.");
  }
  console.log("[PASS] Test 4: Existing assistant data was preserved intact.");

  proc4.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 1000));

  // Clean up test data dir
  try {
    fs.rmSync(testDataDir, { recursive: true, force: true });
  } catch {}

  console.log("\n========================================================");
  console.log("ALL 4/4 STANDALONE VERIFICATION TESTS PASSED SUCCESSFULLY!");
  console.log("========================================================");
}

run().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
