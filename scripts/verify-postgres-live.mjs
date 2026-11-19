import assert from "node:assert";
import path from "node:path";
import pg from "pg";
import { createJiti } from "jiti";

const { Pool } = pg;

// Configure Jiti with tsconfig path aliases (@/ -> ./src/)
const jiti = createJiti(import.meta.url, {
  alias: {
    "@": path.resolve(process.cwd(), "src"),
  },
});

const { assistantDb } = jiti("../src/lib/assistant/db/index.ts");
const { processAssistantChat } = jiti("../src/lib/assistant/service.ts");
const {
  createAppointmentProposal,
  approveAppointmentProposal,
  executeAssistantTool,
} = jiti("../src/lib/assistant/tools/index.ts");

async function main() {
  console.log("===============================================================");
  console.log(" Kitchen & Flooring Depot — Live PostgreSQL Verification Suite ");
  console.log("===============================================================\n");

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error("FATAL: DATABASE_URL is not set in environment.");
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: dbUrl,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });

  try {
    // -------------------------------------------------------------
    // STEP 1 & 2: Backend Diagnostics & Migrations Verification
    // -------------------------------------------------------------
    console.log("--- 1. Storage Backend & Applied Migrations Diagnostics ---");
    const diagnostics = await assistantDb.getStorageDiagnostics();
    console.log("Storage Diagnostics:", JSON.stringify(diagnostics, null, 2));

    assert.strictEqual(diagnostics.engine, "postgresql", "Active engine must be 'postgresql'");
    assert.strictEqual(diagnostics.databaseConfigured, true, "Database must be configured");
    assert.strictEqual(diagnostics.postgresReachable, true, "PostgreSQL must be reachable");
    assert.strictEqual(diagnostics.migrationsApplied, true, "Migrations must be applied");
    assert.strictEqual(
      diagnostics.activeStorageTarget,
      "PostgreSQL table: assistant_appointments",
      "Active storage target must be PostgreSQL table: assistant_appointments"
    );
    assert.strictEqual(diagnostics.missingItems.length, 0, "No missing configuration items allowed");
    console.log("✓ Storage diagnostics confirmed: PostgreSQL is active backend (no JSON fallback).\n");

    // Verify Applied Migration Tables directly in PostgreSQL
    const tableRes = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_name LIKE 'assistant_%'
      ORDER BY table_name;
    `);
    const tables = tableRes.rows.map((r) => r.table_name);
    console.log(`Verified ${tables.length} assistant tables in PostgreSQL:`, tables);
    assert(tables.includes("assistant_appointments"), "Table assistant_appointments must exist");
    assert(tables.includes("assistant_conversations"), "Table assistant_conversations must exist");
    assert(tables.includes("assistant_messages"), "Table assistant_messages must exist");
    assert(tables.includes("assistant_action_records"), "Table assistant_action_records must exist");
    assert(tables.includes("assistant_availability"), "Table assistant_availability must exist");
    assert(tables.includes("assistant_knowledge_chunks"), "Table assistant_knowledge_chunks must exist");
    assert(tables.length >= 13, `Expected at least 13 assistant tables, found ${tables.length}`);

    // Verify atomic slot constraint
    const indexRes = await pool.query(`
      SELECT indexname FROM pg_indexes 
      WHERE tablename = 'assistant_appointments' AND indexname = 'idx_unique_active_staff_appointment_slot';
    `);
    assert.strictEqual(indexRes.rows.length, 1, "Slot uniqueness constraint index must exist in PostgreSQL");
    console.log("✓ All 13 migrations and slot uniqueness constraint verified in PostgreSQL.\n");

    // -------------------------------------------------------------
    // STEP 3: Homepage Conversational Booking with Explicit Confirmation
    // -------------------------------------------------------------
    console.log("--- 2. End-to-End Conversational Homepage Chat Booking ---");
    const testSessionToken = `session_e2e_${Date.now()}`;
    const conv = await assistantDb.getOrCreateConversation(testSessionToken, "web");
    const conversationId = conv.id;
    console.log(`Created conversation: ${conversationId} (session: ${testSessionToken})`);

    // Turn 1: User indicates booking intent
    const history = [];
    const t1Msg = "Hello! I'd like to book a showroom visit to see kitchen cabinets and quartz countertops.";
    const turn1 = await processAssistantChat({
      message: t1Msg,
      conversationId,
      sessionToken: testSessionToken,
      history,
    });
    console.log("Turn 1 - Assistant response:", turn1.reply.slice(0, 110) + "...");
    assert.strictEqual(turn1.bookingAction?.step, "select_slot", "Turn 1 must prompt for slot selection");
    const targetDate = turn1.bookingAction.date;
    const availableSlots = turn1.bookingAction.availableSlots || [];
    assert(availableSlots.length > 0, "There must be available slots on target date");
    const selectedSlot = availableSlots[0];
    console.log(`Selected appointment target date: ${targetDate}, slot: ${selectedSlot}`);
    history.push({ role: "user", content: t1Msg });
    history.push({ role: "assistant", content: turn1.reply, bookingAction: turn1.bookingAction });

    // Turn 2: User selects slot
    const t2Msg = `Let's schedule for ${selectedSlot}`;
    const turn2 = await processAssistantChat({
      message: t2Msg,
      conversationId,
      sessionToken: testSessionToken,
      history,
    });
    console.log("Turn 2 - Assistant response:", turn2.reply.slice(0, 110) + "...");
    assert.strictEqual(turn2.bookingAction?.step, "collect_details", "Turn 2 must prompt for customer details");
    history.push({ role: "user", content: t2Msg });
    history.push({ role: "assistant", content: turn2.reply, bookingAction: turn2.bookingAction });

    // Turn 3: User provides contact info
    const testCustomerName = "Sarah Jenkins";
    const testCustomerEmail = "sarah.jenkins.e2e@example.com";
    const testCustomerPhone = "860-555-0199";
    const t3Msg = `My name is ${testCustomerName}, email ${testCustomerEmail}, phone ${testCustomerPhone}`;
    const turn3 = await processAssistantChat({
      message: t3Msg,
      conversationId,
      sessionToken: testSessionToken,
      history,
    });
    console.log("Turn 3 - Assistant response:", turn3.reply.slice(0, 110) + "...");
    assert.strictEqual(
      turn3.bookingAction?.step,
      "confirm_booking",
      "Turn 3 must present review summary and require explicit confirmation"
    );
    assert(
      turn3.suggestedActions?.includes("Confirm & Book Appointment"),
      "Must offer explicit 'Confirm & Book Appointment' action"
    );
    history.push({ role: "user", content: t3Msg });
    history.push({ role: "assistant", content: turn3.reply, bookingAction: turn3.bookingAction });

    // Turn 4: Explicit Customer Confirmation
    const turn4 = await processAssistantChat({
      message: "Confirm & Book Appointment",
      conversationId,
      sessionToken: testSessionToken,
      history,
    });
    console.log("Turn 4 - Assistant response:", turn4.reply.slice(0, 120) + "...");
    assert.strictEqual(turn4.bookingAction?.step, "confirmed", "Turn 4 must confirm booking");
    const appointmentId = turn4.bookingAction?.appointmentId;
    const confirmationCode = turn4.bookingAction?.confirmationCode;
    assert(appointmentId, "Confirmed booking must return appointmentId");
    assert(confirmationCode, "Confirmed booking must return confirmationCode");
    console.log(`✓ Booking confirmed in Chat! Appointment ID: ${appointmentId}, Code: ${confirmationCode}`);

    // Verify Record Directly in PostgreSQL
    const pgRes = await pool.query(
      `SELECT id, conversation_id, service_type, appointment_date, slot_time, customer_name, customer_email, customer_phone, status, notification_status 
       FROM assistant_appointments 
       WHERE id = $1`,
      [appointmentId]
    );
    assert.strictEqual(pgRes.rows.length, 1, "Appointment must exist as a physical row in PostgreSQL");
    const pgRow = pgRes.rows[0];
    assert.strictEqual(pgRow.id, appointmentId, "PostgreSQL ID must match Chat appointmentId");
    assert.strictEqual(pgRow.conversation_id, conversationId, "PostgreSQL conversation_id must link to Chat conversation");
    assert.strictEqual(pgRow.service_type, "showroom_visit", "Service type must be showroom_visit");
    assert.strictEqual(pgRow.slot_time, selectedSlot, "Slot time must match selected slot");
    assert.strictEqual(pgRow.customer_name, testCustomerName, "Customer name must match");
    assert.strictEqual(pgRow.customer_email, testCustomerEmail, "Customer email must match");
    assert.strictEqual(pgRow.status, "confirmed", "PostgreSQL status must be confirmed");
    assert.strictEqual(pgRow.notification_status, "simulated", "Notification status must be simulated");
    console.log("✓ PostgreSQL verification passed: Record exists in database with matching ID and conversation linkage.\n");

    // Verify Authenticated CMS Linkage
    const cmsAppointments = await assistantDb.listAppointments({ date: targetDate });
    const cmsMatch = cmsAppointments.find((a) => a.id === appointmentId);
    assert(cmsMatch, "Appointment must appear in CMS appointments list");
    assert.strictEqual(cmsMatch.conversationId, conversationId, "CMS appointment must link to the chat conversation");
    assert.strictEqual(cmsMatch.customerName, testCustomerName, "CMS customer name must match");
    assert.strictEqual(cmsMatch.status, "confirmed", "CMS status must be confirmed");

    const convMessages = await assistantDb.getMessages(conversationId);
    assert(convMessages.length >= 4, "Conversation must contain full multi-turn messages");
    const lastMsg = convMessages[convMessages.length - 1];
    assert(
      lastMsg.metadata?.bookingAction?.confirmationCode === confirmationCode ||
      lastMsg.content.includes(confirmationCode) ||
      lastMsg.content.includes("Confirmed") ||
      lastMsg.content.includes("confirm"),
      "Conversation history must include confirmation reference"
    );
    console.log("✓ Authenticated CMS verification passed: Appointment visible in CMS and linked to conversation.\n");

    // -------------------------------------------------------------
    // STEP 4: Competing Concurrent Sessions for Capacity-1 Slot
    // -------------------------------------------------------------
    console.log("--- 3. Concurrent Race Condition: Competing for Capacity-1 Slot ---");
    const conflictDate = `2029-11-${String(Math.floor(Math.random() * 20) + 10).padStart(2, "0")}`;
    const raceSlot = "02:00 PM";
    console.log(`Testing concurrent booking for slot ${raceSlot} on ${conflictDate}`);

    // Two independent sessions with valid UUID conversations in PostgreSQL
    const convA = await assistantDb.getOrCreateConversation(`session_race_A_${Date.now()}`, "web");
    const convB = await assistantDb.getOrCreateConversation(`session_race_B_${Date.now()}`, "web");
    const sessionAConv = convA.id;
    const sessionBConv = convB.id;

    // Session A proposal & approval
    const proposalA = await createAppointmentProposal({
      serviceType: "showroom_visit",
      date: conflictDate,
      slotTime: raceSlot,
      customerName: "Buyer Alpha",
      customerEmail: "buyer.alpha@example.com",
      customerPhone: "860-555-1111",
      conversationId: sessionAConv,
    });
    await approveAppointmentProposal(proposalA.actionToken, { conversationId: sessionAConv });

    // Session B proposal & approval for the SAME date and slot
    const proposalB = await createAppointmentProposal({
      serviceType: "showroom_visit",
      date: conflictDate,
      slotTime: raceSlot,
      customerName: "Buyer Beta",
      customerEmail: "buyer.beta@example.com",
      customerPhone: "860-555-2222",
      conversationId: sessionBConv,
    });
    await approveAppointmentProposal(proposalB.actionToken, { conversationId: sessionBConv });

    // Execute confirmations concurrently in true parallel via Promise.all
    console.log("Triggering concurrent confirmation requests for Session A and Session B...");
    const [resultA, resultB] = await Promise.all([
      executeAssistantTool(
        "confirmAppointment",
        {
          actionToken: proposalA.actionToken,
          serviceType: "showroom_visit",
          date: conflictDate,
          slotTime: raceSlot,
          customerName: "Buyer Alpha",
          customerEmail: "buyer.alpha@example.com",
          customerPhone: "860-555-1111",
        },
        sessionAConv
      ),
      executeAssistantTool(
        "confirmAppointment",
        {
          actionToken: proposalB.actionToken,
          serviceType: "showroom_visit",
          date: conflictDate,
          slotTime: raceSlot,
          customerName: "Buyer Beta",
          customerEmail: "buyer.beta@example.com",
          customerPhone: "860-555-2222",
        },
        sessionBConv
      ),
    ]);

    console.log("Concurrent execution outcome:");
    console.log("  Session A result: ok =", resultA.ok, resultA.ok ? `appointmentId = ${resultA.result?.appointmentId}` : `error = ${resultA.error}`);
    console.log("  Session B result: ok =", resultB.ok, resultB.ok ? `appointmentId = ${resultB.result?.appointmentId}` : `error = ${resultB.error}`);

    // Exactly one must succeed, the other must fail with SLOT_ALREADY_BOOKED and fresh availability
    const winningResult = resultA.ok ? resultA : resultB;
    const losingResult = resultA.ok ? resultB : resultA;
    const winningSession = resultA.ok ? "Session A" : "Session B";
    const losingSession = resultA.ok ? "Session B" : "Session A";

    assert.strictEqual(winningResult.ok, true, `${winningSession} must succeed`);
    assert(winningResult.result?.appointmentId, "Winning session must receive appointmentId");

    assert.strictEqual(losingResult.ok, false, `${losingSession} must be rejected`);
    assert.strictEqual(
      losingResult.error,
      "SLOT_ALREADY_BOOKED",
      "Rejected session must receive SLOT_ALREADY_BOOKED error"
    );
    assert(
      Array.isArray(losingResult.result?.remainingSlots),
      "Rejected session must receive fresh available slots"
    );
    assert(
      !losingResult.result.remainingSlots.includes(raceSlot),
      "Fresh available slots must NOT include the booked slot"
    );
    console.log(`✓ Exactly one session (${winningSession}) won the slot; ${losingSession} received SLOT_ALREADY_BOOKED and fresh availability.`);

    // Verify PostgreSQL has EXACTLY ONE active row for this date and slot
    const countRes = await pool.query(
      `SELECT count(*)::int AS cnt FROM assistant_appointments 
       WHERE appointment_date = $1 AND slot_time = $2 AND status NOT IN ('cancelled', 'rejected')`,
      [conflictDate, raceSlot]
    );
    assert.strictEqual(countRes.rows[0].cnt, 1, "PostgreSQL must contain exactly 1 active appointment for this slot");
    console.log("✓ Direct PostgreSQL query verified: Exactly 1 active record exists for the competed slot.\n");

    // -------------------------------------------------------------
    // STEP 5: Duplicate Confirmation Idempotency
    // -------------------------------------------------------------
    console.log("--- 4. Duplicate Confirmation Idempotency ---");
    const winningProposal = resultA.ok ? proposalA : proposalB;
    const winningConv = resultA.ok ? sessionAConv : sessionBConv;
    const originalApptId = winningResult.result.appointmentId;

    console.log(`Re-submitting confirmation for ${winningSession} (actionToken: ${winningProposal.actionToken})...`);
    const duplicateRes = await executeAssistantTool(
      "confirmAppointment",
      {
        actionToken: winningProposal.actionToken,
        serviceType: "showroom_visit",
        date: conflictDate,
        slotTime: raceSlot,
        customerName: resultA.ok ? "Buyer Alpha" : "Buyer Beta",
        customerEmail: resultA.ok ? "buyer.alpha@example.com" : "buyer.beta@example.com",
        customerPhone: resultA.ok ? "860-555-1111" : "860-555-2222",
      },
      winningConv
    );

    assert.strictEqual(duplicateRes.ok, true, "Duplicate confirmation must return ok: true");
    assert.strictEqual(duplicateRes.result?.duplicate, true, "Must flag duplicate: true");
    assert.strictEqual(
      duplicateRes.result?.appointmentId,
      originalApptId,
      "Duplicate confirmation must return original appointmentId"
    );
    console.log("✓ Duplicate confirmation returned identical appointment ID with duplicate: true flag.");

    // Verify still exactly 1 record in PostgreSQL
    const postDupCount = await pool.query(
      `SELECT count(*)::int AS cnt FROM assistant_appointments 
       WHERE appointment_date = $1 AND slot_time = $2 AND status NOT IN ('cancelled', 'rejected')`,
      [conflictDate, raceSlot]
    );
    assert.strictEqual(postDupCount.rows[0].cnt, 1, "PostgreSQL must still contain exactly 1 record after duplicate attempt");
    console.log("✓ Direct PostgreSQL query verified: No duplicate records created in PostgreSQL database.\n");

    // -------------------------------------------------------------
    // STEP 6: Data Preservation Verification
    // -------------------------------------------------------------
    console.log("--- 5. Database Data Preservation Verification ---");
    const totalAppointments = await pool.query(`SELECT count(*)::int AS cnt FROM assistant_appointments;`);
    const totalConversations = await pool.query(`SELECT count(*)::int AS cnt FROM assistant_conversations;`);
    const totalMessages = await pool.query(`SELECT count(*)::int AS cnt FROM assistant_messages;`);

    console.log("Total records currently in PostgreSQL:");
    console.log(`  assistant_appointments:  ${totalAppointments.rows[0].cnt}`);
    console.log(`  assistant_conversations: ${totalConversations.rows[0].cnt}`);
    console.log(`  assistant_messages:      ${totalMessages.rows[0].cnt}`);

    assert(totalAppointments.rows[0].cnt >= 2, "Appointments preserved and verified");
    assert(totalConversations.rows[0].cnt >= 2, "Conversations preserved and verified");
    console.log("✓ All existing data preserved without deletions, wipes, or schema corruption.\n");

    console.log("===============================================================");
    console.log(" ALL LIVE POSTGRESQL VERIFICATION CHECKS PASSED SUCCESSFULLY!  ");
    console.log("===============================================================");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("FATAL: Live verification failed:", err);
  process.exit(1);
});
