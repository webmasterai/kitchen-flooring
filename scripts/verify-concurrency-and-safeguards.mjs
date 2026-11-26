// scripts/verify-concurrency-and-safeguards.mjs
// Verification of In-Flight Concurrency, In-Flight Duplicate Deduplication,
// Atomic Reservation Safeguards, Stale Reservation Expiration & Natural Fallback.

import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import path from "node:path";

const BASE_URL = "http://localhost:3000";

function getAdminCookie() {
  try {
    const envFile = readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
    const match = envFile.match(/ADMIN_SESSION_SECRET=([^\r\n]+)/);
    if (!match) throw new Error("ADMIN_SESSION_SECRET not found in .env.local");
    const secret = match[1].trim();
    const payload = {
      userId: "owner-initial-01",
      email: "admin@kitchenflooringdepot.com",
      name: "CMS Administrator",
      role: "Owner",
      expiresAt: Date.now() + 86400000,
    };
    const b64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const signature = createHmac("sha256", secret).update(b64).digest("base64url");
    return `kfd_cms_session=${b64}.${signature}`;
  } catch (err) {
    console.error("Failed to generate admin cookie:", err);
    return "";
  }
}

let ipCounter = 10;
function nextClientIp() {
  ipCounter++;
  return `10.88.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

async function postJSON(urlPath, payload, cookie = "") {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": nextClientIp(),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function getJSON(urlPath, cookie = "") {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: "GET",
    headers: {
      "X-Forwarded-For": nextClientIp(),
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function main() {
  console.log("===============================================================================");
  console.log("CONCURRENCY, IN-FLIGHT DEDUPLICATION & BUDGET SAFEGUARDS VERIFICATION");
  console.log("===============================================================================\n");

  const adminCookie = getAdminCookie();
  let passedTests = 0;
  let totalTests = 0;

  function assert(name, condition, details = "") {
    totalTests++;
    if (condition) {
      console.log(`[PASS] ${name}`);
      if (details) console.log(`       Evidence: ${details}`);
      passedTests++;
    } else {
      console.error(`[FAIL] ${name}`);
      if (details) console.error(`       Details: ${details}`);
    }
  }

  // 1. Initial State
  const initialAnalytics = await getJSON("/api/admin/assistant/analytics", adminCookie);
  const initialStatus = initialAnalytics.data?.budgetStatus;
  const initialBudget = initialStatus?.monthlyBudgetUsd ?? 25;
  const currentSpend = initialStatus?.currentMonthSpendUsd ?? 0;
  console.log(`Initial Month Spend: $${currentSpend.toFixed(5)}, Monthly Budget: $${initialBudget.toFixed(2)}`);

  // 2. TEST: In-Flight Duplicate Request ID Deduplication
  // Fire 2 simultaneous requests with the EXACT SAME requestId at the same millisecond.
  console.log("\n--- TEST 1: In-Flight Duplicate Request ID Race Condition ---");
  const duplicateSharedRequestId = "race-dup-" + Date.now();
  console.log(`Dispatching 2 simultaneous requests with shared requestId: ${duplicateSharedRequestId}`);

  const [simultaneousRes1, simultaneousRes2] = await Promise.all([
    postJSON("/api/assistant/chat", {
      message: "What finishes are available for hardwood flooring?",
      requestId: duplicateSharedRequestId,
    }),
    postJSON("/api/assistant/chat", {
      message: "What finishes are available for hardwood flooring?",
      requestId: duplicateSharedRequestId,
    }),
  ]);

  assert("Simultaneous request 1 succeeds (200 OK)",
    simultaneousRes1.status === 200 && simultaneousRes1.data?.ok,
    `Res 1 received (${simultaneousRes1.data?.reply?.slice(0, 50)}...)`
  );

  assert("Simultaneous request 2 succeeds (200 OK)",
    simultaneousRes2.status === 200 && simultaneousRes2.data?.ok,
    `Res 2 received (${simultaneousRes2.data?.reply?.slice(0, 50)}...)`
  );

  assert("Both in-flight requests received identical response",
    simultaneousRes1.data?.reply === simultaneousRes2.data?.reply,
    "Shared in-flight execution promise returned exact same answer to both callers"
  );

  // Check usage records in database
  const analyticsAfterDup = await getJSON("/api/admin/assistant/analytics", adminCookie);
  const matchingRecords = (analyticsAfterDup.data?.recentUsage || []).filter(
    (r) => r.requestId === duplicateSharedRequestId
  );
  assert("Zero duplicate billing: exactly 1 usage record created",
    matchingRecords.length === 1,
    `Found exactly ${matchingRecords.length} record(s) in DB for ${duplicateSharedRequestId}`
  );

  // 3. TEST: Simultaneous Requests Near Budget Limit
  console.log("\n--- TEST 2: Simultaneous Requests Near Budget Limit ---");
  // Set budget slightly above current spend + 1 reservation (~$0.0006)
  const latestStatus = (await getJSON("/api/admin/assistant/analytics", adminCookie)).data?.budgetStatus;
  const tightSpend = latestStatus?.currentMonthSpendUsd ?? 0;
  const tightBudget = tightSpend + 0.0006; // allows ~1 call, blocks parallel calls
  await postJSON("/api/admin/assistant/settings", { monthlyBudgetUsd: tightBudget }, adminCookie);
  console.log(`Set tight budget ceiling to $${tightBudget.toFixed(5)} (Current spend: $${tightSpend.toFixed(5)})`);

  // Dispatch 3 concurrent requests simultaneously with distinct requestIds
  const concurrentReq1 = "tight-1-" + Date.now();
  const concurrentReq2 = "tight-2-" + Date.now();
  const concurrentReq3 = "tight-3-" + Date.now();

  const [tightRes1, tightRes2, tightRes3] = await Promise.all([
    postJSON("/api/assistant/chat", {
      message: "Tell me about granite countertops.",
      requestId: concurrentReq1,
    }),
    postJSON("/api/assistant/chat", {
      message: "Tell me about tile backsplash.",
      requestId: concurrentReq2,
    }),
    postJSON("/api/assistant/chat", {
      message: "Tell me about laminate flooring.",
      requestId: concurrentReq3,
    }),
  ]);

  const allTight = [tightRes1, tightRes2, tightRes3];
  const allSucceeded = allTight.every((r) => r.status === 200 && r.data?.ok);
  assert("All simultaneous requests near budget limit succeed with 200 OK",
    allSucceeded,
    "All callers received valid, graceful responses"
  );

  // Verify that budget was never exceeded despite parallel calls
  const finalTightAnalytics = await getJSON("/api/admin/assistant/analytics", adminCookie);
  const finalTightSpend = finalTightAnalytics.data?.budgetStatus?.currentMonthSpendUsd ?? 0;
  assert("Total spend respected the tight budget ceiling",
    finalTightSpend <= tightBudget + 0.0001,
    `Final spend: $${finalTightSpend.toFixed(5)} <= Budget limit: $${tightBudget.toFixed(5)}`
  );

  // 4. TEST: Natural Customer Fallback Message
  console.log("\n--- TEST 3: Customer-Facing Fallback Experience ---");
  // Set budget below spend to force fallback
  await postJSON("/api/admin/assistant/settings", { monthlyBudgetUsd: 0.0001 }, adminCookie);

  const fallbackReqId = "fallback-test-" + Date.now();
  const fallbackRes = await postJSON("/api/assistant/chat", {
    message: "I want an estimate for new kitchen cabinets.",
    requestId: fallbackReqId,
  });

  const replyText = fallbackRes.data?.reply || "";
  const containsCapacityMention = /capacity limit|budget limit|exceeded limit|ai quota/i.test(replyText);
  assert("Customer fallback does NOT expose internal capacity or budget limits",
    !containsCapacityMention,
    `Customer reply: "${replyText.slice(0, 100)}..."`
  );

  const containsStaffAssistance =
    replyText.includes("estimate") && (replyText.includes("showroom") || replyText.includes("860-757-3330"));
  assert("Customer fallback naturally guides visitor to free estimate and showroom staff",
    containsStaffAssistance,
    "Warm, professional transition to Newington showroom specialists"
  );

  // Restore initial budget
  await postJSON("/api/admin/assistant/settings", { monthlyBudgetUsd: initialBudget }, adminCookie);
  console.log(`\nRestored original monthly budget to $${initialBudget.toFixed(2)}`);

  console.log("\n===============================================================================");
  console.log(`SUMMARY: ${passedTests}/${totalTests} TESTS PASSED`);
  console.log("===============================================================================\n");
}

main().catch((err) => {
  console.error("Verification failed with error:", err);
  process.exit(1);
});
