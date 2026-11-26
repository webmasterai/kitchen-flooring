import assert from "node:assert";

const BASE_URL = "http://localhost:3000";

async function runAllTests() {
  console.log("=== KFD AI Sales Assistant Comprehensive Verification Suite ===");
  let passed = 0;
  let failed = 0;

  function test(description, passedCondition, details) {
    if (passedCondition) {
      console.log(`[PASS] ${description}`);
      passed++;
    } else {
      console.error(`[FAIL] ${description} -> Details:`, details);
      failed++;
    }
  }

  // 1. Direct Question Answering & Comparison
  console.log("\n1. Testing Direct Question Answering & RAG Grounding...");
  {
    const res = await fetch(`${BASE_URL}/api/assistant/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "What is the difference between quartz and granite countertops?",
        sessionToken: "test_session_1",
      }),
    });
    const data = await res.json();
    test("Endpoint returns ok: true", data.ok === true, data);
    test("Answers actual question comparing quartz and granite", 
      data.reply.toLowerCase().includes("quartz") && data.reply.toLowerCase().includes("granite"),
      data.reply.slice(0, 100)
    );
    test("Zero repetitive robotic 'not published' wording",
      !data.reply.includes("not published in our online catalog"),
      data.reply
    );
    test("Operating mode is live", data.mode === "live", data.mode);
  }

  // 2. Budget Handling ($5,000 budget inquiry)
  console.log("\n2. Testing Constructive Budget Handling ($5,000 budget)...");
  {
    const res = await fetch(`${BASE_URL}/api/assistant/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "My budget is $5,000; what can you do?",
        sessionToken: "test_session_2",
      }),
    });
    const data = await res.json();
    test("Recognizes stated budget without dismissing", 
      data.reply.includes("$5,000") || data.reply.toLowerCase().includes("budget"),
      data.reply.slice(0, 100)
    );
    test("Clarifies scope constructively (flooring, countertops, vanity)",
      data.reply.toLowerCase().includes("flooring") || data.reply.toLowerCase().includes("countertop"),
      data.reply.slice(0, 150)
    );
    test("Does not claim price is unverified/rejected",
      !data.reply.includes("are not published in our online catalog"),
      data.reply
    );
  }

  // 3. Off-Topic Query Handling
  console.log("\n3. Testing Off-Topic Question Handling...");
  {
    const res = await fetch(`${BASE_URL}/api/assistant/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Can you tell me the weather forecast for New York tomorrow?",
        sessionToken: "test_session_3",
      }),
    });
    const data = await res.json();
    test("Politely redirects off-topic query to KFD kitchen & flooring",
      data.reply.toLowerCase().includes("specialize") || data.reply.toLowerCase().includes("kitchen") || data.reply.toLowerCase().includes("flooring"),
      data.reply.slice(0, 150)
    );
    test("No robotic 'not published' excuse",
      !data.reply.includes("not published in our online catalog"),
      data.reply
    );
  }

  // 4. Complaint Handling & Escalation
  console.log("\n4. Testing Complaint Routing & Escalation...");
  {
    const res = await fetch(`${BASE_URL}/api/assistant/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "I have a serious complaint about my cabinet installation. It was terrible and damaged my wall. I need to speak to the owner right now.",
        sessionToken: "test_session_4",
      }),
    });
    const data = await res.json();
    test("Calm acknowledgment without promotional selling",
      data.reply.toLowerCase().includes("sorry") || data.reply.toLowerCase().includes("management"),
      data.reply.slice(0, 150)
    );
    test("No promotional estimate action attached to complaint",
      data.estimateAction === undefined,
      data.estimateAction
    );
  }

  // 5. Topic switch during discovery
  console.log("\n5. Testing Topic Switch During Discovery...");
  {
    const res = await fetch(`${BASE_URL}/api/assistant/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Explore flooring",
        sessionToken: "test_session_5",
        history: [{ role: "assistant", content: "What style of kitchen cabinets are you looking for?" }],
      }),
    });
    const data = await res.json();
    test("Immediately switches to flooring without repeating cabinet question",
      data.reply.toLowerCase().includes("flooring"),
      data.reply.slice(0, 150)
    );
  }

  // 6. Booking request during discovery
  console.log("\n6. Testing Booking Request During Discovery...");
  {
    const res = await fetch(`${BASE_URL}/api/assistant/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Can I book a showroom visit?",
        sessionToken: "test_session_6",
        history: [{ role: "assistant", content: "What room are you remodeling?" }],
      }),
    });
    const data = await res.json();
    test("Immediately enters booking flow",
      data.bookingAction !== undefined || data.reply.toLowerCase().includes("slot") || data.reply.toLowerCase().includes("consultation"),
      data
    );
  }

  // 7. Session Isolation (Unauthorized Cross-Session Access Fails Closed)
  console.log("\n7. Testing Customer Session Isolation...");
  {
    // Create a private conversation
    const createRes = await fetch(`${BASE_URL}/api/assistant/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Hello from private user A",
        sessionToken: "owner_secret_token_12345",
      }),
    });
    const createData = await createRes.json();
    const convId = createData.conversationId;

    // Unauthorized session B attempts to read convId without valid CMS auth or token
    const sneakRes = await fetch(`${BASE_URL}/api/assistant/chat?conversationId=${convId}&sessionToken=intruder_token_99999`);
    test("Unauthorized cross-session access returns 403 Forbidden", sneakRes.status === 403, sneakRes.status);

    // Missing session token attempts to read convId
    const noTokenRes = await fetch(`${BASE_URL}/api/assistant/chat?conversationId=${convId}`);
    test("Missing session token returns 403 Forbidden", noTokenRes.status === 403, noTokenRes.status);

    // Legitimate owner reads with their session token
    const validRes = await fetch(`${BASE_URL}/api/assistant/chat?conversationId=${convId}&sessionToken=owner_secret_token_12345`);
    test("Owner access succeeds with 200 OK", validRes.status === 200, validRes.status);
  }

  // 8. Incremental Polling Latency & Cursor-based updates
  console.log("\n8. Testing Incremental Polling with Cursor...");
  {
    const pollStart = Date.now();
    const createRes = await fetch(`${BASE_URL}/api/assistant/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Initial message for latency test",
        sessionToken: "latency_session_token",
      }),
    });
    const cData = await createRes.json();
    const convId = cData.conversationId;

    // Fetch messages using cursor
    const nowTime = Date.now();
    const afterRes = await fetch(`${BASE_URL}/api/assistant/chat?conversationId=${convId}&sessionToken=latency_session_token&after=${nowTime}`);
    const afterData = await afterRes.json();
    const duration = Date.now() - pollStart;
    test("Incremental poll completes with < 3000ms latency", duration < 3000, `${duration}ms`);
    test("Cursor after current time returns empty new messages list", Array.isArray(afterData.messages) && afterData.messages.length === 0, afterData.messages);
  }

  // 9. Concurrent Booking Collision Protection (Capacity-One)
  console.log("\n9. Testing Capacity-One Concurrency Protection...");
  {
    // Find an open date and slot
    let targetDate = "2026-11-25";
    let targetSlot = "02:00 PM";
    for (let day = 22; day <= 30; day++) {
      const dStr = `2026-11-${day}`;
      const availRes = await fetch(`${BASE_URL}/api/assistant/availability?date=${dStr}`);
      const availData = await availRes.json();
      if (availData.ok && availData.availableSlots && availData.availableSlots.length > 0) {
        targetDate = dStr;
        targetSlot = availData.availableSlots[0];
        break;
      }
    }

    console.log(`Testing concurrency on open slot: ${targetDate} at ${targetSlot}`);

    const p1 = fetch(`${BASE_URL}/api/assistant/appointments/book`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        serviceType: "showroom_visit",
        appointmentDate: targetDate,
        slotTime: targetSlot,
        customerName: "Alice Concurrent",
        customerPhone: "(860) 555-0101",
        customerEmail: "alice@example.com",
      }),
    });

    const p2 = fetch(`${BASE_URL}/api/assistant/appointments/book`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        serviceType: "showroom_visit",
        appointmentDate: targetDate,
        slotTime: targetSlot,
        customerName: "Bob Concurrent",
        customerPhone: "(860) 555-0102",
        customerEmail: "bob@example.com",
      }),
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    const d1 = await r1.json();
    const d2 = await r2.json();

    const oneSucceeded = (d1.ok && !d2.ok) || (!d1.ok && d2.ok);
    test("Exactly one concurrent booking succeeds", oneSucceeded, { d1_ok: d1.ok, d2_ok: d2.ok });

    const failedResp = d1.ok ? d2 : d1;
    test("Losing concurrent session receives honest unavailability error", 
      failedResp.error && (failedResp.error.includes("booked") || failedResp.error.includes("unavailable") || failedResp.error.includes("another customer")),
      failedResp.error
    );
  }

  console.log(`\n========================================`);
  console.log(`Total: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runAllTests().catch((err) => {
  console.error("Test runner exception:", err);
  process.exit(1);
});
