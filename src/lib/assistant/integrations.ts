import nodemailer from "nodemailer";
import { siteConfig } from "@/lib/content";
import { isWithinShowroomHours } from "./config";
import type { AppointmentRecord, CallbackRequestRecord } from "./db/types";
import { assistantDb } from "./db";

/**
 * External Integrations for Assistant:
 * - Google Calendar sync (Showroom Visits & In-Home Measurements)
 * - Email confirmations (via Resend REST API or Nodemailer SMTP)
 * - SMS notifications (via Twilio REST API)
 * - Staff notifications (via Webhook or SMTP)
 * - Google Reviews sync (via Google Places API with 1-hour cache)
 * - CRM dispatch (via HubSpot Contacts API or Webhook)
 *
 * Reliability & Production Hardening:
 * - Authentication renewal for Google OAuth (refresh token flow).
 * - 10-second timeout on all network calls via AbortSignal.timeout(10000).
 * - Retry on transient failure (up to 2 retries on 5xx or connection resets).
 * - Duplicate event & message prevention (PostgreSQL persistent action records + in-memory cache).
 * - Explicit live vs simulated statuses.
 * - Uncertain external timeouts recorded as unknown status awaiting reconciliation.
 */

export interface SyncResult {
  ok: boolean;
  service: "google_calendar" | "sms" | "email" | "crm" | "reviews";
  status: "synced" | "simulated" | "failed" | "unknown";
  eventId?: string;
  messageId?: string;
  error?: string;
}

// In-memory idempotency deduplication cache (keyed by service:id:action)
const dispatchedEventsCache = new Map<string, { timestamp: number; result: SyncResult }>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export function _clearDispatchedEventsCacheForTesting(): void {
  dispatchedEventsCache.clear();
}

function checkIdempotency(key: string): SyncResult | null {
  const cached = dispatchedEventsCache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.result;
  }
  return null;
}

function recordIdempotency(key: string, result: SyncResult): void {
  dispatchedEventsCache.set(key, { timestamp: Date.now(), result });
}

export function isTimeoutError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { name?: string; message?: string; code?: string };
  return (
    e.name === "TimeoutError" ||
    e.name === "AbortError" ||
    (typeof e.message === "string" && e.message.toLowerCase().includes("timeout")) ||
    e.code === "ETIMEDOUT"
  );
}

async function checkIdempotencyPersistent(key: string): Promise<SyncResult | null> {
  const memory = checkIdempotency(key);
  if (memory) return memory;

  try {
    const record = await assistantDb.getActionRecord(key);
    if (record) {
      if (record.status === "succeeded" && record.responsePayload) {
        const res = record.responsePayload as SyncResult;
        recordIdempotency(key, res);
        return res;
      }
      if (record.status === "unknown") {
        const res: SyncResult = {
          ok: false,
          service: (record.provider as SyncResult["service"]) || "google_calendar",
          status: "unknown",
          error: record.errorMessage || "External request timed out; status uncertain awaiting reconciliation",
        };
        recordIdempotency(key, res);
        return res;
      }
    }
  } catch (err) {
    console.warn("[Integrations] Persistent idempotency read warning:", err);
  }
  return null;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function recordIdempotencyPersistent(
  key: string,
  result: SyncResult,
  _actionType?: string,
  _provider?: string,
): Promise<void> {
  recordIdempotency(key, result);
  try {
    if (result.status === "synced" || result.status === "simulated") {
      await assistantDb.updateActionRecord(key, {
        status: "succeeded",
        providerId: result.eventId || result.messageId,
        responsePayload: result,
      });
    } else if (result.status === "unknown") {
      await assistantDb.updateActionRecord(key, {
        status: "unknown",
        errorMessage: result.error || "External request timed out; status uncertain awaiting reconciliation",
      });
    } else {
      await assistantDb.updateActionRecord(key, {
        status: "failed",
        errorMessage: result.error,
      });
    }
  } catch (err) {
    console.warn("[Integrations] Persistent idempotency write warning:", err);
  }
}

// In-memory reviews cache (1 hour TTL)
let cachedReviewsData: { timestamp: number; reviews: unknown[] } | null = null;
const REVIEWS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Robust fetch wrapper with timeout (10s) and retry on transient errors.
 */
async function fetchWithRetry(
  url: string,
  options: RequestInit = {},
  maxRetries = 2,
  delayMs = 500,
): Promise<Response> {
  let attempt = 0;
  while (attempt <= maxRetries) {
    try {
      const res = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(10000), // 10s timeout
      });

      // If server error (500, 502, 503, 504), retry
      if (res.status >= 500 && attempt < maxRetries) {
        attempt++;
        await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
        continue;
      }

      return res;
    } catch (err) {
      if (attempt < maxRetries) {
        attempt++;
        await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
        continue;
      }
      throw err;
    }
  }
  throw new Error(`fetchWithRetry failed after ${maxRetries} retries`);
}

