import { randomUUID } from "crypto";
import { AsyncLocalStorage } from "async_hooks";
import { readFile, writeFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { Pool } from "pg";
import type {
  AppointmentRecord,
  AppointmentServiceType,
  AssistantAnalytics,
  AvailabilityRecord,
  CallbackRequestRecord,
  ConversationRecord,
  ConversationStatus,
  EnquiryLinkRecord,
  MessageRecord,
  MessageSender,
  ReviewedFaqRecord,
  StaffHandoffRecord,
  StorageDiagnostics,
  AppointmentStatus,
  ActionRecord,
  ModuleSyncStatus,
  UsageRecord,
  AssistantBudgetStatus,
} from "./types";
import {
  getModelPricingRates,
  ModelPricingRates,
} from "../pricing";
import { getAssistantDbPath, getMigrationsDir } from "@/lib/data-dir";

function getDbFilePath(): string {
  return getAssistantDbPath();
}

// Default availability: Mon-Fri 9am-5pm, Sat 10am-4pm in Newington local time
const DEFAULT_AVAILABILITY: Omit<AvailabilityRecord, "id" | "createdAt">[] = [
  // Monday to Friday
  { dayOfWeek: 1, startTime: "09:00", endTime: "17:00", slotDurationMins: 60, serviceType: "all", capacity: 1, isActive: true },
  { dayOfWeek: 2, startTime: "09:00", endTime: "17:00", slotDurationMins: 60, serviceType: "all", capacity: 1, isActive: true },
  { dayOfWeek: 3, startTime: "09:00", endTime: "17:00", slotDurationMins: 60, serviceType: "all", capacity: 1, isActive: true },
  { dayOfWeek: 4, startTime: "09:00", endTime: "17:00", slotDurationMins: 60, serviceType: "all", capacity: 1, isActive: true },
  { dayOfWeek: 5, startTime: "09:00", endTime: "17:00", slotDurationMins: 60, serviceType: "all", capacity: 1, isActive: true },
  // Saturday
  { dayOfWeek: 6, startTime: "10:00", endTime: "16:00", slotDurationMins: 60, serviceType: "all", capacity: 1, isActive: true },
  // Sunday (Closed)
  { dayOfWeek: 0, startTime: "10:00", endTime: "14:00", slotDurationMins: 60, serviceType: "all", capacity: 1, isActive: false },
];

export interface FileDbSchema {
  conversations: ConversationRecord[];
  messages: MessageRecord[];
  enquiryLinks: EnquiryLinkRecord[];
  callbacks: CallbackRequestRecord[];
  handoffs: StaffHandoffRecord[];
  availability: AvailabilityRecord[];
  appointments: AppointmentRecord[];
  reviewedFaqs: ReviewedFaqRecord[];
  actionRecords?: ActionRecord[];
  moduleSyncStatuses?: ModuleSyncStatus[];
  usageRecords?: UsageRecord[];
  assistantSettings?: {
    enabled?: boolean;
    monthlyBudgetUsd?: number;
    alert80NotifiedAt?: string;
    alert100NotifiedAt?: string;
    customRates?: ModelPricingRates;
  };
}

let pgPool: Pool | null = null;
let pgInitialized = false;
let initPromise: Promise<void> | null = null;
let lastPgAttempt = 0;
const PG_RETRY_INTERVAL = 15_000;

export class StorageUnavailableError extends Error {
  readonly statusCode = 503;
  constructor(
    message = "Assistant storage service is temporarily unavailable. Please try again shortly or call our showroom directly at (860) 757-3330."
  ) {
    super(message);
    this.name = "StorageUnavailableError";
  }
}

export function isPostgresStorageEnabled(): boolean {
  return process.env.ASSISTANT_POSTGRES_ENABLED === "true";
}

export function assertStorageAvailable(): void {
  if (isPostgresStorageEnabled() && !pgInitialized) {
    throw new StorageUnavailableError(
      "PostgreSQL storage is explicitly enabled (ASSISTANT_POSTGRES_ENABLED=true) but the database is currently unreachable. Silent fallback to stale JSON is blocked to protect data consistency."
    );
  }
}

export function handlePgError(context: string, err: unknown): never | void {
  if (isPostgresStorageEnabled()) {
    console.error(`[Assistant DB] PostgreSQL error in ${context} while storage is enabled:`, err);
    throw new StorageUnavailableError(
      `PostgreSQL database operation failed in ${context}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  console.warn(`[Assistant DB] Postgres ${context} fallback:`, err);
}

function getPgPool(): Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: url,
      max: 10,
      connectionTimeoutMillis: 1500,
      ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
    });
  }
  return pgPool;
}

export async function ensurePgInitialized(): Promise<boolean> {
  if (!isPostgresStorageEnabled()) return false;
  if (pgInitialized) return true;
  await initAssistantDb();
  return pgInitialized;
}

async function writeDefaultSchema(targetPath: string): Promise<void> {
  const initialDb: FileDbSchema = {
    conversations: [],
    messages: [],
    enquiryLinks: [],
    callbacks: [],
    handoffs: [],
    availability: DEFAULT_AVAILABILITY.map((a) => ({
      ...a,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    })),
    appointments: [],
    reviewedFaqs: [],
  };
  await writeFile(targetPath, JSON.stringify(initialDb, null, 2), "utf8");
  console.log(`[Assistant DB] Initialized missing assistant database schema at ${targetPath}.`);
}

export async function initAssistantDb(): Promise<void> {
  const dbPath = getDbFilePath();
  const dataDir = path.dirname(dbPath);

  // 1. Safely initialize local persistent JSON directory and schema if missing (NEVER overwrite existing data)
  try {
    await mkdir(/*turbopackIgnore: true*/ dataDir, { recursive: true });
    if (!existsSync(/*turbopackIgnore: true*/ dbPath)) {
      await writeDefaultSchema(dbPath);
    }
  } catch (err) {
    console.warn(`[Assistant DB] Warning initializing local storage directory at ${dataDir}:`, err);
  }

  // 2. If PostgreSQL storage is NOT enabled, JSON storage initialization is complete
  if (!isPostgresStorageEnabled()) {
    return;
  }

  // 3. PostgreSQL storage initialization
  if (pgInitialized) return;
  if (initPromise) return initPromise;
  if (Date.now() - lastPgAttempt < PG_RETRY_INTERVAL) return;

  lastPgAttempt = Date.now();
  initPromise = (async () => {
    const pool = getPgPool();
    if (pool) {
      try {
        const client = await pool.connect();
        try {
          const migrationsDir = getMigrationsDir();
          const migrationFiles = [
            "001_assistant_tables.sql",
            "002_knowledge_and_settings.sql",
            "003_action_records_and_sync.sql",
            "004_usage_and_budget_tracking.sql",
          ];
          for (const file of migrationFiles) {
            const fullPath = path.join(/*turbopackIgnore: true*/ migrationsDir, file);
            if (existsSync(/*turbopackIgnore: true*/ fullPath)) {
              const sql = await readFile(/*turbopackIgnore: true*/ fullPath, "utf8");
              await client.query(sql);
            }
          }
          pgInitialized = true;
          console.log("[Assistant DB] PostgreSQL migrations executed successfully.");
          // On server boot/restart: release any orphaned in-flight reservations from prior crashed instances
          await client.query("UPDATE assistant_usage_records SET reserved_cost_usd = 0, status = 'failed' WHERE status = 'reserved'");
          return;
        } finally {
          client.release();
        }
      } catch (err) {
        pgInitialized = false;
        console.warn("[Assistant DB] PostgreSQL connection failed, falling back to persistent local storage:", err);
      } finally {
        initPromise = null;
      }
    }
  })();

  return initPromise;
}

// Concurrency mutex for atomic operations
let fileLock: Promise<void> = Promise.resolve();
const lockStorage = new AsyncLocalStorage<boolean>();

async function withFileLock<T>(fn: () => Promise<T>): Promise<T> {
  if (lockStorage.getStore()) {
    // Re-entrant: already holding lock in current async execution chain
    return await fn();
  }

  let release: () => void;
  const nextLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  const currentLock = fileLock;
  fileLock = nextLock;

  await currentLock;
  try {
    return await lockStorage.run(true, () => fn());
  } finally {
    release!();
  }
}

async function readFileDb(): Promise<FileDbSchema> {
  assertStorageAvailable();
  await initAssistantDb();
  const dbPath = getDbFilePath();
  try {
    const raw = await readFile(dbPath, "utf8");
    return JSON.parse(raw);
  } catch {
    return {
      conversations: [],
      messages: [],
      enquiryLinks: [],
      callbacks: [],
      handoffs: [],
      availability: [],
      appointments: [],
      reviewedFaqs: [],
    };
  }
}

async function writeFileDb(data: FileDbSchema): Promise<void> {
  assertStorageAvailable();
  const dbPath = getDbFilePath();
  await mkdir(path.dirname(dbPath), { recursive: true });
  await writeFile(dbPath, JSON.stringify(data, null, 2), "utf8");
}

export const assistantDb = {
  // ----------------------------------------------------
  // Conversations
  // ----------------------------------------------------
  async getOrCreateConversation(
    sessionToken: string,
    initialSummary = "New project inquiry",
  ): Promise<ConversationRecord> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `SELECT * FROM assistant_conversations WHERE session_token = $1 ORDER BY created_at DESC LIMIT 1`,
          [sessionToken],
        );
        if (res.rows.length > 0) {
          const row = res.rows[0];
          return {
            id: row.id,
            sessionToken: row.session_token,
            channel: row.channel,
            status: row.status,
            projectSummary: row.project_summary,
            metadata: row.metadata || {},
            createdAt: row.created_at.toISOString(),
            updatedAt: row.updated_at.toISOString(),
          };
        }
        const id = randomUUID();
        const now = new Date();
        const insertRes = await pool.query(
          `INSERT INTO assistant_conversations (id, session_token, channel, status, project_summary, metadata, created_at, updated_at)
           VALUES ($1, $2, 'web', 'active', $3, '{}'::jsonb, $4, $4) RETURNING *`,
          [id, sessionToken, initialSummary, now],
        );
        const r = insertRes.rows[0];
        return {
          id: r.id,
          sessionToken: r.session_token,
          channel: r.channel,
          status: r.status,
          projectSummary: r.project_summary,
          metadata: r.metadata || {},
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        };
      } catch (err) {
        console.warn("[Assistant DB] Postgres getOrCreateConversation error, using fallback:", err);
      }
    }

    return withFileLock(async () => {
      const db = await readFileDb();
      let conv = db.conversations.find((c) => c.sessionToken === sessionToken);
      if (!conv) {
        const now = new Date().toISOString();
        conv = {
          id: randomUUID(),
          sessionToken,
          channel: "web",
          status: "active",
          projectSummary: initialSummary,
          metadata: {},
          createdAt: now,
          updatedAt: now,
        };
        db.conversations.unshift(conv);
        await writeFileDb(db);
      }
      return conv;
    });
  },

  async getConversation(id: string): Promise<ConversationRecord | null> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(`SELECT * FROM assistant_conversations WHERE id = $1`, [id]);
        if (res.rows.length > 0) {
          const r = res.rows[0];
          return {
            id: r.id,
            sessionToken: r.session_token,
            channel: r.channel,
            status: r.status,
            projectSummary: r.project_summary,
            metadata: r.metadata || {},
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
          };
        }
        return null;
      } catch (err) {
        console.warn("[Assistant DB] Postgres getConversation fallback:", err);
      }
    }

    const db = await readFileDb();
    return db.conversations.find((c) => c.id === id) || null;
  },

  async updateConversationSummary(
    id: string,
    summary: string,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_conversations 
           SET project_summary = $1, 
               metadata = COALESCE($2, metadata), 
               updated_at = NOW() 
           WHERE id = $3`,
          [summary, metadata ? JSON.stringify(metadata) : null, id],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres updateConversationSummary fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      const idx = db.conversations.findIndex((c) => c.id === id);
      if (idx !== -1) {
        db.conversations[idx].projectSummary = summary;
        if (metadata) {
          db.conversations[idx].metadata = { ...db.conversations[idx].metadata, ...metadata };
        }
        db.conversations[idx].updatedAt = new Date().toISOString();
        await writeFileDb(db);
      }
    });
  },

  async setConversationStatus(id: string, status: ConversationStatus): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_conversations SET status = $1, updated_at = NOW() WHERE id = $2`,
          [status, id],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres setConversationStatus fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      const conv = db.conversations.find((c) => c.id === id);
      if (conv) {
        conv.status = status;
        conv.updatedAt = new Date().toISOString();
        await writeFileDb(db);
      }
    });
  },

  async listConversations(params?: { status?: string; limit?: number }): Promise<ConversationRecord[]> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const query = params?.status
          ? `SELECT * FROM assistant_conversations WHERE status = $1 ORDER BY created_at DESC LIMIT $2`
          : `SELECT * FROM assistant_conversations ORDER BY created_at DESC LIMIT $1`;
        const args = params?.status ? [params.status, params.limit || 50] : [params?.limit || 50];
        const res = await pool.query(query, args);
        return res.rows.map((r) => ({
          id: r.id,
          sessionToken: r.session_token,
          channel: r.channel,
          status: r.status,
          projectSummary: r.project_summary,
          metadata: r.metadata || {},
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        }));
      } catch (err) {
        console.warn("[Assistant DB] Postgres listConversations fallback:", err);
      }
    }

    const db = await readFileDb();
    let list = db.conversations;
    if (params?.status) {
      list = list.filter((c) => c.status === params.status);
    }
    return list.slice(0, params?.limit || 50);
  },

  // ----------------------------------------------------
  // Messages (Transcripts)
  // ----------------------------------------------------
  async addMessage(
    conversationId: string,
    sender: MessageSender,
    content: string,
    metadata: Record<string, unknown> = {},
    staffName?: string,
  ): Promise<MessageRecord> {
    await ensurePgInitialized();
    const msgId = randomUUID();
    const now = new Date().toISOString();
    const newMsg: MessageRecord = {
      id: msgId,
      conversationId,
      sender,
      staffName,
      content,
      metadata,
      createdAt: now,
    };

    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `INSERT INTO assistant_messages (id, conversation_id, sender, staff_name, content, metadata, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [msgId, conversationId, sender, staffName || null, content, JSON.stringify(metadata), now],
        );
        return newMsg;
      } catch (err) {
        console.warn("[Assistant DB] Postgres addMessage fallback:", err);
      }
    }

    return withFileLock(async () => {
      const db = await readFileDb();
      db.messages.push(newMsg);
      await writeFileDb(db);
      return newMsg;
    });
  },

  async getMessages(conversationId: string, after?: string | number): Promise<MessageRecord[]> {
    await ensurePgInitialized();
    const afterDate = after
      ? (!isNaN(Number(after)) ? new Date(Number(after)) : new Date(after))
      : null;
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const query = afterDate && !isNaN(afterDate.getTime())
          ? `SELECT * FROM assistant_messages WHERE conversation_id = $1 AND created_at > $2 ORDER BY created_at ASC`
          : `SELECT * FROM assistant_messages WHERE conversation_id = $1 ORDER BY created_at ASC`;
        const params = afterDate && !isNaN(afterDate.getTime())
          ? [conversationId, afterDate.toISOString()]
          : [conversationId];
        const res = await pool.query(query, params);
        return res.rows.map((r) => ({
          id: r.id,
          conversationId: r.conversation_id,
          sender: r.sender,
          staffName: r.staff_name || undefined,
          content: r.content,
          metadata: r.metadata || {},
          createdAt: r.created_at.toISOString(),
        }));
      } catch (err) {
        console.warn("[Assistant DB] Postgres getMessages fallback:", err);
      }
    }

    const db = await readFileDb();
    const afterTime = afterDate && !isNaN(afterDate.getTime()) ? afterDate.getTime() : null;
    return db.messages.filter((m) => {
      if (m.conversationId !== conversationId) return false;
      if (afterTime !== null) {
        return new Date(m.createdAt).getTime() > afterTime;
      }
      return true;
    });
  },

  // ----------------------------------------------------
  // Enquiry Links
  // ----------------------------------------------------
  async linkEnquiry(conversationId: string, enquiryId: string): Promise<void> {
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `INSERT INTO assistant_enquiry_links (id, conversation_id, enquiry_id, created_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (conversation_id, enquiry_id) DO NOTHING`,
          [randomUUID(), conversationId, enquiryId],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres linkEnquiry fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      const exists = db.enquiryLinks.some(
        (l) => l.conversationId === conversationId && l.enquiryId === enquiryId,
      );
      if (!exists) {
        db.enquiryLinks.push({
          id: randomUUID(),
          conversationId,
          enquiryId,
          createdAt: new Date().toISOString(),
        });
        await writeFileDb(db);
      }
    });
  },

  async getLinkedEnquiry(conversationId: string): Promise<string | null> {
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `SELECT enquiry_id FROM assistant_enquiry_links WHERE conversation_id = $1 LIMIT 1`,
          [conversationId],
        );
        return res.rows.length > 0 ? res.rows[0].enquiry_id : null;
      } catch (err) {
        console.warn("[Assistant DB] Postgres getLinkedEnquiry fallback:", err);
      }
    }

    const db = await readFileDb();
    const link = db.enquiryLinks.find((l) => l.conversationId === conversationId);
    return link ? link.enquiryId : null;
  },

  async getLinkedConversationForEnquiry(enquiryId: string): Promise<string | null> {
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `SELECT conversation_id FROM assistant_enquiry_links WHERE enquiry_id = $1 LIMIT 1`,
          [enquiryId],
        );
        return res.rows.length > 0 ? res.rows[0].conversation_id : null;
      } catch (err) {
        console.warn("[Assistant DB] Postgres getLinkedConversationForEnquiry fallback:", err);
      }
    }

    const db = await readFileDb();
    const link = db.enquiryLinks.find((l) => l.enquiryId === enquiryId);
    return link ? link.conversationId : null;
  },

  // ----------------------------------------------------
  // Callback Requests ("Talk to our team")
  // ----------------------------------------------------
  async createCallbackRequest(
    data: Omit<CallbackRequestRecord, "id" | "createdAt" | "updatedAt">,
  ): Promise<CallbackRequestRecord> {
    await ensurePgInitialized();
    const id = randomUUID();
    const now = new Date().toISOString();
    const record: CallbackRequestRecord = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
    };

    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `INSERT INTO assistant_callback_requests (id, conversation_id, customer_name, phone, email, preferred_time, notes, project_summary, status, assigned_to, staff_notes, notification_status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)`,
          [
            id,
            data.conversationId,
            data.customerName,
            data.phone,
            data.email || null,
            data.preferredTime || null,
            data.notes || null,
            data.projectSummary || null,
            data.status || "pending",
            data.assignedTo || null,
            data.staffNotes || null,
            data.notificationStatus || "pending",
            now,
          ],
        );
        return record;
      } catch (err) {
        console.warn("[Assistant DB] Postgres createCallbackRequest fallback:", err);
      }
    }

    return withFileLock(async () => {
      const db = await readFileDb();
      db.callbacks.unshift(record);
      await writeFileDb(db);
      return record;
    });
  },

  async listCallbackRequests(status?: string): Promise<CallbackRequestRecord[]> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const query = status
          ? `SELECT * FROM assistant_callback_requests WHERE status = $1 ORDER BY created_at DESC`
          : `SELECT * FROM assistant_callback_requests ORDER BY created_at DESC`;
        const res = await pool.query(query, status ? [status] : []);
        return res.rows.map((r) => ({
          id: r.id,
          conversationId: r.conversation_id,
          customerName: r.customer_name,
          phone: r.phone,
          email: r.email || undefined,
          preferredTime: r.preferred_time || undefined,
          notes: r.notes || undefined,
          projectSummary: r.project_summary || undefined,
          status: r.status,
          assignedTo: r.assigned_to || undefined,
          staffNotes: r.staff_notes || undefined,
          notificationStatus: r.notification_status,
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        }));
      } catch (err) {
        console.warn("[Assistant DB] Postgres listCallbackRequests fallback:", err);
      }
    }

    const db = await readFileDb();
    if (status && status !== "All") {
      return db.callbacks.filter((c) => c.status === status);
    }
    return db.callbacks;
  },

  async updateCallbackRequest(
    id: string,
    update: Partial<CallbackRequestRecord>,
  ): Promise<CallbackRequestRecord | null> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `UPDATE assistant_callback_requests
           SET status = COALESCE($1, status),
               assigned_to = COALESCE($2, assigned_to),
               staff_notes = COALESCE($3, staff_notes),
               updated_at = NOW()
           WHERE id = $4
           RETURNING *`,
          [update.status || null, update.assignedTo || null, update.staffNotes || null, id],
        );
        if (res.rows.length > 0) {
          const r = res.rows[0];
          return {
            id: r.id,
            conversationId: r.conversation_id,
            customerName: r.customer_name,
            phone: r.phone,
            email: r.email || undefined,
            preferredTime: r.preferred_time || undefined,
            notes: r.notes || undefined,
            projectSummary: r.project_summary || undefined,
            status: r.status,
            assignedTo: r.assigned_to || undefined,
            staffNotes: r.staff_notes || undefined,
            notificationStatus: r.notification_status,
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
          };
        }
        return null;
      } catch (err) {
        console.warn("[Assistant DB] Postgres updateCallbackRequest fallback:", err);
      }
    }

    return withFileLock(async () => {
      const db = await readFileDb();
      const idx = db.callbacks.findIndex((c) => c.id === id);
      if (idx !== -1) {
        db.callbacks[idx] = {
          ...db.callbacks[idx],
          ...update,
          updatedAt: new Date().toISOString(),
        };
        await writeFileDb(db);
        return db.callbacks[idx];
      }
      return null;
    });
  },

  // ----------------------------------------------------
  // Staff Handoffs (Live Chat Human Takeover)
  // ----------------------------------------------------
  async startStaffHandoff(
    conversationId: string,
    staffUserId: string,
    staffName: string,
    notes?: string,
  ): Promise<StaffHandoffRecord> {
    await ensurePgInitialized();
    const id = randomUUID();
    const now = new Date().toISOString();
    const record: StaffHandoffRecord = {
      id,
      conversationId,
      staffUserId,
      staffName,
      status: "active",
      notes,
      createdAt: now,
      updatedAt: now,
    };

    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `INSERT INTO assistant_staff_handoffs (id, conversation_id, staff_user_id, staff_name, status, notes, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'active', $5, $6, $6)`,
          [id, conversationId, staffUserId, staffName, notes || null, now],
        );
        await pool.query(
          `UPDATE assistant_conversations SET status = 'staff_takeover', updated_at = NOW() WHERE id = $1`,
          [conversationId],
        );
        return record;
      } catch (err) {
        console.warn("[Assistant DB] Postgres startStaffHandoff fallback:", err);
      }
    }

    return withFileLock(async () => {
      const db = await readFileDb();
      db.handoffs.push(record);
      const conv = db.conversations.find((c) => c.id === conversationId);
      if (conv) {
        conv.status = "staff_takeover";
        conv.updatedAt = now;
      }
      await writeFileDb(db);
      return record;
    });
  },

  async endStaffHandoff(conversationId: string): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_staff_handoffs SET status = 'ended', updated_at = NOW() WHERE conversation_id = $1 AND status = 'active'`,
          [conversationId],
        );
        await pool.query(
          `UPDATE assistant_conversations SET status = 'active', updated_at = NOW() WHERE id = $1`,
          [conversationId],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres endStaffHandoff fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      db.handoffs.forEach((h) => {
        if (h.conversationId === conversationId && h.status === "active") {
          h.status = "ended";
          h.updatedAt = new Date().toISOString();
        }
      });
      const conv = db.conversations.find((c) => c.id === conversationId);
      if (conv) {
        conv.status = "active";
        conv.updatedAt = new Date().toISOString();
      }
      await writeFileDb(db);
    });
  },

  async getActiveHandoff(conversationId: string): Promise<StaffHandoffRecord | null> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `SELECT * FROM assistant_staff_handoffs WHERE conversation_id = $1 AND status = 'active' ORDER BY created_at DESC LIMIT 1`,
          [conversationId],
        );
        if (res.rows.length > 0) {
          const r = res.rows[0];
          return {
            id: r.id,
            conversationId: r.conversation_id,
            staffUserId: r.staff_user_id,
            staffName: r.staff_name,
            status: r.status,
            notes: r.notes || undefined,
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
          };
        }
        return null;
      } catch (err) {
        console.warn("[Assistant DB] Postgres getActiveHandoff fallback:", err);
      }
    }

    const db = await readFileDb();
    return db.handoffs.find((h) => h.conversationId === conversationId && h.status === "active") || null;
  },

  // ----------------------------------------------------
  // Staff Availability Schedule
  // ----------------------------------------------------
  async getAvailabilitySchedule(): Promise<AvailabilityRecord[]> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(`SELECT * FROM assistant_availability ORDER BY day_of_week ASC`);
        if (res.rows.length > 0) {
          return res.rows.map((r) => ({
            id: r.id,
            dayOfWeek: r.day_of_week,
            startTime: r.start_time,
            endTime: r.end_time,
            slotDurationMins: r.slot_duration_mins,
            serviceType: r.service_type,
            capacity: r.capacity,
            isActive: r.is_active,
            createdAt: r.created_at.toISOString(),
          }));
        }
      } catch (err) {
        console.warn("[Assistant DB] Postgres getAvailabilitySchedule fallback:", err);
      }
    }

    const db = await readFileDb();
    return db.availability;
  },

  async updateAvailabilitySlot(id: string, update: Partial<AvailabilityRecord>): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_availability
           SET start_time = COALESCE($1, start_time),
               end_time = COALESCE($2, end_time),
               is_active = COALESCE($3, is_active),
               capacity = COALESCE($4, capacity)
           WHERE id = $5`,
          [update.startTime || null, update.endTime || null, update.isActive ?? null, update.capacity ?? null, id],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres updateAvailabilitySlot fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      const idx = db.availability.findIndex((a) => a.id === id);
      if (idx !== -1) {
        db.availability[idx] = { ...db.availability[idx], ...update };
        await writeFileDb(db);
      }
    });
  },

  // Generate available slots for a given date in Newington local time
  async listAvailableSlots(dateStr: string, serviceType?: AppointmentServiceType): Promise<string[]> {
    // Parse dateStr (YYYY-MM-DD)
    const targetDate = new Date(`${dateStr}T12:00:00Z`);
    const dayOfWeek = targetDate.getUTCDay();

    const schedule = await this.getAvailabilitySchedule();
    const daySetting = schedule.find(
      (s) => s.dayOfWeek === dayOfWeek && (!serviceType || s.serviceType === "all" || s.serviceType === serviceType)
    );

    if (!daySetting || !daySetting.isActive) {
      return [];
    }

    // Generate slots: e.g. 09:00 to 17:00 at 1-hour intervals
    const slots: string[] = [];
    const [startH] = daySetting.startTime.split(":").map(Number);
    const [endH] = daySetting.endTime.split(":").map(Number);

    for (let h = startH; h < endH; h++) {
      const period = h >= 12 ? "PM" : "AM";
      const displayH = h % 12 === 0 ? 12 : h % 12;
      const formatted = `${String(displayH).padStart(2, "0")}:00 ${period}`;
      slots.push(formatted);
    }

    // Exclude active (non-cancelled and non-rejected) booked appointments for this date across all service types (shared staff availability)
    const existing = await this.listAppointments({ date: dateStr });
    const bookedTimes = new Set(
      existing
        .filter((a) => a.status !== "cancelled" && a.status !== "rejected")
        .map((a) => a.slotTime),
    );

    return slots.filter((slot) => !bookedTimes.has(slot));
  },

  // ----------------------------------------------------
  // Appointments (Atomic Concurrency Reservation)
  // ----------------------------------------------------
  async createAppointmentAtomic(
    data: Omit<AppointmentRecord, "id" | "createdAt" | "updatedAt">,
  ): Promise<AppointmentRecord> {
    await ensurePgInitialized();
    if (data.idempotencyKey) {
      let existing = await this.getActionRecord(data.idempotencyKey);
      if (existing && existing.status === "succeeded" && existing.responsePayload) {
        return existing.responsePayload as AppointmentRecord;
      }
      if (existing && existing.status === "pending") {
        // Wait for concurrent in-flight action with same idempotency key to finish
        for (let wait = 0; wait < 15; wait++) {
          await new Promise((r) => setTimeout(r, 200));
          existing = await this.getActionRecord(data.idempotencyKey);
          if (existing && existing.status === "succeeded" && existing.responsePayload) {
            return existing.responsePayload as AppointmentRecord;
          }
          if (!existing || existing.status === "failed") break;
        }
      }
      await this.recordActionStart(data.idempotencyKey, "appointment_create", "postgres");
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const targetStatus: AppointmentStatus =
      data.status || (data.serviceType === "in_home_measurement" ? "pending_confirmation" : "confirmed");
    const record: AppointmentRecord = {
      ...data,
      id,
      status: targetStatus,
      createdAt: now,
      updatedAt: now,
    };

    const pool = getPgPool();
    if (pool && pgInitialized) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE");

        // Atomic double-booking verification across shared staff schedule
        const conflict = await client.query(
          `SELECT id FROM assistant_appointments 
           WHERE appointment_date = $1 AND slot_time = $2 AND status NOT IN ('cancelled', 'rejected')
           FOR UPDATE`,
          [data.appointmentDate, data.slotTime],
        );

        if (conflict.rows.length > 0) {
          if (data.idempotencyKey) {
            for (let wait = 0; wait < 15; wait++) {
              const existing = await this.getActionRecord(data.idempotencyKey);
              if (existing && existing.status === "succeeded" && existing.responsePayload) {
                await client.query("ROLLBACK");
                return existing.responsePayload as AppointmentRecord;
              }
              await new Promise((r) => setTimeout(r, 150));
            }
          }
          await client.query("ROLLBACK");
          throw new Error("SLOT_ALREADY_BOOKED");
        }

        await client.query(
          `INSERT INTO assistant_appointments (id, conversation_id, service_type, appointment_date, slot_time, customer_name, customer_email, customer_phone, customer_address, status, calendar_event_id, notification_status, notes, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14)`,
          [
            id,
            data.conversationId || null,
            data.serviceType,
            data.appointmentDate,
            data.slotTime,
            data.customerName,
            data.customerEmail,
            data.customerPhone,
            data.customerAddress || null,
            targetStatus,
            data.calendarEventId || null,
            data.notificationStatus || "simulated",
            data.notes || null,
            now,
          ],
        );

        await client.query("COMMIT");

        if (data.idempotencyKey) {
          await this.updateActionRecord(data.idempotencyKey, {
            status: "succeeded",
            providerId: record.id,
            responsePayload: record,
          });
        }

        return record;
      } catch (err: unknown) {
        await client.query("ROLLBACK").catch(() => {});
        if (data.idempotencyKey) {
          for (let wait = 0; wait < 10; wait++) {
            const rec = await this.getActionRecord(data.idempotencyKey).catch(() => null);
            if (rec && rec.status === "succeeded" && rec.responsePayload) {
              return rec.responsePayload as AppointmentRecord;
            }
            if (rec && rec.status === "pending") {
              await new Promise((r) => setTimeout(r, 150));
              continue;
            }
            break;
          }
          await this.updateActionRecord(data.idempotencyKey, {
            status: "failed",
            errorMessage: String((err as Error).message || err),
          }).catch(() => {});
        }
        if ((err as { message?: string }).message === "SLOT_ALREADY_BOOKED") {
          throw err;
        }
        // Unique index violation in PostgreSQL (code 23505)
        if ((err as { code?: string }).code === "23505") {
          throw new Error("SLOT_ALREADY_BOOKED");
        }
        console.warn("[Assistant DB] Postgres createAppointmentAtomic error:", err);
        throw err;
      } finally {
        client.release();
      }
    }

    // Production guardrail: never silently fall back to local JSON for confirmed production bookings
    if (process.env.NODE_ENV === "production" || process.env.REQUIRE_POSTGRES === "true") {
      throw new Error(
        "DATABASE_UNAVAILABLE: PostgreSQL is required for confirmed bookings in production. Local JSON fallback is disabled. Please configure DATABASE_URL and apply migrations.",
      );
    }

    // Atomic file lock reservation
    return withFileLock(async () => {
      const db = await readFileDb();
      if (data.idempotencyKey) {
        const existing = db.actionRecords?.find((a) => a.idempotencyKey === data.idempotencyKey);
        if (existing && existing.status === "succeeded" && existing.responsePayload) {
          return existing.responsePayload as AppointmentRecord;
        }
      }

      const conflict = db.appointments.some(
        (a) =>
          a.appointmentDate === data.appointmentDate &&
          a.slotTime === data.slotTime &&
          a.status !== "cancelled",
      );

      if (conflict) {
        if (data.idempotencyKey) {
          await this.updateActionRecord(data.idempotencyKey, {
            status: "failed",
            errorMessage: "SLOT_ALREADY_BOOKED",
          });
        }
        throw new Error("SLOT_ALREADY_BOOKED");
      }

      db.appointments.unshift(record);
      await writeFileDb(db);

      if (data.idempotencyKey) {
        await this.updateActionRecord(data.idempotencyKey, {
          status: "succeeded",
          providerId: record.id,
          responsePayload: record,
        });
      }

      return record;
    });
  },

  async rescheduleAppointment(id: string, newDate: string, newSlot: string): Promise<AppointmentRecord> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE");
        const aptRes = await client.query(`SELECT * FROM assistant_appointments WHERE id = $1 FOR UPDATE`, [id]);
        if (aptRes.rows.length === 0) {
          throw new Error("APPOINTMENT_NOT_FOUND");
        }

        // Conflict check across shared staff schedule
        const conflict = await client.query(
          `SELECT id FROM assistant_appointments 
           WHERE appointment_date = $1 AND slot_time = $2 AND id != $3 AND status NOT IN ('cancelled', 'rejected')`,
          [newDate, newSlot, id],
        );
        if (conflict.rows.length > 0) {
          throw new Error("SLOT_ALREADY_BOOKED");
        }

        const now = new Date();
        const updatedRes = await client.query(
          `UPDATE assistant_appointments 
           SET appointment_date = $1, slot_time = $2, status = 'rescheduled', updated_at = $3
           WHERE id = $4 RETURNING *`,
          [newDate, newSlot, now, id],
        );
        await client.query("COMMIT");
        const r = updatedRes.rows[0];
        return {
          id: r.id,
          conversationId: r.conversation_id || undefined,
          serviceType: r.service_type,
          appointmentDate: r.appointment_date,
          slotTime: r.slot_time,
          customerName: r.customer_name,
          customerEmail: r.customer_email,
          customerPhone: r.customer_phone,
          customerAddress: r.customer_address || undefined,
          status: r.status,
          calendarEventId: r.calendar_event_id || undefined,
          notificationStatus: r.notification_status,
          notes: r.notes || undefined,
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        };
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    return withFileLock(async () => {
      const db = await readFileDb();
      const apt = db.appointments.find((a) => a.id === id);
      if (!apt) throw new Error("APPOINTMENT_NOT_FOUND");

      const conflict = db.appointments.some(
        (a) =>
          a.id !== id &&
          a.appointmentDate === newDate &&
          a.slotTime === newSlot &&
          a.status !== "cancelled" &&
          a.status !== "rejected",
      );
      if (conflict) throw new Error("SLOT_ALREADY_BOOKED");

      apt.appointmentDate = newDate;
      apt.slotTime = newSlot;
      apt.status = "rescheduled";
      apt.updatedAt = new Date().toISOString();
      await writeFileDb(db);
      return apt;
    });
  },

  async confirmAppointment(id: string, staffName?: string): Promise<AppointmentRecord> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const staffNote = staffName ? ` [Confirmed by ${staffName}]` : " [Confirmed by staff]";
        const res = await pool.query(
          `UPDATE assistant_appointments
           SET status = 'confirmed',
               notes = CONCAT(COALESCE(notes, ''), $1::text),
               updated_at = NOW()
           WHERE id = $2
           RETURNING *`,
          [staffNote, id],
        );
        if (res.rows.length > 0) {
          const r = res.rows[0];
          return {
            id: r.id,
            conversationId: r.conversation_id || undefined,
            serviceType: r.service_type,
            appointmentDate: r.appointment_date,
            slotTime: r.slot_time,
            customerName: r.customer_name,
            customerEmail: r.customer_email,
            customerPhone: r.customer_phone,
            customerAddress: r.customer_address || undefined,
            status: r.status,
            calendarEventId: r.calendar_event_id || undefined,
            notificationStatus: r.notification_status,
            notes: r.notes || undefined,
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
          };
        }
      } catch (err) {
        console.warn("[Assistant DB] Postgres confirmAppointment fallback:", err);
      }
    }

    return withFileLock(async () => {
      const db = await readFileDb();
      const apt = db.appointments.find((a) => a.id === id);
      if (!apt) throw new Error("APPOINTMENT_NOT_FOUND");
      apt.status = "confirmed";
      apt.notes = `${apt.notes || ""} [Confirmed by ${staffName || "staff"}]`.trim();
      apt.updatedAt = new Date().toISOString();
      await writeFileDb(db);
      return apt;
    });
  },

  async updateAppointmentSyncStatus(
    id: string,
    calendarEventId?: string,
    notificationStatus?: string,
  ): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_appointments
           SET calendar_event_id = COALESCE($1, calendar_event_id),
               notification_status = COALESCE($2, notification_status),
               updated_at = NOW()
           WHERE id = $3`,
          [calendarEventId || null, notificationStatus || null, id],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres updateAppointmentSyncStatus fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      const apt = db.appointments.find((a) => a.id === id);
      if (apt) {
        if (calendarEventId) apt.calendarEventId = calendarEventId;
        if (notificationStatus) apt.notificationStatus = notificationStatus;
        apt.updatedAt = new Date().toISOString();
        await writeFileDb(db);
      }
    });
  },

  async rejectAppointment(id: string, reason?: string): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_appointments 
           SET status = 'rejected', 
               notes = CONCAT(COALESCE(notes, ''), ' [Rejected: ', $1::text, ']'), 
               updated_at = NOW() 
           WHERE id = $2`,
          [reason || "Rejected by staff", id],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres rejectAppointment fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      const apt = db.appointments.find((a) => a.id === id);
      if (apt) {
        apt.status = "rejected";
        if (reason) {
          apt.notes = `${apt.notes || ""} [Rejected: ${reason}]`.trim();
        }
        apt.updatedAt = new Date().toISOString();
        await writeFileDb(db);
      }
    });
  },

  async cancelAppointment(id: string, reason?: string): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_appointments 
           SET status = 'cancelled', 
               notes = CONCAT(COALESCE(notes, ''), ' [Cancelled: ', $1::text, ']'), 
               updated_at = NOW() 
           WHERE id = $2`,
          [reason || "Customer cancelled", id],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres cancelAppointment fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      const apt = db.appointments.find((a) => a.id === id);
      if (apt) {
        apt.status = "cancelled";
        if (reason) {
          apt.notes = `${apt.notes || ""} [Cancelled: ${reason}]`.trim();
        }
        apt.updatedAt = new Date().toISOString();
        await writeFileDb(db);
      }
    });
  },

  async getAppointment(id: string): Promise<AppointmentRecord | null> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(`SELECT * FROM assistant_appointments WHERE id = $1`, [id]);
        if (res.rows.length > 0) {
          const r = res.rows[0];
          return {
            id: r.id,
            conversationId: r.conversation_id || undefined,
            serviceType: r.service_type,
            appointmentDate: r.appointment_date,
            slotTime: r.slot_time,
            customerName: r.customer_name,
            customerEmail: r.customer_email,
            customerPhone: r.customer_phone,
            customerAddress: r.customer_address || undefined,
            status: r.status,
            calendarEventId: r.calendar_event_id || undefined,
            notificationStatus: r.notification_status,
            notes: r.notes || undefined,
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
          };
        }
        return null;
      } catch (err) {
        console.warn("[Assistant DB] Postgres getAppointment fallback:", err);
      }
    }

    const db = await readFileDb();
    return db.appointments.find((a) => a.id === id) || null;
  },

  async listAppointments(filter?: {
    date?: string;
    serviceType?: string;
    status?: string;
  }): Promise<AppointmentRecord[]> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const clauses: string[] = [];
        const params: unknown[] = [];
        let pIdx = 1;

        if (filter?.date) {
          clauses.push(`appointment_date = $${pIdx++}`);
          params.push(filter.date);
        }
        if (filter?.serviceType) {
          clauses.push(`service_type = $${pIdx++}`);
          params.push(filter.serviceType);
        }
        if (filter?.status) {
          clauses.push(`status = $${pIdx++}`);
          params.push(filter.status);
        }

        const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
        const query = `SELECT * FROM assistant_appointments ${where} ORDER BY appointment_date ASC, slot_time ASC`;
        const res = await pool.query(query, params);
        return res.rows.map((r) => ({
          id: r.id,
          conversationId: r.conversation_id || undefined,
          serviceType: r.service_type,
          appointmentDate: r.appointment_date,
          slotTime: r.slot_time,
          customerName: r.customer_name,
          customerEmail: r.customer_email,
          customerPhone: r.customer_phone,
          customerAddress: r.customer_address || undefined,
          status: r.status,
          calendarEventId: r.calendar_event_id || undefined,
          notificationStatus: r.notification_status,
          notes: r.notes || undefined,
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        }));
      } catch (err) {
        console.warn("[Assistant DB] Postgres listAppointments fallback:", err);
      }
    }

    const db = await readFileDb();
    let res = db.appointments;
    if (filter?.date) res = res.filter((a) => a.appointmentDate === filter.date);
    if (filter?.serviceType) res = res.filter((a) => a.serviceType === filter.serviceType);
    if (filter?.status) res = res.filter((a) => a.status === filter.status);
    return res;
  },

  // ----------------------------------------------------
  // Staff Reviewed FAQs
  // ----------------------------------------------------
  async createReviewedFaq(
    data: Omit<ReviewedFaqRecord, "id" | "createdAt">,
  ): Promise<ReviewedFaqRecord> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const record: ReviewedFaqRecord = {
      ...data,
      id,
      createdAt: now,
    };

    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `INSERT INTO assistant_reviewed_faqs (id, conversation_id, question, answer, category, status, reviewed_by, reviewed_at, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            id,
            data.conversationId || null,
            data.question,
            data.answer,
            data.category,
            data.status,
            data.reviewedBy || null,
            data.reviewedAt || null,
            now,
          ],
        );
        return record;
      } catch (err) {
        console.warn("[Assistant DB] Postgres createReviewedFaq fallback:", err);
      }
    }

    return withFileLock(async () => {
      const db = await readFileDb();
      db.reviewedFaqs.unshift(record);
      await writeFileDb(db);
      return record;
    });
  },

  async listReviewedFaqs(status?: string): Promise<ReviewedFaqRecord[]> {
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const query = status
          ? `SELECT * FROM assistant_reviewed_faqs WHERE status = $1 ORDER BY created_at DESC`
          : `SELECT * FROM assistant_reviewed_faqs ORDER BY created_at DESC`;
        const res = await pool.query(query, status ? [status] : []);
        return res.rows.map((r) => ({
          id: r.id,
          conversationId: r.conversation_id || undefined,
          question: r.question,
          answer: r.answer,
          category: r.category,
          status: r.status,
          reviewedBy: r.reviewed_by || undefined,
          reviewedAt: r.reviewed_at ? r.reviewed_at.toISOString() : undefined,
          createdAt: r.created_at.toISOString(),
        }));
      } catch (err) {
        console.warn("[Assistant DB] Postgres listReviewedFaqs fallback:", err);
      }
    }

    const db = await readFileDb();
    if (status && status !== "All") {
      return db.reviewedFaqs.filter((f) => f.status === status);
    }
    return db.reviewedFaqs;
  },

  async updateReviewedFaq(id: string, update: Partial<ReviewedFaqRecord>): Promise<void> {
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_reviewed_faqs
           SET question = COALESCE($1, question),
               answer = COALESCE($2, answer),
               category = COALESCE($3, category),
               status = COALESCE($4, status),
               reviewed_by = COALESCE($5, reviewed_by),
               reviewed_at = COALESCE($6, reviewed_at)
           WHERE id = $7`,
          [
            update.question || null,
            update.answer || null,
            update.category || null,
            update.status || null,
            update.reviewedBy || null,
            update.reviewedAt || null,
            id,
          ],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres updateReviewedFaq fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      const idx = db.reviewedFaqs.findIndex((f) => f.id === id);
      if (idx !== -1) {
        db.reviewedFaqs[idx] = { ...db.reviewedFaqs[idx], ...update };
        await writeFileDb(db);
      }
    });
  },

  // ----------------------------------------------------
  // CMS Analytics & Conversion Reporting
  // ----------------------------------------------------
  async getAnalytics(options?: { period?: string; includeTestData?: boolean }): Promise<AssistantAnalytics> {
    await ensurePgInitialized();
    const pool = getPgPool();
    const period = options?.period || "all";
    const includeTestData = options?.includeTestData ?? false;

    if (pool && pgInitialized) {
      try {
        let timeClause = "1=1";
        if (period === "7d") timeClause = "created_at >= NOW() - INTERVAL '7 days'";
        else if (period === "30d") timeClause = "created_at >= NOW() - INTERVAL '30 days'";
        else if (period === "90d") timeClause = "created_at >= NOW() - INTERVAL '90 days'";

        const testExclusion = includeTestData
          ? "1=1"
          : `NOT (session_token LIKE '%test%' OR session_token LIKE '%mock%')`;

        const convRes = await pool.query(
          `SELECT id, status, session_token FROM assistant_conversations WHERE ${timeClause} AND ${testExclusion}`,
        );
        const eligibleConversations = convRes.rows.length;
        const totalConversations = eligibleConversations;
        const activeConversations = convRes.rows.filter((r) => r.status === "active").length;
        const takeoverConversations = convRes.rows.filter((r) => r.status === "staff_takeover").length;

        const eligibleIds = new Set(convRes.rows.map((r) => r.id));

        // Appointments
        const aptTestFilter = includeTestData
          ? "1=1"
          : `NOT (customer_email LIKE '%@test.com' OR customer_email LIKE '%@example.com' OR customer_name LIKE '%Test%')`;
        const aptRes = await pool.query(
          `SELECT id, conversation_id, status FROM assistant_appointments WHERE ${timeClause} AND ${aptTestFilter}`,
        );
        const totalAppointments = aptRes.rows.length;
        const confirmedApts = aptRes.rows.filter((r) => r.status === "confirmed").length;
        const pendingApts = aptRes.rows.filter((r) => r.status === "pending_confirmation").length;
        const cancelledApts = aptRes.rows.filter((r) => r.status === "cancelled").length;
        const rejectedApts = aptRes.rows.filter((r) => r.status === "rejected").length;

        // Enquiries
        const enqRes = await pool.query(
          `SELECT id, conversation_id FROM assistant_enquiry_links WHERE ${timeClause}`,
        );
        const totalEnquiries = enqRes.rows.length;

        // Callbacks
        const cbTestFilter = includeTestData
          ? "1=1"
          : `NOT (customer_name LIKE '%Test%' OR phone LIKE '%555-01%')`;
        const cbRes = await pool.query(
          `SELECT id, conversation_id, status FROM assistant_callback_requests WHERE ${timeClause} AND ${cbTestFilter}`,
        );
        const totalCallbacks = cbRes.rows.length;

        // Handoffs
        const handoffRes = await pool.query(
          `SELECT id, conversation_id FROM assistant_staff_handoffs WHERE ${timeClause}`,
        );
        const totalHandoffs = handoffRes.rows.length;

        // Unique converting conversations: counted strictly ONCE in numerator even if it produced multiple actions
        const convertingConvIds = new Set<string>();

        aptRes.rows.forEach((a) => {
          if (a.conversation_id && a.status !== "cancelled" && a.status !== "rejected") {
            if (eligibleIds.has(a.conversation_id)) convertingConvIds.add(a.conversation_id);
          }
        });
        enqRes.rows.forEach((e) => {
          if (e.conversation_id && eligibleIds.has(e.conversation_id)) {
            convertingConvIds.add(e.conversation_id);
          }
        });
        cbRes.rows.forEach((c) => {
          if (c.conversation_id && c.status !== "cancelled" && eligibleIds.has(c.conversation_id)) {
            convertingConvIds.add(c.conversation_id);
          }
        });

        const convertedConversations = convertingConvIds.size;
        const conversionRatePercent =
          eligibleConversations > 0
            ? Math.round((convertedConversations / eligibleConversations) * 1000) / 10
            : 0;

        // Top questions
        const msgRes = await pool.query(
          `SELECT content FROM assistant_messages WHERE sender = 'user' ORDER BY id DESC LIMIT 200`,
        );
        const topicMap: Record<string, number> = {};
        msgRes.rows.forEach((m) => {
          const text = (m.content || "").toLowerCase();
          let topic = "General Inquiries";
          if (text.includes("floor") || text.includes("hardwood") || text.includes("vinyl") || text.includes("tile")) {
            topic = "Flooring & Materials";
          } else if (text.includes("counter") || text.includes("quartz") || text.includes("granite")) {
            topic = "Countertop Comparison";
          } else if (text.includes("cabinet") || text.includes("pantry")) {
            topic = "Kitchen Cabinets & Layout";
          } else if (text.includes("estimate") || text.includes("quote") || text.includes("price") || text.includes("cost")) {
            topic = "Pricing & Free Estimates";
          } else if (text.includes("visit") || text.includes("measure") || text.includes("appointment") || text.includes("hours")) {
            topic = "Showroom & Appointments";
          }
          topicMap[topic] = (topicMap[topic] || 0) + 1;
        });

        const topQuestions = Object.entries(topicMap)
          .map(([topic, count]) => ({ topic, count }))
          .sort((a, b) => b.count - a.count);

        return {
          totalConversations,
          eligibleConversations,
          convertedConversations,
          conversionRatePercent,
          activeConversations,
          takeoverConversations,
          totalLeads: confirmedApts + pendingApts + totalEnquiries + totalCallbacks,
          totalEnquiries,
          totalCallbacks,
          totalAppointments,
          appointmentBreakdown: {
            confirmed: confirmedApts,
            pendingConfirmation: pendingApts,
            cancelled: cancelledApts,
            rejected: rejectedApts,
          },
          totalHandoffs,
          topQuestions,
          timeWindow: period,
          formula: "Conversion Rate = (Unique Converted Conversations in Window / Total Eligible Conversations in Window) * 100",
          qualifyingEventsNote: "Qualifying conversions include confirmed/pending appointments, estimate enquiries, and callback requests. Cancelled or rejected requests are strictly excluded. Each conversation is counted at most once in the conversion numerator even if multiple actions occurred.",
        };
      } catch (err) {
        console.warn("[Assistant DB] Postgres getAnalytics fallback:", err);
      }
    }

    // Local file fallback
    const db = await readFileDb();
    const testExclusion = (sessionToken: string) =>
      includeTestData ? true : !(sessionToken.includes("test") || sessionToken.includes("mock"));

    const eligibleConvs = db.conversations.filter((c) => testExclusion(c.sessionToken));
    const eligibleIds = new Set(eligibleConvs.map((c) => c.id));

    const totalConversations = eligibleConvs.length;
    const activeConversations = eligibleConvs.filter((c) => c.status === "active").length;
    const takeoverConversations = eligibleConvs.filter((c) => c.status === "staff_takeover").length;

    const aptTestFilter = (a: AppointmentRecord) =>
      includeTestData ? true : !a.customerEmail.includes("@test.com") && !a.customerEmail.includes("@example.com");

    const validApts = db.appointments.filter(aptTestFilter);
    const totalAppointments = validApts.length;
    const confirmedApts = validApts.filter((a) => a.status === "confirmed").length;
    const pendingApts = validApts.filter((a) => a.status === "pending_confirmation").length;
    const cancelledApts = validApts.filter((a) => a.status === "cancelled").length;

    const totalEnquiries = db.enquiryLinks.length;
    const totalCallbacks = db.callbacks.length;
    const totalHandoffs = db.handoffs.length;

    const convertingConvIds = new Set<string>();
    db.enquiryLinks.forEach((l) => {
      if (eligibleIds.has(l.conversationId)) convertingConvIds.add(l.conversationId);
    });
    db.callbacks.forEach((c) => {
      if (c.status !== "cancelled" && eligibleIds.has(c.conversationId)) convertingConvIds.add(c.conversationId);
    });
    validApts.forEach((a) => {
      if (a.conversationId && a.status !== "cancelled" && a.status !== "rejected" && eligibleIds.has(a.conversationId)) {
        convertingConvIds.add(a.conversationId);
      }
    });

    const convertedConversations = convertingConvIds.size;
    const totalLeads = confirmedApts + pendingApts + totalEnquiries + totalCallbacks;
    const conversionRatePercent =
      totalConversations > 0
        ? Math.round((convertedConversations / totalConversations) * 1000) / 10
        : 0;

    // Top questions by topic
    const topicMap: Record<string, number> = {};
    db.messages
      .filter((m) => m.sender === "user")
      .forEach((m) => {
        const text = m.content.toLowerCase();
        let topic = "General Inquiries";
        if (text.includes("floor") || text.includes("hardwood") || text.includes("vinyl") || text.includes("tile")) {
          topic = "Flooring & Materials";
        } else if (text.includes("counter") || text.includes("quartz") || text.includes("granite")) {
          topic = "Countertop Comparison";
        } else if (text.includes("cabinet") || text.includes("pantry")) {
          topic = "Kitchen Cabinets & Layout";
        } else if (text.includes("estimate") || text.includes("quote") || text.includes("price") || text.includes("cost")) {
          topic = "Pricing & Free Estimates";
        } else if (text.includes("visit") || text.includes("measure") || text.includes("appointment") || text.includes("hours")) {
          topic = "Showroom & Appointments";
        }
        topicMap[topic] = (topicMap[topic] || 0) + 1;
      });

    const topQuestions = Object.entries(topicMap)
      .map(([topic, count]) => ({ topic, count }))
      .sort((a, b) => b.count - a.count);

    return {
      totalConversations,
      eligibleConversations: totalConversations,
      convertedConversations,
      conversionRatePercent,
      activeConversations,
      takeoverConversations,
      totalLeads,
      totalEnquiries,
      totalCallbacks,
      totalAppointments,
      appointmentBreakdown: {
        confirmed: confirmedApts,
        pendingConfirmation: pendingApts,
        cancelled: cancelledApts,
        rejected: 0,
      },
      totalHandoffs,
      topQuestions,
      timeWindow: period,
      formula: "Conversion Rate = (Unique Converted Conversations in Window / Total Eligible Conversations in Window) * 100",
      qualifyingEventsNote: "Qualifying conversions include confirmed/pending appointments, estimate enquiries, and callback requests. Cancelled or rejected requests are strictly excluded. Each conversation is counted at most once in the conversion numerator even if multiple actions occurred.",
    };
  },

  async exportLeadsCsv(): Promise<string> {
    const db = await readFileDb();
    const rows: string[] = [];
    rows.push("Type,ID,Customer Name,Phone,Email,Service/Subject,Status,Created At");

    // Callbacks
    db.callbacks.forEach((c) => {
      rows.push(
        `"Callback","${c.id}","${escapeCsv(c.customerName)}","${escapeCsv(c.phone)}","${escapeCsv(c.email || "")}","Preferred: ${escapeCsv(c.preferredTime || "")}","${c.status}","${c.createdAt}"`,
      );
    });

    // Appointments
    db.appointments.forEach((a) => {
      rows.push(
        `"Appointment","${a.id}","${escapeCsv(a.customerName)}","${escapeCsv(a.customerPhone)}","${escapeCsv(a.customerEmail)}","${escapeCsv(a.serviceType)} (${a.appointmentDate} at ${a.slotTime})","${a.status}","${a.createdAt}"`,
      );
    });

    return rows.join("\n");
  },

  async exportAppointmentsCsv(): Promise<string> {
    const db = await readFileDb();
    const rows: string[] = [];
    rows.push("ID,Service Type,Date,Slot (Newington Local),Customer Name,Phone,Email,Address,Status,Created At");

    db.appointments.forEach((a) => {
      rows.push(
        `"${a.id}","${escapeCsv(a.serviceType)}","${a.appointmentDate}","${escapeCsv(a.slotTime)}","${escapeCsv(a.customerName)}","${escapeCsv(a.customerPhone)}","${escapeCsv(a.customerEmail)}","${escapeCsv(a.customerAddress || "")}","${a.status}","${a.createdAt}"`,
      );
    });

    return rows.join("\n");
  },

  async getKnowledgeIndexStats(): Promise<{
    totalChunks: number;
    lastRevision: string;
    sourceCounts: Record<string, number>;
    lastSyncTime?: string;
    failedCount?: number;
  }> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const countRes = await pool.query(
          `SELECT source_type as "sourceType", COUNT(*) as cnt, MAX(revision) as rev FROM assistant_knowledge_chunks GROUP BY source_type`,
        );
        let total = 0;
        let lastRev = "rev_1";
        const sourceCounts: Record<string, number> = {};
        for (const row of countRes.rows) {
          const cnt = parseInt(row.cnt, 10);
          total += cnt;
          sourceCounts[row.sourceType] = cnt;
          if (row.rev) lastRev = row.rev;
        }

        const syncLogRes = await pool.query(
          `SELECT synced_at as "lastSyncTime" FROM assistant_knowledge_sync_log ORDER BY id DESC LIMIT 1`,
        ).catch(() => ({ rows: [] }));
        const lastSyncTime = syncLogRes.rows[0]?.lastSyncTime
          ? new Date(syncLogRes.rows[0].lastSyncTime).toISOString()
          : undefined;

        const failRes = await pool.query(
          `SELECT COUNT(*) as fail_count FROM assistant_module_sync_status WHERE status = 'failed'`,
        ).catch(() => ({ rows: [{ fail_count: "0" }] }));
        const failedCount = parseInt(failRes.rows[0]?.fail_count || "0", 10);

        return { totalChunks: total, lastRevision: lastRev, sourceCounts, lastSyncTime, failedCount };
      } catch (err) {
        console.warn("[Assistant DB] Postgres getKnowledgeIndexStats fallback:", err);
      }
    }

    return {
      totalChunks: 0,
      lastRevision: "rev_0",
      sourceCounts: {},
      failedCount: 0,
    };
  },

  async getAssistantSettings(): Promise<Record<string, unknown>> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `SELECT is_enabled as "enabled", provider, model_name as "model", business_policies as "businessPolicies"
           FROM assistant_settings
           WHERE id = 'current'`,
        );
        if (res.rows.length > 0) {
          const row = res.rows[0];
          return {
            enabled: row.enabled ?? true,
            provider: row.provider || "mock",
            model: row.model || "gpt-4o-mini",
            temperature: 0.2,
            businessPolicies: Array.isArray(row.businessPolicies)
              ? row.businessPolicies
              : (row.businessPolicies?.policies || [
                  "Free in-store estimates and 3D kitchen design consultations",
                  "In-home laser measurement available across Central CT (subject to staff confirmation)",
                  "Licensed CT Home Improvement Contractor (specializes in cabinets, countertops, flooring)",
                  "Zero online pricing quotes; all projects require customized estimates based on exact dimensions",
                ]),
          };
        }
      } catch (err) {
        console.warn("[Assistant DB] Postgres getAssistantSettings fallback:", err);
      }
    }
    return {
      enabled: true,
      provider: "mock",
      model: "gpt-4o-mini",
      temperature: 0.2,
      businessPolicies: [
        "Free in-store estimates and 3D kitchen design consultations",
        "In-home laser measurement available across Central CT (subject to staff confirmation)",
        "Licensed CT Home Improvement Contractor (specializes in cabinets, countertops, flooring)",
        "Zero online pricing quotes; all projects require customized estimates based on exact dimensions",
      ],
    };
  },

  async updateAssistantSetting(key: string, value: unknown): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        if (key === "enabled" || key === "is_enabled") {
          await pool.query(
            `UPDATE assistant_settings SET is_enabled = $1, updated_at = NOW() WHERE id = 'current'`,
            [Boolean(value)],
          );
        } else if (key === "provider") {
          await pool.query(
            `UPDATE assistant_settings SET provider = $1, updated_at = NOW() WHERE id = 'current'`,
            [String(value)],
          );
        } else if (key === "model" || key === "model_name") {
          await pool.query(
            `UPDATE assistant_settings SET model_name = $1, updated_at = NOW() WHERE id = 'current'`,
            [String(value)],
          );
        } else if (key === "businessPolicies" || key === "business_policies") {
          await pool.query(
            `UPDATE assistant_settings SET business_policies = $1::jsonb, updated_at = NOW() WHERE id = 'current'`,
            [JSON.stringify(value)],
          );
        } else {
          await pool.query(
            `UPDATE assistant_settings 
             SET business_policies = jsonb_set(COALESCE(business_policies, '{}'::jsonb), ARRAY[$1], $2::jsonb), updated_at = NOW() 
             WHERE id = 'current'`,
            [key, JSON.stringify(value)],
          );
        }
      } catch (err) {
        console.warn("[Assistant DB] Postgres updateAssistantSetting fallback:", err);
      }
    }
  },

  // ----------------------------------------------------
  // Persistent Action Records & Idempotency
  // ----------------------------------------------------
  async getActionRecord(idempotencyKey: string): Promise<ActionRecord | null> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `SELECT idempotency_key as "idempotencyKey", action_type as "actionType",
                  status, provider, provider_id as "providerId", request_hash as "requestHash",
                  response_payload as "responsePayload", error_message as "errorMessage",
                  created_at as "createdAt", updated_at as "updatedAt"
           FROM assistant_action_records
           WHERE idempotency_key = $1`,
          [idempotencyKey],
        );
        if (res.rows.length > 0) {
          const row = res.rows[0];
          return {
            idempotencyKey: row.idempotencyKey,
            actionType: row.actionType,
            status: row.status,
            provider: row.provider,
            providerId: row.providerId || undefined,
            requestHash: row.requestHash || undefined,
            responsePayload: row.responsePayload || undefined,
            errorMessage: row.errorMessage || undefined,
            createdAt: row.createdAt?.toISOString?.() || String(row.createdAt),
            updatedAt: row.updatedAt?.toISOString?.() || String(row.updatedAt),
          };
        }
      } catch (err) {
        console.warn("[Assistant DB] getActionRecord error:", err);
      }
    }

    const db = await readFileDb();
    const rec = db.actionRecords?.find((a) => a.idempotencyKey === idempotencyKey);
    return rec || null;
  },

  async recordActionStart(
    idempotencyKey: string,
    actionType: string,
    provider: string,
    requestHash?: string,
  ): Promise<ActionRecord> {
    await ensurePgInitialized();
    const now = new Date().toISOString();
    const record: ActionRecord = {
      idempotencyKey,
      actionType,
      status: "pending",
      provider,
      requestHash,
      createdAt: now,
      updatedAt: now,
    };

    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `INSERT INTO assistant_action_records 
           (idempotency_key, action_type, status, provider, request_hash, created_at, updated_at)
           VALUES ($1, $2, 'pending', $3, $4, NOW(), NOW())
           ON CONFLICT (idempotency_key) DO UPDATE SET
             action_type = EXCLUDED.action_type,
             updated_at = NOW()`,
          [idempotencyKey, actionType, provider, requestHash || null],
        );
      } catch (err) {
        console.warn("[Assistant DB] recordActionStart error:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      if (!db.actionRecords) db.actionRecords = [];
      const idx = db.actionRecords.findIndex((a) => a.idempotencyKey === idempotencyKey);
      if (idx !== -1) {
        db.actionRecords[idx] = { ...db.actionRecords[idx], ...record };
      } else {
        db.actionRecords.unshift(record);
      }
      await writeFileDb(db);
    });

    return record;
  },

  async updateActionRecord(
    idempotencyKey: string,
    updates: {
      status: "pending" | "succeeded" | "failed" | "unknown";
      providerId?: string;
      responsePayload?: unknown;
      errorMessage?: string;
    },
  ): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_action_records
           SET status = $1,
               provider_id = COALESCE($2, provider_id),
               response_payload = COALESCE($3, response_payload),
               error_message = $4,
               updated_at = NOW()
           WHERE idempotency_key = $5`,
          [
            updates.status,
            updates.providerId || null,
            updates.responsePayload ? JSON.stringify(updates.responsePayload) : null,
            updates.errorMessage || null,
            idempotencyKey,
          ],
        );
      } catch (err) {
        console.warn("[Assistant DB] updateActionRecord error:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      if (!db.actionRecords) db.actionRecords = [];
      const idx = db.actionRecords.findIndex((a) => a.idempotencyKey === idempotencyKey);
      if (idx !== -1) {
        db.actionRecords[idx] = {
          ...db.actionRecords[idx],
          ...updates,
          updatedAt: new Date().toISOString(),
        };
        await writeFileDb(db);
      }
    });
  },

  // ----------------------------------------------------
  // Module Sync Status Tracking
  // ----------------------------------------------------
  async getModuleSyncStatuses(): Promise<ModuleSyncStatus[]> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `SELECT module_path as "modulePath", status, chunk_count as "chunkCount",
                  error_message as "errorMessage", last_attempt_at as "lastAttemptAt",
                  last_synced_at as "lastSyncedAt"
           FROM assistant_module_sync_status
           ORDER BY last_attempt_at DESC`,
        );
        return res.rows.map((r) => ({
          modulePath: r.modulePath,
          status: r.status,
          chunkCount: parseInt(r.chunkCount || "0", 10),
          errorMessage: r.errorMessage || undefined,
          lastAttemptAt: r.lastAttemptAt?.toISOString?.() || String(r.lastAttemptAt),
          lastSyncedAt: r.lastSyncedAt?.toISOString?.() || (r.lastSyncedAt ? String(r.lastSyncedAt) : undefined),
        }));
      } catch (err) {
        console.warn("[Assistant DB] getModuleSyncStatuses warning:", err);
      }
    }

    const db = await readFileDb();
    return db.moduleSyncStatuses || [];
  },

  async updateModuleSyncStatus(
    modulePath: string,
    updates: {
      status: "synced" | "failed" | "pending" | "unpublished" | "deleted";
      chunkCount?: number;
      errorMessage?: string;
    },
  ): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `INSERT INTO assistant_module_sync_status 
           (module_path, status, chunk_count, error_message, last_attempt_at, last_synced_at)
           VALUES ($1, $2, $3, $4, NOW(), CASE WHEN $2 = 'synced' THEN NOW() ELSE NULL END)
           ON CONFLICT (module_path) DO UPDATE SET
             status = EXCLUDED.status,
             chunk_count = EXCLUDED.chunk_count,
             error_message = EXCLUDED.error_message,
             last_attempt_at = NOW(),
             last_synced_at = CASE WHEN EXCLUDED.status = 'synced' THEN NOW() ELSE assistant_module_sync_status.last_synced_at END`,
          [
            modulePath,
            updates.status,
            updates.chunkCount ?? 0,
            updates.errorMessage || null,
          ],
        );
      } catch (err) {
        console.warn("[Assistant DB] updateModuleSyncStatus error:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      if (!db.moduleSyncStatuses) db.moduleSyncStatuses = [];
      const now = new Date().toISOString();
      const idx = db.moduleSyncStatuses.findIndex((m) => m.modulePath === modulePath);
      const record: ModuleSyncStatus = {
        modulePath,
        status: updates.status,
        chunkCount: updates.chunkCount ?? 0,
        errorMessage: updates.errorMessage,
        lastAttemptAt: now,
        lastSyncedAt: updates.status === "synced" ? now : undefined,
      };
      if (idx !== -1) {
        db.moduleSyncStatuses[idx] = { ...db.moduleSyncStatuses[idx], ...record };
      } else {
        db.moduleSyncStatuses.push(record);
      }
      await writeFileDb(db);
    });
  },

  async getStorageDiagnostics(): Promise<StorageDiagnostics> {
    const hasUrl = !!process.env.DATABASE_URL;
    if (!hasUrl) {
      return {
        engine: "local_file_fallback",
        databaseConfigured: false,
        postgresReachable: false,
        migrationsApplied: false,
        activeStorageTarget: `${getDbFilePath()} (persistent local store)`,
        missingItems: ["DATABASE_URL is not configured in local environment"],
      };
    }

    try {
      const pool = getPgPool();
      if (!pool) throw new Error("Pool unavailable");
      const client = await pool.connect();
      try {
        const testRes = await client.query("SELECT NOW()");
        const tableCheck = await client.query(`
          SELECT table_name FROM information_schema.tables 
          WHERE table_schema = 'public' AND table_name = 'assistant_appointments'
        `);
        const migrationsApplied = tableCheck.rows.length > 0;

        if (!isPostgresStorageEnabled()) {
          return {
            engine: "local_file_fallback",
            databaseConfigured: true,
            postgresReachable: testRes.rows.length > 0,
            migrationsApplied,
            activeStorageTarget: `${getDbFilePath()} (persistent local store - cutover pending)`,
            missingItems: [
              "PostgreSQL connection is healthy, but ASSISTANT_POSTGRES_ENABLED is false to prevent automatic routing to unverified/empty tables.",
            ],
          };
        }

        return {
          engine: "postgresql",
          databaseConfigured: true,
          postgresReachable: testRes.rows.length > 0,
          migrationsApplied,
          activeStorageTarget: "PostgreSQL table: assistant_appointments",
          missingItems: migrationsApplied ? [] : ["Migrations pending execution on PostgreSQL"],
        };
      } finally {
        client.release();
      }
    } catch (err: unknown) {
      if (isPostgresStorageEnabled()) {
        return {
          engine: "postgresql",
          databaseConfigured: true,
          postgresReachable: false,
          migrationsApplied: false,
          activeStorageTarget: "PostgreSQL (Connection Failed - Fail-Closed Block Active)",
          missingItems: [
            `PostgreSQL connection attempt failed: ${(err as Error).message || "Host unreachable"}`,
            "PostgreSQL is explicitly enabled (ASSISTANT_POSTGRES_ENABLED=true). Silent fallback to stale JSON is blocked to prevent data inconsistency.",
          ],
        };
      }
      return {
        engine: "local_file_fallback",
        databaseConfigured: true,
        postgresReachable: false,
        migrationsApplied: false,
        activeStorageTarget: `${getDbFilePath()} (persistent local store)`,
        missingItems: [
          `PostgreSQL connection attempt failed: ${(err as Error).message || "Host unreachable"}`,
        ],
      };
    }
  },

  // ----------------------------------------------------
  // Usage Tracking & Budget Controls
  // ----------------------------------------------------
  /**
   * Atomically verifies available budget and commits an in-flight reservation in a single transaction.
   * Prevents race conditions where simultaneous requests slip past pre-call checks.
   */
  async reserveBudgetOrBlock(details: {
    requestId: string;
    conversationId: string;
    provider: string;
    model: string;
    reservedCostUsd: number;
    rates: ModelPricingRates;
  }): Promise<{ allowed: boolean; budgetStatus: AssistantBudgetStatus; record?: UsageRecord }> {
    await ensurePgInitialized();
    const pool = getPgPool();

    if (pool && pgInitialized) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // Atomically expire any stale reservations older than 2 minutes
        await client.query(
          `UPDATE assistant_usage_records
           SET reserved_cost_usd = 0, status = 'failed'
           WHERE status = 'reserved'
             AND created_at < (NOW() - INTERVAL '2 minutes')`,
        );

        const now = new Date();
        const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

        const settingsRes = await client.query(
          `SELECT is_enabled, monthly_budget_usd FROM assistant_settings WHERE id = 'current' FOR UPDATE`,
        );
        const defaultMonthlyBudget = Number(process.env.AI_MONTHLY_BUDGET_USD) || 25.0;
        let enabled = true;
        let monthlyBudget = defaultMonthlyBudget;
        if (settingsRes.rows.length > 0) {
          const row = settingsRes.rows[0];
          if (row.is_enabled !== undefined && row.is_enabled !== null) enabled = Boolean(row.is_enabled);
          if (row.monthly_budget_usd) monthlyBudget = Number(row.monthly_budget_usd);
        }

        const spendRes = await client.query(
          `SELECT
             COALESCE(SUM(CASE WHEN created_at >= $1 AND status = 'completed' THEN estimated_cost_usd ELSE 0 END), 0) AS month_spend,
             COALESCE(SUM(CASE WHEN created_at >= $1 AND status = 'reserved' THEN reserved_cost_usd ELSE 0 END), 0) AS month_reserved
           FROM assistant_usage_records`,
          [monthStart],
        );

        const currentMonthSpendUsd = Number(spendRes.rows[0]?.month_spend) || 0;
        const currentMonthReservedUsd = Number(spendRes.rows[0]?.month_reserved) || 0;
        const committed = currentMonthSpendUsd + currentMonthReservedUsd;

        const isExceeded = !enabled || committed + details.reservedCostUsd > monthlyBudget;

        if (isExceeded) {
          await client.query("COMMIT");
          const budgetStatus = await this.getBudgetStatus();
          return { allowed: false, budgetStatus };
        }

        const id = "usg_" + randomUUID();
        const nowIso = now.toISOString();
        const record: UsageRecord = {
          id,
          requestId: details.requestId,
          conversationId: details.conversationId,
          provider: details.provider,
          model: details.model,
          inputTokens: null,
          cachedInputTokens: null,
          outputTokens: null,
          totalTokens: null,
          isUsageUnknown: true,
          pricingInputRate: details.rates.standardInputPerM / 1_000_000,
          pricingCachedRate: details.rates.cachedInputPerM / 1_000_000,
          pricingOutputRate: details.rates.outputPerM / 1_000_000,
          estimatedCostUsd: 0,
          reservedCostUsd: details.reservedCostUsd,
          status: "reserved",
          createdAt: nowIso,
        };

        await client.query(
          `INSERT INTO assistant_usage_records (
            id, request_id, conversation_id, provider, model,
            input_tokens, cached_input_tokens, output_tokens, total_tokens,
            is_usage_unknown, pricing_input_rate, pricing_cached_rate, pricing_output_rate,
            estimated_cost_usd, reserved_cost_usd, status, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
          ON CONFLICT (request_id) DO UPDATE SET reserved_cost_usd = EXCLUDED.reserved_cost_usd`,
          [
            record.id,
            record.requestId,
            record.conversationId,
            record.provider,
            record.model,
            null,
            null,
            null,
            null,
            true,
            record.pricingInputRate,
            record.pricingCachedRate,
            record.pricingOutputRate,
            0,
            record.reservedCostUsd,
            "reserved",
            nowIso,
          ],
        );

        await client.query("COMMIT");
        const budgetStatus = await this.getBudgetStatus();
        return { allowed: true, budgetStatus, record };
      } catch (err) {
        await client.query("ROLLBACK");
        console.warn("[Assistant DB] Postgres reserveBudgetOrBlock fallback:", err);
      } finally {
        client.release();
      }
    }

    return withFileLock(async () => {
      const budgetStatus = await this.getBudgetStatus();
      const committed = budgetStatus.currentMonthTotalCommittedUsd;
      if (!budgetStatus.enabled || committed + details.reservedCostUsd > budgetStatus.monthlyBudgetUsd) {
        return { allowed: false, budgetStatus };
      }

      const db = await readFileDb();
      if (!db.usageRecords) db.usageRecords = [];
      const now = new Date().toISOString();
      const record: UsageRecord = {
        id: "usg_" + randomUUID(),
        requestId: details.requestId,
        conversationId: details.conversationId,
        provider: details.provider,
        model: details.model,
        inputTokens: null,
        cachedInputTokens: null,
        outputTokens: null,
        totalTokens: null,
        isUsageUnknown: true,
        pricingInputRate: details.rates.standardInputPerM / 1_000_000,
        pricingCachedRate: details.rates.cachedInputPerM / 1_000_000,
        pricingOutputRate: details.rates.outputPerM / 1_000_000,
        estimatedCostUsd: 0,
        reservedCostUsd: details.reservedCostUsd,
        status: "reserved",
        createdAt: now,
      };

      const existingIdx = db.usageRecords.findIndex((r) => r.requestId === details.requestId);
      if (existingIdx !== -1) {
        db.usageRecords[existingIdx].reservedCostUsd = details.reservedCostUsd;
        db.usageRecords[existingIdx].status = "reserved";
      } else {
        db.usageRecords.push(record);
      }
      await writeFileDb(db);
      return { allowed: true, budgetStatus, record };
    });
  },

  async recordUsageReservation(details: {
    requestId: string;
    conversationId: string;
    provider: string;
    model: string;
    reservedCostUsd: number;
    rates: ModelPricingRates;
  }): Promise<UsageRecord> {
    await ensurePgInitialized();
    const now = new Date().toISOString();
    const id = "usg_" + randomUUID();
    const pool = getPgPool();
    const record: UsageRecord = {
      id,
      requestId: details.requestId,
      conversationId: details.conversationId,
      provider: details.provider,
      model: details.model,
      inputTokens: null,
      cachedInputTokens: null,
      outputTokens: null,
      totalTokens: null,
      isUsageUnknown: true,
      pricingInputRate: details.rates.standardInputPerM / 1_000_000,
      pricingCachedRate: details.rates.cachedInputPerM / 1_000_000,
      pricingOutputRate: details.rates.outputPerM / 1_000_000,
      estimatedCostUsd: 0,
      reservedCostUsd: details.reservedCostUsd,
      status: "reserved",
      createdAt: now,
    };

    if (pool && pgInitialized) {
      try {
        await pool.query(
          `INSERT INTO assistant_usage_records (
            id, request_id, conversation_id, provider, model,
            input_tokens, cached_input_tokens, output_tokens, total_tokens,
            is_usage_unknown, pricing_input_rate, pricing_cached_rate, pricing_output_rate,
            estimated_cost_usd, reserved_cost_usd, status, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
          ON CONFLICT (request_id) DO NOTHING`,
          [
            record.id,
            record.requestId,
            record.conversationId,
            record.provider,
            record.model,
            null,
            null,
            null,
            null,
            true,
            record.pricingInputRate,
            record.pricingCachedRate,
            record.pricingOutputRate,
            0,
            record.reservedCostUsd,
            "reserved",
            now,
          ],
        );
        return record;
      } catch (err) {
        console.warn("[Assistant DB] Postgres recordUsageReservation fallback:", err);
      }
    }

    return withFileLock(async () => {
      const db = await readFileDb();
      if (!db.usageRecords) db.usageRecords = [];
      const existing = db.usageRecords.find((r) => r.requestId === details.requestId);
      if (existing) return existing;
      db.usageRecords.push(record);
      await writeFileDb(db);
      return record;
    });
  },

  async reconcileUsage(details: {
    requestId: string;
    providerRequestId?: string;
    inputTokens: number | null;
    cachedInputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
    isUsageUnknown: boolean;
    estimatedCostUsd: number | null;
  }): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    const cost = details.estimatedCostUsd ?? 0;

    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_usage_records SET
            input_tokens = $1,
            cached_input_tokens = $2,
            output_tokens = $3,
            total_tokens = $4,
            is_usage_unknown = $5,
            estimated_cost_usd = $6,
            reserved_cost_usd = 0,
            status = 'completed'
           WHERE request_id = $7`,
          [
            details.inputTokens,
            details.cachedInputTokens,
            details.outputTokens,
            details.totalTokens,
            details.isUsageUnknown,
            cost,
            details.requestId,
          ],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres reconcileUsage fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      if (!db.usageRecords) db.usageRecords = [];
      const idx = db.usageRecords.findIndex((r) => r.requestId === details.requestId);
      if (idx !== -1) {
        db.usageRecords[idx] = {
          ...db.usageRecords[idx],
          inputTokens: details.inputTokens,
          cachedInputTokens: details.cachedInputTokens,
          outputTokens: details.outputTokens,
          totalTokens: details.totalTokens,
          isUsageUnknown: details.isUsageUnknown,
          estimatedCostUsd: cost,
          reservedCostUsd: 0,
          status: "completed",
        };
        await writeFileDb(db);
      }
    });
  },

  async releaseUsageReservation(requestId: string): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        await pool.query(
          `UPDATE assistant_usage_records
           SET reserved_cost_usd = 0, status = 'failed'
           WHERE request_id = $1 AND status = 'reserved'`,
          [requestId],
        );
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres releaseUsageReservation fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      if (!db.usageRecords) return;
      const idx = db.usageRecords.findIndex((r) => r.requestId === requestId);
      if (idx !== -1 && db.usageRecords[idx].status === "reserved") {
        db.usageRecords[idx].reservedCostUsd = 0;
        db.usageRecords[idx].status = "failed";
        await writeFileDb(db);
      }
    });
  },

  /**
   * Safely releases stale or orphaned reservations created prior to maxAgeMs.
   * Handles server crashes, hard reboots, and aborted connections so that
   * in-flight reservations never permanently lock or deplete the monthly budget.
   */
  async cleanupStaleReservations(maxAgeMs = 120_000): Promise<number> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `UPDATE assistant_usage_records
           SET reserved_cost_usd = 0, status = 'failed'
           WHERE status = 'reserved'
             AND created_at < (NOW() - ($1 || ' milliseconds')::INTERVAL)`,
          [maxAgeMs],
        );
        return res.rowCount || 0;
      } catch (err) {
        console.warn("[Assistant DB] Postgres cleanupStaleReservations fallback:", err);
      }
    }

    return withFileLock(async () => {
      const db = await readFileDb();
      if (!db.usageRecords) return 0;
      const cutoff = Date.now() - maxAgeMs;
      let count = 0;
      for (const r of db.usageRecords) {
        if (r.status === "reserved" && new Date(r.createdAt).getTime() < cutoff) {
          r.reservedCostUsd = 0;
          r.status = "failed";
          count++;
        }
      }
      if (count > 0) {
        await writeFileDb(db);
      }
      return count;
    });
  },

  async getBudgetStatus(): Promise<AssistantBudgetStatus> {
    await ensurePgInitialized();
    // Proactively clean up any abandoned reservations older than 2 minutes
    await this.cleanupStaleReservations(120_000);

    const defaultMonthlyBudget = Number(process.env.AI_MONTHLY_BUDGET_USD) || 25.0;
    const model = process.env.AI_ASSISTANT_MODEL || "gpt-4o-mini";
    const pricing = getModelPricingRates(model);

    // Current month start (UTC)
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();

    let enabled = true;
    let monthlyBudgetUsd = defaultMonthlyBudget;
    let currentMonthSpendUsd = 0;
    let currentMonthReservedUsd = 0;
    let todaySpendUsd = 0;
    let conversationsMonth = 0;
    let conversationsToday = 0;
    let inquiriesMonth = 0;
    let inquiriesToday = 0;

    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        // 1. Settings
        const settingsRes = await pool.query(
          `SELECT is_enabled, monthly_budget_usd FROM assistant_settings WHERE id = 'current'`,
        );
        if (settingsRes.rows.length > 0) {
          const row = settingsRes.rows[0];
          if (row.is_enabled !== undefined && row.is_enabled !== null) enabled = Boolean(row.is_enabled);
          if (row.monthly_budget_usd) monthlyBudgetUsd = Number(row.monthly_budget_usd);
        }

        // 2. Spend calculations
        const spendRes = await pool.query(
          `SELECT
             COALESCE(SUM(CASE WHEN created_at >= $1 AND status = 'completed' THEN estimated_cost_usd ELSE 0 END), 0) AS month_spend,
             COALESCE(SUM(CASE WHEN created_at >= $1 AND status = 'reserved' THEN reserved_cost_usd ELSE 0 END), 0) AS month_reserved,
             COALESCE(SUM(CASE WHEN created_at >= $2 AND status = 'completed' THEN estimated_cost_usd ELSE 0 END), 0) AS today_spend
           FROM assistant_usage_records`,
          [monthStart, todayStart],
        );
        if (spendRes.rows.length > 0) {
          currentMonthSpendUsd = Number(spendRes.rows[0].month_spend) || 0;
          currentMonthReservedUsd = Number(spendRes.rows[0].month_reserved) || 0;
          todaySpendUsd = Number(spendRes.rows[0].today_spend) || 0;
        }

        // 3. Conversation metrics
        const convRes = await pool.query(
          `SELECT
             COUNT(CASE WHEN created_at >= $1 THEN 1 END) AS month_convs,
             COUNT(CASE WHEN created_at >= $2 THEN 1 END) AS today_convs
           FROM assistant_conversations`,
          [monthStart, todayStart],
        );
        if (convRes.rows.length > 0) {
          conversationsMonth = Number(convRes.rows[0].month_convs) || 0;
          conversationsToday = Number(convRes.rows[0].today_convs) || 0;
        }

        // 4. Inquiry metrics
        const inqRes = await pool.query(
          `SELECT
             COUNT(CASE WHEN created_at >= $1 THEN 1 END) AS month_inq,
             COUNT(CASE WHEN created_at >= $2 THEN 1 END) AS today_inq
           FROM assistant_enquiry_links`,
          [monthStart, todayStart],
        );
        if (inqRes.rows.length > 0) {
          inquiriesMonth = Number(inqRes.rows[0].month_inq) || 0;
          inquiriesToday = Number(inqRes.rows[0].today_inq) || 0;
        }
      } catch (err) {
        console.warn("[Assistant DB] Postgres getBudgetStatus fallback:", err);
      }
    } else {
      const db = await readFileDb();
      if (db.assistantSettings) {
        if (db.assistantSettings.enabled !== undefined) enabled = db.assistantSettings.enabled;
        if (db.assistantSettings.monthlyBudgetUsd) monthlyBudgetUsd = db.assistantSettings.monthlyBudgetUsd;
      }
      const records = db.usageRecords || [];
      const mStartTime = new Date(monthStart).getTime();
      const tStartTime = new Date(todayStart).getTime();

      for (const r of records) {
        const time = new Date(r.createdAt).getTime();
        if (time >= mStartTime) {
          if (r.status === "completed") currentMonthSpendUsd += r.estimatedCostUsd || 0;
          if (r.status === "reserved") currentMonthReservedUsd += r.reservedCostUsd || 0;
        }
        if (time >= tStartTime && r.status === "completed") {
          todaySpendUsd += r.estimatedCostUsd || 0;
        }
      }

      for (const c of db.conversations) {
        const time = new Date(c.createdAt).getTime();
        if (time >= mStartTime) conversationsMonth++;
        if (time >= tStartTime) conversationsToday++;
      }

      for (const e of db.enquiryLinks) {
        const time = new Date(e.createdAt).getTime();
        if (time >= mStartTime) inquiriesMonth++;
        if (time >= tStartTime) inquiriesToday++;
      }
    }

    const currentMonthTotalCommittedUsd =
      Math.round((currentMonthSpendUsd + currentMonthReservedUsd) * 1_000_000) / 1_000_000;
    const percentUsed =
      monthlyBudgetUsd > 0 ? Math.round((currentMonthTotalCommittedUsd / monthlyBudgetUsd) * 1000) / 10 : 0;

    const isLimitReached = currentMonthTotalCommittedUsd >= monthlyBudgetUsd;
    const isWarning80 = percentUsed >= 80;
    const alertLevel = isLimitReached ? "exceeded_100" : isWarning80 ? "warning_80" : "normal";

    const avgCostPerConversationUsd =
      conversationsMonth > 0 ? Math.round((currentMonthSpendUsd / conversationsMonth) * 100_000) / 100_000 : 0;

    const costPerInquiryUsd =
      inquiriesMonth > 0 ? Math.round((currentMonthSpendUsd / inquiriesMonth) * 100_000) / 100_000 : 0;

    return {
      enabled,
      monthlyBudgetUsd,
      currentMonthSpendUsd: Math.round(currentMonthSpendUsd * 1_000_000) / 1_000_000,
      currentMonthReservedUsd: Math.round(currentMonthReservedUsd * 1_000_000) / 1_000_000,
      currentMonthTotalCommittedUsd,
      percentUsed,
      isLimitReached,
      isWarning80,
      alertLevel,
      todaySpendUsd: Math.round(todaySpendUsd * 1_000_000) / 1_000_000,
      totalConversationsToday: conversationsToday,
      totalConversationsMonth: conversationsMonth,
      avgCostPerConversationUsd,
      totalInquiriesToday: inquiriesToday,
      totalInquiriesMonth: inquiriesMonth,
      costPerInquiryUsd,
      model,
      pricing,
    };
  },

  async updateBudgetSettings(updates: { monthlyBudgetUsd?: number; enabled?: boolean }): Promise<void> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        if (updates.monthlyBudgetUsd !== undefined) {
          await pool.query(
            `UPDATE assistant_settings SET monthly_budget_usd = $1, updated_at = NOW() WHERE id = 'current'`,
            [updates.monthlyBudgetUsd],
          );
        }
        if (updates.enabled !== undefined) {
          await pool.query(
            `UPDATE assistant_settings SET is_enabled = $1, updated_at = NOW() WHERE id = 'current'`,
            [updates.enabled],
          );
        }
        return;
      } catch (err) {
        console.warn("[Assistant DB] Postgres updateBudgetSettings fallback:", err);
      }
    }

    await withFileLock(async () => {
      const db = await readFileDb();
      if (!db.assistantSettings) db.assistantSettings = {};
      if (updates.monthlyBudgetUsd !== undefined) db.assistantSettings.monthlyBudgetUsd = updates.monthlyBudgetUsd;
      if (updates.enabled !== undefined) db.assistantSettings.enabled = updates.enabled;
      await writeFileDb(db);
    });
  },

  async getRecentUsageRecords(limit = 25): Promise<UsageRecord[]> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `SELECT
             id, request_id as "requestId", conversation_id as "conversationId",
             provider, model, input_tokens as "inputTokens",
             cached_input_tokens as "cachedInputTokens", output_tokens as "outputTokens",
             total_tokens as "totalTokens", is_usage_unknown as "isUsageUnknown",
             pricing_input_rate as "pricingInputRate", pricing_cached_rate as "pricingCachedRate",
             pricing_output_rate as "pricingOutputRate", estimated_cost_usd as "estimatedCostUsd",
             reserved_cost_usd as "reservedCostUsd", status, created_at as "createdAt"
           FROM assistant_usage_records
           ORDER BY created_at DESC
           LIMIT $1`,
          [limit],
        );
        return res.rows.map((r) => ({
          ...r,
          inputTokens: r.inputTokens != null ? Number(r.inputTokens) : null,
          cachedInputTokens: r.cachedInputTokens != null ? Number(r.cachedInputTokens) : null,
          outputTokens: r.outputTokens != null ? Number(r.outputTokens) : null,
          totalTokens: r.totalTokens != null ? Number(r.totalTokens) : null,
          estimatedCostUsd: Number(r.estimatedCostUsd) || 0,
          reservedCostUsd: Number(r.reservedCostUsd) || 0,
          createdAt: new Date(r.createdAt).toISOString(),
        }));
      } catch (err) {
        console.warn("[Assistant DB] Postgres getRecentUsageRecords fallback:", err);
      }
    }

    const db = await readFileDb();
    const records = db.usageRecords || [];
    return [...records].reverse().slice(0, limit);
  },

  async getUsageRecordByRequestId(requestId: string): Promise<UsageRecord | null> {
    await ensurePgInitialized();
    const pool = getPgPool();
    if (pool && pgInitialized) {
      try {
        const res = await pool.query(
          `SELECT
             id, request_id as "requestId", conversation_id as "conversationId",
             provider, model, input_tokens as "inputTokens",
             cached_input_tokens as "cachedInputTokens", output_tokens as "outputTokens",
             total_tokens as "totalTokens", is_usage_unknown as "isUsageUnknown",
             pricing_input_rate as "pricingInputRate", pricing_cached_rate as "pricingCachedRate",
             pricing_output_rate as "pricingOutputRate", estimated_cost_usd as "estimatedCostUsd",
             reserved_cost_usd as "reservedCostUsd", status, created_at as "createdAt"
           FROM assistant_usage_records
           WHERE request_id = $1
           LIMIT 1`,
          [requestId],
        );
        if (res.rows.length > 0) {
          const r = res.rows[0];
          return {
            ...r,
            inputTokens: r.inputTokens != null ? Number(r.inputTokens) : null,
            cachedInputTokens: r.cachedInputTokens != null ? Number(r.cachedInputTokens) : null,
            outputTokens: r.outputTokens != null ? Number(r.outputTokens) : null,
            totalTokens: r.totalTokens != null ? Number(r.totalTokens) : null,
            estimatedCostUsd: r.estimatedCostUsd != null ? Number(r.estimatedCostUsd) : null,
            reservedCostUsd: Number(r.reservedCostUsd) || 0,
            createdAt: new Date(r.createdAt).toISOString(),
          };
        }
        return null;
      } catch (err) {
        console.warn("[Assistant DB] Postgres getUsageRecordByRequestId fallback:", err);
      }
    }

    const db = await readFileDb();
    const record = (db.usageRecords || []).find((r) => r.requestId === requestId);
    return record || null;
  },
};


function escapeCsv(val: string): string {
  return val.replace(/"/g, '""').replace(/\r?\n/g, " ");
}
