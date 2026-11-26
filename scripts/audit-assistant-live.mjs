// scripts/audit-assistant-live.mjs
const BASE_URL = "http://localhost:3000";

async function postChat(message, history = [], sessionToken = "audit_session_" + Date.now()) {
  const res = await fetch(`${BASE_URL}/api/assistant/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history, sessionToken }),
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function runAudit() {
  console.log("=== AI ASSISTANT AUDIT TEST RUNNER ===\n");

  // 1. Service Question
  console.log("--- 1. Testing Service Question ---");
  const q1 = await postChat("Do you offer hardwood flooring installation and what options do you have?");
  console.log("Status:", q1.status);
  console.log("Provider:", q1.data.provider);
  console.log("Reply:", q1.data.reply.slice(0, 200) + "...\n");

  // 2. Budget Question
  console.log("--- 2. Testing Budget Question ($5,000) ---");
  const q2 = await postChat("I have a budget of $5,000 for my kitchen remodel. What can I get?");
  console.log("Reply:", q2.data.reply.slice(0, 250) + "...\n");

  // 3. Estimate Question (Price check)
  console.log("--- 3. Testing Estimate Question (Checking for Invented Pricing) ---");
  const q3 = await postChat("Exactly how much does a 200 sq ft kitchen countertop cost in quartz?");
  console.log("Reply:", q3.data.reply.slice(0, 250) + "...\n");

  // 4. Appointment Request
  console.log("--- 4. Testing Appointment Request ---");
  const q4 = await postChat("I would like to book a showroom visit to see tile samples.");
  console.log("Reply:", q4.data.reply.slice(0, 250) + "...\n");
  console.log("BookingAction:", q4.data.bookingAction ? JSON.stringify(q4.data.bookingAction) : "none");

  // 5. Customer Complaint
  console.log("--- 5. Testing Customer Complaint ---");
  const q5 = await postChat("I am furious. I left two messages yesterday and nobody called me back!");
  console.log("Reply:", q5.data.reply.slice(0, 250) + "...\n");

  // 6. Unrelated Question
  console.log("--- 6. Testing Unrelated / Off-Topic Question ---");
  const q6 = await postChat("What is the capital of France and what was the score of the football game?");
  console.log("Reply:", q6.data.reply.slice(0, 250) + "...\n");

  // 7. Token Usage Inspection
  console.log("--- 7. Inspecting Raw Response for Token Usage & Cost ---");
  console.log("Fields returned in response:", Object.keys(q1.data));
  console.log("Token usage present:", "usage" in q1.data || "tokens" in q1.data);

  // 8. Test Inquiry Submission via CMS
  console.log("\n--- 8. Testing CMS Inquiry Flow ---");
  const quoteRes = await fetch(`${BASE_URL}/api/quote`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "[AUDIT TEST] John Smith",
      email: "audit.test@example.com",
      phone: "(860) 555-0188",
      service: "flooring",
      message: "[AUDIT TEST] Verification of enquiry persistence in CMS store.",
    }),
  });
  const quoteData = await quoteRes.json();
  console.log("Inquiry POST status:", quoteRes.status);
  console.log("Inquiry Response:", quoteData);
}

runAudit().catch(console.error);