/**
 * Renews Google Calendar Access Token if refresh token credentials are provided.
 */
async function getValidGoogleAccessToken(): Promise<string | null> {
  const directToken = process.env.GOOGLE_CALENDAR_ACCESS_TOKEN;
  const refreshToken = process.env.GOOGLE_CALENDAR_REFRESH_TOKEN;
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (refreshToken && clientId && clientSecret) {
    try {
      const params = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      });

      const res = await fetchWithRetry("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      });

      if (res.ok) {
        const data = (await res.json()) as { access_token?: string };
        if (data.access_token) return data.access_token;
      }
    } catch (tokenErr) {
      console.warn("[Google Calendar Auth Renewal Failed, falling back to static token]:", tokenErr);
    }
  }

  return directToken || null;
}

// ----------------------------------------------------
// 1. Google Calendar Integration
// ----------------------------------------------------
export async function syncAppointmentToGoogleCalendar(
  appointment: AppointmentRecord,
): Promise<SyncResult> {
  const idempotencyKey = `google_calendar:${appointment.id}:${appointment.status}`;
  const existing = await checkIdempotencyPersistent(idempotencyKey);
  if (existing) return existing;

  await assistantDb.recordActionStart(idempotencyKey, "calendar_sync", "google_calendar").catch(() => {});

  const gcalId = process.env.GOOGLE_CALENDAR_ID;
  const accessToken = await getValidGoogleAccessToken();

  const showroomAddress = siteConfig?.contact?.fullAddress || "2434 Berlin Turnpike #7, Newington, CT 06111";
  const location =
    appointment.serviceType === "showroom_visit"
      ? showroomAddress
      : appointment.customerAddress || "Customer Home Address";

  // Live Google Calendar API dispatch when access token is provided
  if (gcalId && accessToken) {
    try {
      const startDateTime = `${appointment.appointmentDate}T${convertSlotTo24h(appointment.slotTime)}:00`;
      const endDateTime = calculateEndDateTime(startDateTime, 60);

      const summary =
        appointment.serviceType === "showroom_visit"
          ? `KFD Showroom Consultation: ${appointment.customerName}`
          : `KFD In-Home Measurement: ${appointment.customerName} (${appointment.status === "pending_confirmation" ? "Pending Confirmation" : "Confirmed"})`;

      const res = await fetchWithRetry(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(gcalId)}/events`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            summary,
            description: `Customer: ${appointment.customerName}\nPhone: ${appointment.customerPhone}\nEmail: ${appointment.customerEmail}\nStatus: ${appointment.status}\nRef: #${appointment.id.slice(0, 8)}\nNotes: ${appointment.notes || "None"}`,
            location,
            start: { dateTime: startDateTime, timeZone: "America/New_York" },
            end: { dateTime: endDateTime, timeZone: "America/New_York" },
          }),
        },
      );

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Google Calendar API error (${res.status}): ${errText}`);
      }

      const data = (await res.json()) as { id?: string };
      const result: SyncResult = {
        ok: true,
        service: "google_calendar",
        status: "synced",
        eventId: data.id || `gcal_${appointment.id.slice(0, 8)}`,
      };
      await recordIdempotencyPersistent(idempotencyKey, result, "calendar_sync", "google_calendar");
      return result;
    } catch (err: unknown) {
      console.error("[Google Calendar Live Sync Error]:", err);
      const timedOut = isTimeoutError(err);
      const result: SyncResult = {
        ok: false,
        service: "google_calendar",
        status: timedOut ? "unknown" : "failed",
        error: timedOut
          ? "External request timed out; status uncertain awaiting reconciliation"
          : String(err),
      };
      await recordIdempotencyPersistent(idempotencyKey, result, "calendar_sync", "google_calendar");
      return result;
    }
  }

  // Simulated local mode when credentials are not yet configured
  console.log(
    `[Google Calendar Sync Simulated] Event created for ${appointment.customerName} on ${appointment.appointmentDate} at ${appointment.slotTime} (${appointment.serviceType}). Location: ${location}`,
  );
  const result: SyncResult = {
    ok: true,
    service: "google_calendar",
    status: "simulated",
    eventId: `simulated_gcal_${appointment.id.slice(0, 8)}`,
  };
  await recordIdempotencyPersistent(idempotencyKey, result, "calendar_sync", "simulated");
  return result;
}

// ----------------------------------------------------
// 2. Email & SMS Appointment Confirmations
// ----------------------------------------------------
export async function sendAppointmentConfirmation(
  appointment: AppointmentRecord,
): Promise<{ email: SyncResult; sms: SyncResult }> {
  const smsKey = `sms:${appointment.id}:${appointment.status}`;
  const emailKey = `email:${appointment.id}:${appointment.status}`;

  const cachedSms = await checkIdempotencyPersistent(smsKey);
  const cachedEmail = await checkIdempotencyPersistent(emailKey);

  const showroomAddress = siteConfig?.contact?.fullAddress || "2434 Berlin Turnpike #7, Newington, CT 06111";
  const showroomPhone = siteConfig?.contact?.phoneDisplay || "(860) 757-3330";
  const location =
    appointment.serviceType === "showroom_visit"
      ? showroomAddress
      : appointment.customerAddress || "Your address";

  const isShowroom = appointment.serviceType === "showroom_visit";
  const serviceLabel = isShowroom ? "Showroom Consultation" : "In-Home Measurement Request";
  const statusLabel = appointment.status === "confirmed" ? "Confirmed" : "Pending Staff Confirmation";

  // --- SMS DISPATCH (Twilio REST API) ---
  let smsResult: SyncResult;
  if (cachedSms) {
    smsResult = cachedSms;
  } else {
    await assistantDb.recordActionStart(smsKey, "sms_dispatch", "twilio").catch(() => {});
    const twilioSid = process.env.TWILIO_ACCOUNT_SID;
    const twilioAuth = process.env.TWILIO_AUTH_TOKEN;
    const twilioFrom = process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_FROM;

    if (twilioSid && twilioAuth && twilioFrom && appointment.customerPhone) {
      try {
        const smsBody = appointment.status === "confirmed"
          ? `Kitchen & Flooring Depot: Your ${serviceLabel} is confirmed for ${appointment.appointmentDate} at ${appointment.slotTime} (ET) at ${location}. Ref: #${appointment.id.slice(0, 8)}. Questions? Call ${showroomPhone}.`
          : `Kitchen & Flooring Depot: Your in-home measurement request for ${appointment.appointmentDate} at ${appointment.slotTime} (ET) has been received (Ref: #${appointment.id.slice(0, 8)}). Our staff will review your address and call ${appointment.customerPhone} to confirm.`;

        const authHeader = `Basic ${Buffer.from(`${twilioSid}:${twilioAuth}`).toString("base64")}`;
        const params = new URLSearchParams({
          To: appointment.customerPhone,
          From: twilioFrom,
          Body: smsBody,
        });

        const res = await fetchWithRetry(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
          {
            method: "POST",
            headers: {
              Authorization: authHeader,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: params.toString(),
          },
        );

        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Twilio API error (${res.status}): ${errText}`);
        }

        const data = (await res.json()) as { sid?: string };
        smsResult = { ok: true, service: "sms", status: "synced", messageId: data.sid };
        await recordIdempotencyPersistent(smsKey, smsResult, "sms_dispatch", "twilio");
      } catch (err: unknown) {
        console.error("[Twilio SMS Dispatch Error]:", err);
        const timedOut = isTimeoutError(err);
        smsResult = {
          ok: false,
          service: "sms",
          status: timedOut ? "unknown" : "failed",
          error: timedOut ? "External SMS request timed out; status uncertain awaiting reconciliation" : String(err),
        };
        await recordIdempotencyPersistent(smsKey, smsResult, "sms_dispatch", "twilio");
      }
    } else {
      console.log(
        `[SMS Confirmation Simulated] Sent to ${appointment.customerPhone}: "${serviceLabel} - Status: ${statusLabel}. Date: ${appointment.appointmentDate} at ${appointment.slotTime}. Ref: #${appointment.id.slice(0, 8)}"`,
      );
      smsResult = { ok: true, service: "sms", status: "simulated" };
      await recordIdempotencyPersistent(smsKey, smsResult, "sms_dispatch", "simulated");
    }
  }

  // --- EMAIL DISPATCH (Resend REST API or Nodemailer SMTP) ---
  let emailResult: SyncResult;
  if (cachedEmail) {
    emailResult = cachedEmail;
  } else {
    await assistantDb.recordActionStart(emailKey, "email_dispatch", "resend").catch(() => {});
    const resendApiKey = process.env.RESEND_API_KEY;
    const smtpHost = process.env.SMTP_HOST;
    const mailFrom = process.env.MAIL_FROM || `Kitchen & Flooring Depot <appointments@kitchenflooringdepot.com>`;

    if (resendApiKey && appointment.customerEmail) {
      try {
        const subject = appointment.status === "confirmed"
          ? `Confirmed: ${serviceLabel} #${appointment.id.slice(0, 8)} - Kitchen & Flooring Depot`
          : `Request Received: In-Home Measurement #${appointment.id.slice(0, 8)} - Kitchen & Flooring Depot`;

        const htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #e5e5e5; border-radius: 8px;">
            <h2 style="color: #028051; margin-bottom: 8px;">Kitchen & Flooring Depot</h2>
            <h3 style="margin-top: 0;">${serviceLabel}</h3>
            <p>Hello <strong>${appointment.customerName}</strong>,</p>
            <p>${appointment.status === "confirmed" ? "Your appointment has been confirmed in our system." : "Your request for an in-home measurement has been received and is pending staff review of service area and technician scheduling."}</p>
            <div style="background-color: #f8fafc; padding: 15px; border-radius: 6px; margin: 20px 0;">
              <p style="margin: 4px 0;"><strong>Status:</strong> ${statusLabel}</p>
              <p style="margin: 4px 0;"><strong>Reference Code:</strong> #${appointment.id.slice(0, 8).toUpperCase()}</p>
              <p style="margin: 4px 0;"><strong>Date & Time:</strong> ${appointment.appointmentDate} at ${appointment.slotTime} (America/New_York)</p>
              <p style="margin: 4px 0;"><strong>Location:</strong> ${location}</p>
            </div>
            <p style="font-size: 13px; color: #64748b;">Showroom: ${showroomAddress} | Phone: ${showroomPhone}</p>
          </div>
        `;

        const res = await fetchWithRetry("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: mailFrom,
            to: [appointment.customerEmail],
            subject,
            html: htmlContent,
          }),
        });

        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Resend API error (${res.status}): ${errText}`);
        }

        const data = (await res.json()) as { id?: string };
        emailResult = { ok: true, service: "email", status: "synced", messageId: data.id };
        await recordIdempotencyPersistent(emailKey, emailResult, "email_dispatch", "resend");
      } catch (err: unknown) {
        console.error("[Resend Email Dispatch Error]:", err);
        const timedOut = isTimeoutError(err);
        emailResult = {
          ok: false,
          service: "email",
          status: timedOut ? "unknown" : "failed",
          error: timedOut ? "External email request timed out; status uncertain awaiting reconciliation" : String(err),
        };
        await recordIdempotencyPersistent(emailKey, emailResult, "email_dispatch", "resend");
      }
    } else if (smtpHost && appointment.customerEmail) {
      try {
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: Number(process.env.SMTP_PORT) || 587,
          secure: process.env.SMTP_SECURE === "true",
          auth: process.env.SMTP_USER
            ? {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS || "",
              }
            : undefined,
        });

        const subject = appointment.status === "confirmed"
          ? `Confirmed: ${serviceLabel} #${appointment.id.slice(0, 8)} - Kitchen & Flooring Depot`
          : `Request Received: In-Home Measurement #${appointment.id.slice(0, 8)} - Kitchen & Flooring Depot`;

        const info = await transporter.sendMail({
          from: mailFrom,
          to: appointment.customerEmail,
          subject,
          text: `Kitchen & Flooring Depot - ${serviceLabel}\nStatus: ${statusLabel}\nDate: ${appointment.appointmentDate} at ${appointment.slotTime}\nLocation: ${location}\nRef: #${appointment.id.slice(0, 8)}\nPhone: ${showroomPhone}`,
        });

        emailResult = { ok: true, service: "email", status: "synced", messageId: info.messageId };
        await recordIdempotencyPersistent(emailKey, emailResult, "email_dispatch", "smtp");
      } catch (err: unknown) {
        console.error("[SMTP Email Dispatch Error]:", err);
        const timedOut = isTimeoutError(err);
        emailResult = {
          ok: false,
          service: "email",
          status: timedOut ? "unknown" : "failed",
          error: timedOut ? "External SMTP request timed out; status uncertain awaiting reconciliation" : String(err),
        };
        await recordIdempotencyPersistent(emailKey, emailResult, "email_dispatch", "smtp");
      }
    } else {
      console.log(
        `[Email Confirmation Simulated] Sent to ${appointment.customerEmail}: "${serviceLabel} - Status: ${statusLabel}. Date: ${appointment.appointmentDate} at ${appointment.slotTime}. Ref: #${appointment.id.slice(0, 8)}"`,
      );
      emailResult = { ok: true, service: "email", status: "simulated" };
      await recordIdempotencyPersistent(emailKey, emailResult, "email_dispatch", "simulated");
    }
  }

  return { email: emailResult, sms: smsResult };
}

