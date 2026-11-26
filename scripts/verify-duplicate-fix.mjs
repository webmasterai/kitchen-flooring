// scripts/verify-duplicate-fix.mjs
// Verification script for PageHero overlay & Chat Assistant deduplication

const BASE_URL = "http://localhost:3000";

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`[PASS] ${message}`);
    passed++;
  } else {
    console.error(`[FAIL] ${message}`);
    failed++;
  }
}

async function run() {
  console.log("=== Running Hero Overlay & Chat Deduplication Verification ===\n");

  // 1. Verify PageHero overlay fixes on Detail Pages
  console.log("--- 1. Checking Detail Pages PageHero HTML & Overlay ---");
  const detailRoutes = [
    "/flooring/hardwood",
    "/our-work/transitional-white-kitchen-remodel",
    "/about",
    "/contact",
  ];

  for (const route of detailRoutes) {
    const res = await fetch(`${BASE_URL}${route}`);
    const html = await res.text();
    assert(res.status === 200, `${route} returned 200 OK`);
    assert(
      !html.includes("opacity-40"),
      `${route} does not have excessive opacity-40 on hero image`,
    );
    assert(
      !html.includes("from-black/85 via-black/70 to-black/40"),
      `${route} removed excessively dark 85%/70% black overlay`,
    );
    assert(
      html.includes("page-hero"),
      `${route} contains shared page-hero component`,
    );
  }

  // 2. Chat Assistant: Exactly 1 user message and 1 assistant reply per send
  console.log("\n--- 2. Checking Single Send Message & Reply Count ---");
  const sessionToken = "sess_test_" + Date.now();
  const sendRes = await fetch(`${BASE_URL}/api/assistant/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "Do you offer hardwood flooring installation?",
      sessionToken,
    }),
  });
  const sendData = await sendRes.json();
  assert(sendRes.status === 200 && sendData.ok, "POST /api/assistant/chat succeeds");
  assert(Boolean(sendData.reply), "Assistant returned a reply");
  assert(Boolean(sendData.conversationId), "Conversation ID assigned");

  const convId = sendData.conversationId;

  // Query conversation messages
  const listRes = await fetch(
    `${BASE_URL}/api/assistant/chat?conversationId=${convId}&sessionToken=${encodeURIComponent(sessionToken)}`,
  );
  const listData = await listRes.json();
  assert(listData.ok, "GET /api/assistant/chat returns conversation messages");
  
  const userMsgs = listData.messages.filter((m) => m.role === "user");
  const assistantMsgs = listData.messages.filter((m) => m.role === "assistant");
  assert(userMsgs.length === 1, `Exactly 1 user message in DB (found: ${userMsgs.length})`);
  assert(assistantMsgs.length === 1, `Exactly 1 assistant reply in DB (found: ${assistantMsgs.length})`);

  // 3. Polling Deduplication Check
  console.log("\n--- 3. Checking Polling Deduplication ---");
  // Simulate polling twice in succession
  const poll1 = await fetch(
    `${BASE_URL}/api/assistant/chat?conversationId=${convId}&sessionToken=${encodeURIComponent(sessionToken)}`,
  );
  const pollData1 = await poll1.json();
  const poll2 = await fetch(
    `${BASE_URL}/api/assistant/chat?conversationId=${convId}&sessionToken=${encodeURIComponent(sessionToken)}`,
  );
  const pollData2 = await poll2.json();

  assert(pollData1.messages.length === 2, `Poll 1 returns 2 total messages (found: ${pollData1.messages.length})`);
  assert(pollData2.messages.length === 2, `Poll 2 returns 2 total messages without duplicates (found: ${pollData2.messages.length})`);

  // 4. Intentional Re-send of Same Text in Later Turn
  console.log("\n--- 4. Checking Intentional Re-send of Same Text ---");
  const sendAgainRes = await fetch(`${BASE_URL}/api/assistant/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "Do you offer hardwood flooring installation?",
      conversationId: convId,
      sessionToken,
    }),
  });
  const sendAgainData = await sendAgainRes.json();
  assert(sendAgainRes.status === 200 && sendAgainData.ok, "Second send of same text succeeds");

  const listAfterRes = await fetch(
    `${BASE_URL}/api/assistant/chat?conversationId=${convId}&sessionToken=${encodeURIComponent(sessionToken)}`,
  );
  const listAfterData = await listAfterRes.json();
  const userMsgsAfter = listAfterData.messages.filter((m) => m.role === "user");
  const assistantMsgsAfter = listAfterData.messages.filter((m) => m.role === "assistant");

  assert(
    userMsgsAfter.length === 2,
    `Deliberate repeat user message allowed and recorded as distinct message #2 (found: ${userMsgsAfter.length})`,
  );
  assert(
    assistantMsgsAfter.length === 2,
    `Deliberate repeat triggered exactly one additional assistant reply #2 (found: ${assistantMsgsAfter.length})`,
  );

  // 5. Check History Restore on Refresh
  console.log("\n--- 5. Checking History Restore on Page Refresh / Reopen ---");
  const restoreRes = await fetch(
    `${BASE_URL}/api/assistant/chat?conversationId=${convId}&sessionToken=${encodeURIComponent(sessionToken)}`,
  );
  const restoreData = await restoreRes.json();
  assert(restoreData.ok, "Restore endpoint returned conversation");
  assert(restoreData.messages.length === 4, `Restored messages has exactly 4 messages with no phantom duplicates (found: ${restoreData.messages.length})`);

  // Check unique IDs on all messages
  const ids = restoreData.messages.map((m) => m.id);
  const uniqueIds = new Set(ids);
  assert(uniqueIds.size === ids.length, "All messages in restored conversation have unique IDs");

  console.log("\n========================================");
  console.log(`Total: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
  console.log("========================================");

  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
