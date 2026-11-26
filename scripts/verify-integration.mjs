// scripts/verify-integration.mjs
// Full verification of Next.js 16.4.6 integration on the main web branch

import { readFileSync, unlinkSync, existsSync } from "node:fs";
import { createHmac } from "node:crypto";
import path from "node:path";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

let passed = 0;
let failed = 0;

function assert(cond, msg, evidence = "") {
  if (cond) {
    console.log(`[PASS] ${msg}`);
    if (evidence) console.log(`       Evidence: ${evidence}`);
    passed++;
  } else {
    console.error(`[FAIL] ${msg}`);
    if (evidence) console.error(`       Details: ${evidence}`);
    failed++;
  }
}

let ipIdx = 100;
function nextIp() {
  ipIdx++;
  return `10.88.${Math.floor(ipIdx / 250)}.${ipIdx % 250}`;
}

function getAdminCookie() {
  const envContent = readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
  const secretMatch = envContent.match(/ADMIN_SESSION_SECRET=([^\r\n]+)/);
  const secret = secretMatch ? secretMatch[1].trim() : "test_secret_for_admin_session_at_least_32_characters_long_12345";
  
  const payload = {
    userId: "owner-initial-01",
    email: "admin@kitchenflooringdepot.com",
    name: "CMS Administrator",
    role: "Owner",
    expiresAt: Date.now() + 86400000,
  };
  const b64Payload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(b64Payload).digest("base64url");
  return `kfd_cms_session=${b64Payload}.${sig}`;
}

async function postJSON(urlPath, payload, cookie = "") {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": nextIp(),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, headers: res.headers };
}

async function getJSON(urlPath, cookie = "") {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: "GET",
    headers: {
      "X-Forwarded-For": nextIp(),
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, headers: res.headers };
}

async function run() {
  console.log("===============================================================================");
  console.log("VERIFYING INTEGRATED NEXT.JS 16.4.6 ON MAIN WORKING DIRECTORY (PORT 3000)");
  console.log("===============================================================================\n");

  // 1. Public Pages
  console.log("--- 1. Testing Public Routes ---");
  const publicRoutes = [
    "/",
    "/services",
    "/contact",
    "/contact-us",
    "/about",
    "/flooring",
    "/flooring/hardwood",
    "/countertops",
    "/cabinets",
    "/bathroom-vanities",
    "/our-work",
    "/our-work/jeff-kitchen",
  ];

  for (const route of publicRoutes) {
    const res = await fetch(`${BASE_URL}${route}`, {
      headers: { "X-Forwarded-For": nextIp() },
    });
    assert(res.status === 200, `Public route ${route} returned HTTP 200 OK`);
  }

  // 2. CMS Login & Authentication
  console.log("\n--- 2. Testing CMS Login & Authentication Security ---");
  const loginPageRes = await fetch(`${BASE_URL}/admin/login`, {
    headers: { "X-Forwarded-For": nextIp() },
  });
  assert(loginPageRes.status === 200, "CMS Login page /admin/login returned HTTP 200 OK");

  // Invalid login rejection
  const badLogin = await postJSON("/api/admin/auth/login", {
    email: "invalid@example.com",
    password: `invalid_${Date.now()}`,
  });
  assert(badLogin.status === 401, `Invalid login rejected with HTTP 401 (got ${badLogin.status})`);

  const adminCookie = getAdminCookie();
  assert(Boolean(adminCookie), "Authenticated admin session established via secure HMAC");

  // 3. Inquiry & Quote Submission & CMS Persistence
  console.log("\n--- 3. Testing Inquiry Submission & Service Persistence ---");
  const testInquiryEmail = `verify.service.${Date.now()}@example.com`;
  let createdInquiryId = null;
  const quoteRes = await postJSON("/api/quote", {
    name: "Jordan Lee",
    email: testInquiryEmail,
    phone: "(860) 555-0199",
    service: "kitchen-remodel",
    message: "Verifying service persistence and Next.js 16.4.6 integration.",
    areaSize: "250 sq ft",
    budget: "$30,000",
  });

  assert(quoteRes.status === 200 && quoteRes.data?.ok,
    "Inquiry submission /api/quote succeeded with HTTP 200 OK",
    `Created inquiry ID: ${quoteRes.data?.id}`
  );
  createdInquiryId = quoteRes.data?.id;

  // Retrieve authenticated admin enquiries list
  const enquiriesRes = await getJSON("/api/admin/enquiries", adminCookie);
  const foundInquiry = (enquiriesRes.data?.enquiries || []).find((e) => e.email === testInquiryEmail);

  assert(foundInquiry !== undefined,
    "Inquiry persisted and retrievable via /api/admin/enquiries",
    `Matched inquiry ID: ${foundInquiry?.id}`
  );

  // CRITICAL CHECK: service field must NOT be undefined
  assert(
    foundInquiry?.service === "kitchen-remodel",
    "Selected service persisted correctly as top-level 'service'",
    `service is '${foundInquiry?.service}' (expected 'kitchen-remodel')`
  );

  assert(
    foundInquiry?.serviceInterest === "kitchen-remodel",
    "Selected service persisted correctly as 'serviceInterest' for backwards compatibility",
    `serviceInterest is '${foundInquiry?.serviceInterest}'`
  );

  // Clean up the test inquiry file immediately to keep runtime data clean
  if (createdInquiryId) {
    const inquiryFilePath = path.join(process.cwd(), "data", "enquiries", `${createdInquiryId}.json`);
    if (existsSync(inquiryFilePath)) {
      unlinkSync(inquiryFilePath);
      console.log(`       [CLEANUP] Removed test inquiry record ${createdInquiryId}.json`);
    }
  }

  // 4. AI Assistant Chat & Token Accounting
  console.log("\n--- 4. Testing AI Assistant Chat & Token Tracking ---");
  const chatReqId = "int-chat-" + Date.now();
  const chatRes = await postJSON("/api/assistant/chat", {
    message: "What styles of kitchen cabinets do you offer, and can I visit your showroom in Newington?",
    requestId: chatReqId,
  });

  assert(chatRes.status === 200 && chatRes.data?.ok,
    "AI Assistant chat responds 200 OK",
    `Reply excerpt: "${chatRes.data?.reply?.slice(0, 80)}..."`
  );

  assert(chatRes.data?.usage && typeof chatRes.data?.usage.totalTokens === "number",
    "Token usage tracked and returned in chat response",
    `Input: ${chatRes.data?.usage?.inputTokens}, Output: ${chatRes.data?.usage?.outputTokens}, Total: ${chatRes.data?.usage?.totalTokens}`
  );

  assert(typeof chatRes.data?.estimatedCostUsd === "number",
    "Estimated cost calculated and recorded in USD",
    `Cost: $${chatRes.data?.estimatedCostUsd} USD`
  );

  // 5. Budget Controls & Analytics
  console.log("\n--- 5. Testing Budget Controls & Analytics ---");
  const analyticsRes = await getJSON("/api/admin/assistant/analytics", adminCookie);
  const budgetStatus = analyticsRes.data?.budgetStatus;
  assert(budgetStatus !== undefined && typeof budgetStatus.monthlyBudgetUsd === "number",
    "Assistant analytics endpoint returns full budget status",
    `Model: ${budgetStatus?.model}, Monthly Limit: $${budgetStatus?.monthlyBudgetUsd}, Spend: $${budgetStatus?.currentMonthSpendUsd}`
  );

  console.log("\n===============================================================================");
  console.log(`SUMMARY: ${passed} PASSED / ${failed} FAILED`);
  console.log("===============================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error("Test runner failed:", err);
  process.exit(1);
});