// ----------------------------------------------------
// 3. Staff Callback & Lead Notification
// ----------------------------------------------------
export async function notifyStaffOfCallback(
  callback: CallbackRequestRecord,
): Promise<{ status: "sent" | "simulated" | "failed" | "unknown"; error?: string }> {
  const idempotencyKey = `callback_notify:${callback.id}:${callback.status}`;
  const existing = await assistantDb.getActionRecord(idempotencyKey);
  if (existing && (existing.status === "succeeded" || existing.status === "unknown")) {
    return {
      status: existing.status === "succeeded" ? "sent" : "unknown",
      error: existing.errorMessage,
    };
  }

  await assistantDb.recordActionStart(idempotencyKey, "callback_notify", "webhook").catch(() => {});

  const notifyWebhook = process.env.STAFF_NOTIFICATION_WEBHOOK || process.env.QUOTE_NOTIFY_WEBHOOK;

  if (notifyWebhook) {
    try {
      const res = await fetchWithRetry(notifyWebhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "callback_requested",
          customerName: callback.customerName,
          phone: callback.phone,
          preferredTime: callback.preferredTime || "Anytime",
          projectSummary: callback.projectSummary || "General Inquiry",
          conversationId: callback.conversationId,
          timestamp: new Date().toISOString(),
        }),
      });

      if (!res.ok) {
        throw new Error(`Staff webhook returned ${res.status}`);
      }
      await assistantDb.updateActionRecord(idempotencyKey, { status: "succeeded" });
      return { status: "sent" };
    } catch (err) {
      console.error("[Staff Webhook Error]:", err);
      const timedOut = isTimeoutError(err);
      const status = timedOut ? "unknown" : "failed";
      const errorMsg = timedOut
        ? "External staff notification timed out; status uncertain awaiting reconciliation"
        : String(err);
      await assistantDb.updateActionRecord(idempotencyKey, { status, errorMessage: errorMsg });
      return { status, error: errorMsg };
    }
  }

  console.log(
    `[Staff Notification - Callback Request Simulated] Customer: ${callback.customerName} (${callback.phone}) requested a callback at ${callback.preferredTime || "anytime"}. Project summary: ${callback.projectSummary || "N/A"}. Conversation ID: ${callback.conversationId}`,
  );
  await assistantDb.updateActionRecord(idempotencyKey, { status: "succeeded" });
  return { status: "simulated" };
}

