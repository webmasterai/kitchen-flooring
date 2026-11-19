// scripts/sync-postgres-to-json.mjs
// Reverse Sync & Rollback Protection: Exports all PostgreSQL assistant records back into data/assistant-db.json
// Ensures zero data loss for any records created while PostgreSQL was active.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const { Pool } = pg;

function getDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envLocal = path.join(process.cwd(), ".env.local");
  const envMain = path.join(process.cwd(), ".env");

  for (const envPath of [envLocal, envMain]) {
    if (existsSync(envPath)) {
      const content = readFileSync(envPath, "utf8");
      const match = content.match(/^DATABASE_URL=(.+)$/m);
      if (match && match[1].trim()) {
        return match[1].trim();
      }
    }
  }
  return null;
}

async function run() {
  console.log("===============================================================================");
  console.log(" KITCHEN & FLOORING DEPOT: POSTGRESQL -> JSON REVERSE REPLICATION (ROLLBACK PROTECTION)");
  console.log("===============================================================================\n");

  const dbUrl = getDatabaseUrl();
  if (!dbUrl) {
    console.error("FATAL: DATABASE_URL not found.");
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: dbUrl,
    connectionTimeoutMillis: 3000,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });

  try {
    const client = await pool.connect();
    try {
      console.log("--- 1. Reading All Records from PostgreSQL Tables ---");
      
      const convsRes = await client.query("SELECT * FROM assistant_conversations ORDER BY created_at ASC");
      const msgsRes = await client.query("SELECT * FROM assistant_messages ORDER BY created_at ASC");
      const apptsRes = await client.query("SELECT * FROM assistant_appointments ORDER BY created_at ASC");
      const linksRes = await client.query("SELECT * FROM assistant_enquiry_links ORDER BY created_at ASC");
      const cbsRes = await client.query("SELECT * FROM assistant_callback_requests ORDER BY created_at ASC");
      const handoffsRes = await client.query("SELECT * FROM assistant_staff_handoffs ORDER BY created_at ASC");
      const actionsRes = await client.query("SELECT * FROM assistant_action_records ORDER BY created_at ASC");
      const usageRes = await client.query("SELECT * FROM assistant_usage_records ORDER BY created_at ASC");
      const availRes = await client.query("SELECT * FROM assistant_availability ORDER BY day_of_week ASC");
      const settingsRes = await client.query("SELECT * FROM assistant_settings WHERE id = 'current'");

      console.log(`  * Conversations:     ${convsRes.rows.length}`);
      console.log(`  * Messages:          ${msgsRes.rows.length}`);
      console.log(`  * Appointments:      ${apptsRes.rows.length}`);
      console.log(`  * Enquiry Links:     ${linksRes.rows.length}`);
      console.log(`  * Callback Requests: ${cbsRes.rows.length}`);
      console.log(`  * Staff Handoffs:    ${handoffsRes.rows.length}`);
      console.log(`  * Action Records:    ${actionsRes.rows.length}`);
      console.log(`  * Usage Records:     ${usageRes.rows.length}`);

      // Transform rows to match FileDbSchema format
      const jsonDbPath = path.join(process.cwd(), "data", "assistant-db.json");
      const currentJson = existsSync(jsonDbPath) ? JSON.parse(readFileSync(jsonDbPath, "utf8")) : {};

      const exportData = {
        conversations: convsRes.rows.map((r) => ({
          id: r.id,
          sessionToken: r.session_token,
          channel: r.channel,
          status: r.status,
          projectSummary: r.project_summary,
          metadata: r.metadata,
          createdAt: r.created_at?.toISOString?.() || r.created_at,
          updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
        })),
        messages: msgsRes.rows.map((r) => ({
          id: r.id,
          conversationId: r.conversation_id,
          sender: r.sender,
          role: r.sender === "assistant" ? "assistant" : r.sender === "staff" ? "staff" : "user",
          staffName: r.staff_name,
          content: r.content,
          metadata: r.metadata,
          createdAt: r.created_at?.toISOString?.() || r.created_at,
        })),
        appointments: apptsRes.rows.map((r) => ({
          id: r.id,
          conversationId: r.conversation_id,
          serviceType: r.service_type,
          appointmentDate: r.appointment_date instanceof Date ? r.appointment_date.toISOString().split("T")[0] : r.appointment_date,
          slotTime: r.slot_time,
          customerName: r.customer_name,
          customerEmail: r.customer_email,
          customerPhone: r.customer_phone,
          customerAddress: r.customer_address,
          status: r.status,
          calendarEventId: r.calendar_event_id,
          notificationStatus: r.notification_status,
          notes: r.notes,
          createdAt: r.created_at?.toISOString?.() || r.created_at,
          updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
        })),
        enquiryLinks: linksRes.rows.map((r) => ({
          id: r.id,
          conversationId: r.conversation_id,
          enquiryId: r.enquiry_id,
          createdAt: r.created_at?.toISOString?.() || r.created_at,
        })),
        callbacks: cbsRes.rows.map((r) => ({
          id: r.id,
          conversationId: r.conversation_id,
          customerName: r.customer_name,
          phone: r.phone,
          preferredTime: r.preferred_time,
          notes: r.notes,
          status: r.status,
          createdAt: r.created_at?.toISOString?.() || r.created_at,
        })),
        handoffs: handoffsRes.rows.map((r) => ({
          id: r.id,
          conversationId: r.conversation_id,
          staffUserId: r.staff_user_id,
          staffName: r.staff_name,
          status: r.status,
          notes: r.notes,
          createdAt: r.created_at?.toISOString?.() || r.created_at,
          updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
        })),
        actionRecords: actionsRes.rows.map((r) => ({
          idempotencyKey: r.idempotency_key,
          actionType: r.action_type,
          status: r.status,
          provider: r.provider,
          providerId: r.provider_id,
          requestHash: r.request_hash,
          responsePayload: r.response_payload,
          errorMessage: r.error_message,
          createdAt: r.created_at?.toISOString?.() || r.created_at,
          updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
        })),
        usageRecords: usageRes.rows.map((r) => ({
          id: r.id,
          requestId: r.request_id,
          conversationId: r.conversation_id,
          provider: r.provider,
          model: r.model,
          inputTokens: r.input_tokens,
          cachedInputTokens: r.cached_input_tokens,
          outputTokens: r.output_tokens,
          totalTokens: r.total_tokens,
          isUsageUnknown: r.is_usage_unknown,
          pricingInputRate: Number(r.pricing_input_rate),
          pricingCachedRate: Number(r.pricing_cached_rate),
          pricingOutputRate: Number(r.pricing_output_rate),
          estimatedCostUsd: Number(r.estimated_cost_usd),
          reservedCostUsd: Number(r.reserved_cost_usd),
          status: r.status,
          createdAt: r.created_at?.toISOString?.() || r.created_at,
        })),
        availability: availRes.rows.map((r) => ({
          id: r.id,
          dayOfWeek: r.day_of_week,
          startTime: r.start_time,
          endTime: r.end_time,
          slotDurationMins: r.slot_duration_mins,
          serviceType: r.service_type,
          capacity: r.capacity,
          isActive: r.is_active,
          createdAt: r.created_at?.toISOString?.() || r.created_at,
        })),
        assistantSettings: settingsRes.rows.length > 0 ? {
          monthlyBudgetUsd: Number(settingsRes.rows[0].monthly_budget_usd),
          alert80NotifiedAt: settingsRes.rows[0].alert_80_notified_at,
          alert100NotifiedAt: settingsRes.rows[0].alert_100_notified_at,
        } : (currentJson.assistantSettings || { monthlyBudgetUsd: 25.0 }),
        reviewedFaqs: currentJson.reviewedFaqs || [],
        moduleSyncStatuses: currentJson.moduleSyncStatuses || [],
      };

      // Write safety backup of existing JSON first
      const backupDir = path.join(process.cwd(), "data", "backups");
      const ts = new Date().toISOString().replace(/[:.]/g, "-");
      const preSyncBackup = path.join(backupDir, `pre-reverse-sync-${ts}.json`);
      writeFileSync(preSyncBackup, JSON.stringify(currentJson, null, 2), "utf8");
      console.log(`\n  [Safety Backup] Saved current JSON to ${path.basename(preSyncBackup)}`);

      // Write merged export
      writeFileSync(jsonDbPath, JSON.stringify(exportData, null, 2), "utf8");
      console.log(`  [Synced] Successfully synchronized all PostgreSQL records into ${path.basename(jsonDbPath)}`);
      console.log("\n===============================================================================");
      console.log("REVERSE SYNC STATUS: COMPLETED SUCCESSFULLY");
      console.log("===============================================================================\n");
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("FATAL: Failed to reverse sync from PostgreSQL:", err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

run();
