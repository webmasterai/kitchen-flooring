import { NextResponse } from "next/server";
import { assistantDb, StorageUnavailableError } from "@/lib/assistant/db";
import { getCurrentSession } from "@/lib/cms-auth";

export const runtime = "nodejs";

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const settings = await assistantDb.getAssistantSettings();
    const budgetStatus = await assistantDb.getBudgetStatus();

    // Masked readiness checklist - NEVER expose secret tokens or connection strings
    const readiness = {
      llmProviders: {
        openai: { configured: !!process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL || "gpt-4o-mini" },
        gemini: { configured: !!process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || "gemini-1.5-flash" },
        anthropic: { configured: !!process.env.ANTHROPIC_API_KEY, model: process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-20241022" },
      },
      integrations: {
        googleCalendar: {
          configured: !!(process.env.GOOGLE_CALENDAR_ID && (process.env.GOOGLE_CALENDAR_ACCESS_TOKEN || process.env.GOOGLE_CALENDAR_REFRESH_TOKEN)),
          mode: (process.env.GOOGLE_CALENDAR_ID && (process.env.GOOGLE_CALENDAR_ACCESS_TOKEN || process.env.GOOGLE_CALENDAR_REFRESH_TOKEN)) ? "live" : "simulated",
          note: "Requires GOOGLE_CALENDAR_ID and access/refresh token in .env.local",
        },
        twilioSms: {
          configured: !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && (process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_FROM)),
          mode: (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) ? "live" : "simulated",
          note: "Requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER in .env.local",
        },
        emailConfirmations: {
          configured: !!(process.env.RESEND_API_KEY || process.env.SMTP_HOST),
          adapter: process.env.RESEND_API_KEY ? "Resend REST API" : (process.env.SMTP_HOST ? "Nodemailer SMTP" : "Simulated Local"),
          mode: (process.env.RESEND_API_KEY || process.env.SMTP_HOST) ? "live" : "simulated",
          note: "Requires RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS in .env.local",
        },
        googleReviews: {
          configured: !!(process.env.GOOGLE_PLACES_API_KEY && process.env.GOOGLE_PLACE_ID),
          mode: (process.env.GOOGLE_PLACES_API_KEY && process.env.GOOGLE_PLACE_ID) ? "live" : "simulated",
          note: "Requires GOOGLE_PLACES_API_KEY and GOOGLE_PLACE_ID in .env.local",
        },
        crmDispatch: {
          configured: !!(process.env.HUBSPOT_ACCESS_TOKEN || process.env.CRM_WEBHOOK_URL),
          adapter: process.env.HUBSPOT_ACCESS_TOKEN ? "HubSpot REST API" : (process.env.CRM_WEBHOOK_URL ? "CRM Webhook" : "Optional / Disabled"),
          mode: (process.env.HUBSPOT_ACCESS_TOKEN || process.env.CRM_WEBHOOK_URL) ? "live" : "simulated",
          note: "Optional. Requires HUBSPOT_ACCESS_TOKEN or CRM_WEBHOOK_URL",
        },
      },
    };

    return NextResponse.json({
      ok: true,
      settings,
      budgetStatus,
      readiness,
    });
  } catch (err: unknown) {
    if (err instanceof StorageUnavailableError || (err instanceof Error && err.name === "StorageUnavailableError")) {
      return NextResponse.json(
        { ok: false, error: "Database storage is temporarily unreachable.", storageUnavailable: true },
        { status: 503 }
      );
    }
    console.error("[Admin Settings GET Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to retrieve settings: " + String(err) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();

    // Check if this is a budget/enablement update
    if (typeof body.monthlyBudgetUsd === "number" || typeof body.enabled === "boolean") {
      await assistantDb.updateBudgetSettings({
        monthlyBudgetUsd: typeof body.monthlyBudgetUsd === "number" ? body.monthlyBudgetUsd : undefined,
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      });
      const updated = await assistantDb.getBudgetStatus();
      return NextResponse.json({ ok: true, message: "Budget settings updated successfully.", budgetStatus: updated });
    }

    const { key, value } = body;

    if (!key || value === undefined) {
      return NextResponse.json({ ok: false, error: "Key and value or budget settings are required." }, { status: 400 });
    }

    if (key === "monthlyBudgetUsd") {
      const num = Number(value);
      if (isNaN(num) || num < 0) {
        return NextResponse.json({ ok: false, error: "Invalid monthly budget amount." }, { status: 400 });
      }
      await assistantDb.updateBudgetSettings({ monthlyBudgetUsd: num });
      const updated = await assistantDb.getBudgetStatus();
      return NextResponse.json({ ok: true, message: "Monthly budget updated successfully.", budgetStatus: updated });
    }

    if (key === "enabled" || key === "aiEnabled") {
      await assistantDb.updateBudgetSettings({ enabled: Boolean(value) });
      const updated = await assistantDb.getBudgetStatus();
      return NextResponse.json({ ok: true, message: "Assistant enablement updated successfully.", budgetStatus: updated });
    }

    // Prohibit storing API keys or secrets via this public setting endpoint
    if (/key|secret|token|password/i.test(key)) {
      return NextResponse.json(
        { ok: false, error: "API keys and secrets must only be configured in .env.local for server security." },
        { status: 400 },
      );
    }

    await assistantDb.updateAssistantSetting(key, value);
    return NextResponse.json({ ok: true, message: `Setting '${key}' updated successfully.` });
  } catch (err: unknown) {
    if (err instanceof StorageUnavailableError || (err instanceof Error && err.name === "StorageUnavailableError")) {
      return NextResponse.json(
        { ok: false, error: "Database storage is temporarily unreachable.", storageUnavailable: true },
        { status: 503 }
      );
    }
    console.error("[Admin Settings POST Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to update setting: " + String(err) }, { status: 500 });
  }
}