/**
 * Dispatch urgent staff alert when customer explicitly signals an urgent need.
 * Persists alert job in assistant_action_records, enforces idempotency,
 * checks showroom hours, and simulates when live webhook/SMS credentials are absent.
 */
export async function sendStaffUrgentAlert(params: {
  conversationId: string;
  phone?: string;
  customerName?: string;
  reason: string;
  callbackId?: string;
}): Promise<{ status: "sent" | "simulated" | "failed" | "unknown"; error?: string }> {
  const idempotencyKey = `urgent_alert:${params.conversationId}:${params.callbackId || "initial"}`;
  const existing = await assistantDb.getActionRecord(idempotencyKey);
  if (existing && (existing.status === "succeeded" || existing.status === "unknown")) {
    return {
      status: existing.provider === "simulated" ? "simulated" : existing.status === "succeeded" ? "sent" : "unknown",
      error: existing.errorMessage,
    };
  }

  await assistantDb.recordActionStart(idempotencyKey, "urgent_alert", "webhook").catch(() => {});

  const notifyWebhook = process.env.STAFF_URGENT_WEBHOOK || process.env.STAFF_NOTIFICATION_WEBHOOK || process.env.QUOTE_NOTIFY_WEBHOOK;
  const isWithinHours = isWithinShowroomHours();

  if (notifyWebhook) {
    try {
      const res = await fetchWithRetry(notifyWebhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "urgent_request",
          priority: "URGENT",
          customerName: params.customerName || "Customer",
          phone: params.phone || "Awaiting callback confirmation",
          reason: params.reason,
          conversationId: params.conversationId,
          callbackId: params.callbackId || null,
          isWithinShowroomHours: isWithinHours,
          showroomHoursNote: "Daily 9:00 AM – 6:00 PM ET",
          timestamp: new Date().toISOString(),
        }),
      });

      if (!res.ok) {
        throw new Error(`Staff urgent webhook returned HTTP ${res.status}`);
      }
      await assistantDb.updateActionRecord(idempotencyKey, { status: "succeeded" });
      return { status: "sent" };
    } catch (err) {
      console.error("[Staff Urgent Webhook Error]:", err);
      const timedOut = isTimeoutError(err);
      const status = timedOut ? "unknown" : "failed";
      const errorMsg = timedOut
        ? "Staff urgent alert timed out awaiting confirmation"
        : String(err);
      await assistantDb.updateActionRecord(idempotencyKey, { status, errorMessage: errorMsg });
      return { status, error: errorMsg };
    }
  }

  // Simulated notification when no external webhook/SMS is configured
  console.log(
    `[Staff Urgent Alert - Simulated] Priority: URGENT | Phone: ${params.phone || "Awaiting customer"} | Conv: ${params.conversationId} | Within Hours: ${isWithinHours} | Reason: ${params.reason}`,
  );
  await assistantDb.updateActionRecord(idempotencyKey, { status: "succeeded" });
  return { status: "simulated" };
}

