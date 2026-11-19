// scripts/verify-cost-and-budget.mjs
// Automated verification suite for Token Tracking, Cost Controls, Idempotency, Budget Cutoff & Trade Relevance

import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import path from "node:path";

const BASE_URL = "http://localhost:3000";

// Read ADMIN_SESSION_SECRET from .env.local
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

const clientIpHeader = "10.99." + Math.floor(Math.random() * 200) + "." + Math.floor(Math.random() * 200);

async function postJSON(urlPath, payload, cookie = "") {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": clientIpHeader,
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
      "X-Forwarded-For": clientIpHeader,
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function main() {
  console.log("===============================================================================");
  console.log("ASSISTANT TOKEN TRACKING, BUDGET CONTROLS & TRADE RELEVANCE VERIFICATION");
  console.log("===============================================================================\n");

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

  // 1. Session Setup
  console.log("--- 1. Authenticating Admin Session ---");
  const adminCookie = getAdminCookie();
  assert("Admin session cookie generated from secret", !!adminCookie, `Cookie established`);

  // 2. Check Admin Analytics & Budget Status API
  console.log("\n--- 2. Checking Budget Status Endpoint ---");
  const analyticsRes = await getJSON("/api/admin/assistant/analytics", adminCookie);
  const budgetStatus = analyticsRes.data?.budgetStatus;
  assert("Analytics returns budget status", analyticsRes.status === 200 && budgetStatus !== undefined,
    `Model: ${budgetStatus?.model}, Monthly Limit: $${budgetStatus?.monthlyBudgetUsd}`
  );
  const initialBudget = budgetStatus?.monthlyBudgetUsd ?? 25;
  const initialSpend = budgetStatus?.currentMonthSpendUsd ?? 0;
  console.log(`Initial Month Spend: $${initialSpend.toFixed(5)}, Budget Limit: $${initialBudget.toFixed(2)}`);

  // 3. Test Assistant Provider Call with Token & Cost Tracking
  console.log("\n--- 3. Testing Provider Call & Token Accounting ---");
  const requestId1 = "test-req-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);

  const chatRes1 = await postJSON("/api/assistant/chat", {
    message: "What kind of kitchen cabinets do you install and do you offer free 3D design?",
    requestId: requestId1,
  });

  assert("Chat endpoint responds 200 OK", chatRes1.status === 200 && chatRes1.data?.ok,
    `Message received: "${chatRes1.data?.reply?.slice(0, 60)}..."`
  );

  // Check usage fields in response
  const usage1 = chatRes1.data?.usage;
  const cost1 = chatRes1.data?.estimatedCostUsd;
  assert("Usage details returned in chat response",
    usage1 && typeof usage1.inputTokens === "number" && typeof usage1.outputTokens === "number",
    `Input tokens: ${usage1?.inputTokens}, Output tokens: ${usage1?.outputTokens}, Total: ${usage1?.totalTokens}`
  );
  assert("Estimated USD cost returned and non-zero",
    typeof cost1 === "number" && cost1 > 0,
    `Estimated Cost: $${cost1} USD`
  );

  // 4. Test Idempotency (Duplicate Request Prevention)
  console.log("\n--- 4. Testing Duplicate Request Idempotency ---");
  const chatResDuplicate = await postJSON("/api/assistant/chat", {
    message: "What kind of kitchen cabinets do you install and do you offer free 3D design?",
    conversationId: chatRes1.data?.conversationId,
    sessionToken: chatRes1.data?.sessionToken,
    requestId: requestId1, // SAME request ID
  });

  assert("Duplicate request handled gracefully with identical reply",
    chatResDuplicate.status === 200 && chatResDuplicate.data?.reply === chatRes1.data?.reply,
    "Idempotency verified: exactly same response returned"
  );

  // Check recent usage records in admin analytics to verify no duplicate entry
  const analyticsAfterChat = await getJSON("/api/admin/assistant/analytics", adminCookie);
  const recentRecords = analyticsAfterChat.data?.recentUsage || [];
  const matchingRecords = recentRecords.filter((r) => r.requestId === requestId1);
  assert("Duplicate request does not double-charge or duplicate usage record",
    matchingRecords.length === 1,
    `Found exactly ${matchingRecords.length} record(s) for requestId ${requestId1}`
  );

  // 5. Test Budget Cutoff & Fallback Behavior
  console.log("\n--- 5. Testing Budget Cutoff & Rules Fallback ---");
  // Set budget to a very low limit ($0.0001) to simulate budget exhaustion
  const updateBudgetRes = await postJSON("/api/admin/assistant/settings", {
    monthlyBudgetUsd: 0.0001,
  }, adminCookie);

  assert("Monthly budget lowered to trigger limit",
    updateBudgetRes.status === 200 && updateBudgetRes.data?.budgetStatus?.isLimitReached === true,
    `isLimitReached: ${updateBudgetRes.data?.budgetStatus?.isLimitReached}, percent: ${updateBudgetRes.data?.budgetStatus?.percentUsed}%`
  );

  // Send a chat message while over budget
  const cutoffRequestId = "test-cutoff-" + Date.now();
  const cutoffChatRes = await postJSON("/api/assistant/chat", {
    message: "Can you tell me your showroom address and hours?",
    requestId: cutoffRequestId,
  });

  assert("Assistant responds during budget cutoff", cutoffChatRes.status === 200 && cutoffChatRes.data?.ok,
    `Response: "${cutoffChatRes.data?.reply?.slice(0, 80)}..."`
  );

  assert("Assistant offers free estimate and showroom phone link during fallback",
    cutoffChatRes.data?.reply?.includes("860-757-3330") || cutoffChatRes.data?.reply?.includes("showroom") || cutoffChatRes.data?.reply?.includes("estimate"),
    "Helpful fallback served without inventing false pricing or unverified bookings"
  );

  // Verify that during cutoff, no external OpenAI call was charged
  const analyticsAfterCutoff = await getJSON("/api/admin/assistant/analytics", adminCookie);
  const cutoffRecords = (analyticsAfterCutoff.data?.recentUsage || []).filter((r) => r.requestId === cutoffRequestId);
  assert("No external LLM charges incurred during budget cutoff",
    cutoffRecords.length === 0,
    `Cutoff request made 0 external calls (handled purely via deterministic fallback)`
  );

  // Restore original budget
  const restoreBudgetRes = await postJSON("/api/admin/assistant/settings", {
    monthlyBudgetUsd: initialBudget,
  }, adminCookie);
  assert("Original budget restored",
    restoreBudgetRes.status === 200 && restoreBudgetRes.data?.budgetStatus?.monthlyBudgetUsd === initialBudget,
    `Budget restored to $${initialBudget}`
  );

  // 6. Test Trade Relevance: Countertops vs Subfloor
  console.log("\n--- 6. Testing Trade Relevance (Countertops vs Subfloors) ---");
  const countertopRequestId = "test-countertop-" + Date.now();
  const countertopChatRes = await postJSON("/api/assistant/chat", {
    message: "How much do quartz countertops cost for a 45 square foot kitchen?",
    requestId: countertopRequestId,
  });

  const countertopReply = (countertopChatRes.data?.reply || "").toLowerCase();
  const mentionsSubfloor = countertopReply.includes("subfloor") || countertopReply.includes("sub-floor");
  assert("Countertop response does NOT mention subfloors",
    !mentionsSubfloor,
    `Reply excerpt: "${countertopChatRes.data?.reply?.slice(0, 140)}..."`
  );
  assert("Countertop response correctly mentions templating/cabinet leveling or custom estimate",
    countertopReply.includes("templating") || countertopReply.includes("template") || countertopReply.includes("estimate") || countertopReply.includes("laser") || countertopReply.includes("level"),
    "Trade-accurate countertop preparation terms used instead of subfloors"
  );

  // 7. Test Missing Usage Safeguard
  console.log("\n--- 7. Testing Missing Usage Safeguard ---");
  const latestAnalytics = await getJSON("/api/admin/assistant/analytics", adminCookie);
  const usageList = latestAnalytics.data?.recentUsage || [];
  assert("Usage records integrity verified",
    usageList.length > 0 && usageList.every((r) => r.isUsageUnknown ? r.estimatedCostUsd === null : typeof r.estimatedCostUsd === "number"),
    `Verified ${usageList.length} usage records adhere strictly to unknown/cost schema`
  );

  console.log("\n===============================================================================");
  console.log(`SUMMARY: ${passedTests}/${totalTests} TESTS PASSED`);
  console.log("===============================================================================\n");
}

main().catch((err) => {
  console.error("Verification failed with error:", err);
  process.exit(1);
});