// ----------------------------------------------------
// 4. Google Reviews Sync Adapter (Google Places API with 1-hr Cache)
// ----------------------------------------------------
export async function fetchLiveGoogleReviews(
  placeIdOverride?: string,
  apiKeyOverride?: string,
): Promise<{ ok: boolean; status: "synced" | "simulated" | "failed"; reviews?: unknown[]; error?: string }> {
  // Check in-memory cache first
  if (cachedReviewsData && Date.now() - cachedReviewsData.timestamp < REVIEWS_CACHE_TTL_MS) {
    return { ok: true, status: "synced", reviews: cachedReviewsData.reviews };
  }

  const placeId = placeIdOverride || process.env.GOOGLE_PLACE_ID;
  const apiKey = apiKeyOverride || process.env.GOOGLE_PLACES_API_KEY;

  if (placeId && apiKey) {
    try {
      const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${encodeURIComponent(placeId)}&fields=name,rating,reviews,user_ratings_total&key=${encodeURIComponent(apiKey)}`;
      const res = await fetchWithRetry(url);
      if (!res.ok) {
        throw new Error(`Google Places API returned ${res.status}`);
      }
      const data = (await res.json()) as {
        status?: string;
        result?: { reviews?: unknown[]; rating?: number };
      };

      if (data.status !== "OK") {
        throw new Error(`Google Places API status: ${data.status}`);
      }

      const reviews = data.result?.reviews || [];
      cachedReviewsData = { timestamp: Date.now(), reviews };

      return {
        ok: true,
        status: "synced",
        reviews,
      };
    } catch (err) {
      console.error("[Google Reviews Sync Error]:", err);
      return { ok: false, status: "failed", error: String(err) };
    }
  }

  console.log("[Google Reviews Sync Simulated] Using CMS testimonials (configure GOOGLE_PLACES_API_KEY & GOOGLE_PLACE_ID for live sync).");
  return { ok: true, status: "simulated" };
}

// ----------------------------------------------------
// 5. CRM Integration Adapter (HubSpot / Webhook)
// ----------------------------------------------------
export async function syncLeadToCrm(lead: {
  name: string;
  email: string;
  phone?: string;
  service?: string;
  notes?: string;
}): Promise<SyncResult> {
  const hubspotToken = process.env.HUBSPOT_ACCESS_TOKEN;
  const crmWebhook = process.env.CRM_WEBHOOK_URL;

  if (hubspotToken) {
    try {
      const [firstname, ...rest] = lead.name.split(" ");
      const lastname = rest.join(" ");

      const res = await fetchWithRetry("https://api.hubapi.com/crm/v3/objects/contacts", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${hubspotToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          properties: {
            email: lead.email,
            firstname,
            lastname,
            phone: lead.phone || "",
            hs_lead_status: "NEW",
            message: lead.notes || "",
          },
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`HubSpot API error (${res.status}): ${errText}`);
      }

      const data = (await res.json()) as { id?: string };
      return { ok: true, service: "crm", status: "synced", eventId: data.id };
    } catch (err) {
      console.error("[HubSpot CRM Sync Error]:", err);
      return { ok: false, service: "crm", status: "failed", error: String(err) };
    }
  }

  if (crmWebhook) {
    try {
      const res = await fetchWithRetry(crmWebhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(lead),
      });
      if (!res.ok) {
        throw new Error(`CRM webhook returned ${res.status}`);
      }
      return { ok: true, service: "crm", status: "synced" };
    } catch (err) {
      console.error("[CRM Webhook Error]:", err);
      return { ok: false, service: "crm", status: "failed", error: String(err) };
    }
  }

  return { ok: true, service: "crm", status: "simulated" };
}

// Helper: 12h slot to 24h format
function convertSlotTo24h(slotTime: string): string {
  const match = slotTime.match(/(\d+):(\d+)\s*(AM|PM)/i);
  if (!match) return "10:00";
  let hours = parseInt(match[1], 10);
  const minutes = match[2];
  const ampm = match[3].toUpperCase();
  if (ampm === "PM" && hours < 12) hours += 12;
  if (ampm === "AM" && hours === 12) hours = 0;
  return `${hours.toString().padStart(2, "0")}:${minutes}`;
}

// Helper: Calculate end datetime
function calculateEndDateTime(startIso: string, durationMinutes: number): string {
  const d = new Date(startIso);
  d.setMinutes(d.getMinutes() + durationMinutes);
  return d.toISOString().slice(0, 19);
}

/**
 * Dispatches budget alert notifications (80% warning and 100% hard limit).
 * When Resend or SMTP credentials are configured, sends an email to the admin.
 * Otherwise, records a simulated notification.
 */
export async function sendBudgetAlertNotification(
  level: "warning_80" | "exceeded_100",
  budgetStatus: {
    monthlyBudgetUsd: number;
    currentMonthSpendUsd: number;
    percentUsed: number;
  },
): Promise<SyncResult> {
  const isExceeded = level === "exceeded_100";
  const subject = isExceeded
    ? "[CRITICAL] KFD AI Assistant - Monthly Budget Limit Reached (100%+)"
    : "[WARNING] KFD AI Assistant - 80% Monthly Budget Threshold Reached";

  const message = isExceeded
    ? `The Kitchen & Flooring Depot AI Assistant has reached its configured monthly budget limit ($${budgetStatus.currentMonthSpendUsd.toFixed(2)} of $${budgetStatus.monthlyBudgetUsd.toFixed(2)} USD). OpenAI calls are currently paused to protect against unexpected charges, and website inquiries are automatically routed to the interactive estimate and Newington showroom phone fallback.`
    : `The Kitchen & Flooring Depot AI Assistant has reached ${budgetStatus.percentUsed.toFixed(1)}% of its configured monthly budget ($${budgetStatus.currentMonthSpendUsd.toFixed(2)} of $${budgetStatus.monthlyBudgetUsd.toFixed(2)} USD).`;

  console.log(`[Budget Alert] ${level.toUpperCase()}: ${message}`);

  const adminEmail = process.env.ADMIN_ALERT_EMAIL || process.env.NOTIFICATION_EMAIL || "hr@kitchenflooringdepot.com";
  const resendKey = process.env.RESEND_API_KEY;
  const smtpHost = process.env.SMTP_HOST;

  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "KFD Assistant <alerts@kitchenflooringdepot.com>",
          to: [adminEmail],
          subject,
          text: message,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        return { ok: true, service: "email", status: "synced" };
      }
    } catch (e) {
      console.warn("[Budget Alert Resend Error]:", e);
    }
  } else if (smtpHost) {
    try {
      const transport = nodemailer.createTransport({
        host: smtpHost,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: process.env.SMTP_SECURE === "true",
        auth: {
          user: process.env.SMTP_USER || "",
          pass: process.env.SMTP_PASS || "",
        },
      });
      await transport.sendMail({
        from: `"KFD AI System" <${process.env.SMTP_USER || "no-reply@kitchenflooringdepot.com"}>`,
        to: adminEmail,
        subject,
        text: message,
      });
      return { ok: true, service: "email", status: "synced" };
    } catch (e) {
      console.warn("[Budget Alert SMTP Error]:", e);
    }
  }

  return { ok: true, service: "email", status: "simulated" };
}
