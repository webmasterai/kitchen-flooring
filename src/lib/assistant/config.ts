import { siteConfig } from "@/lib/content";

/**
 * Server and client configuration for AI Sales Assistant (Phase 1).
 * Credentials (API Keys) are kept strictly server-side and never exposed to the client.
 */

export const assistantConfig = {
  // Widget visibility default (keep disabled by default until explicitly enabled)
  get isEnabled(): boolean {
    const envVal = process.env.NEXT_PUBLIC_AI_ASSISTANT_ENABLED || process.env.AI_ASSISTANT_ENABLED;
    return envVal === "true" || envVal === "1";
  },

  // LLM Provider: 'mock' (default) | 'openai' | 'gemini' | 'anthropic'
  get provider(): "mock" | "openai" | "gemini" | "anthropic" {
    const p = (process.env.AI_ASSISTANT_PROVIDER || "mock").toLowerCase();
    if (["openai", "gemini", "anthropic"].includes(p)) {
      return p as "openai" | "gemini" | "anthropic";
    }
    return "mock";
  },

  // Client's server-side API key when supplied in Phase 2
  get apiKey(): string {
    return process.env.AI_ASSISTANT_API_KEY || process.env.OPENAI_API_KEY || "";
  },

  // Optional model override
  get model(): string {
    return process.env.AI_ASSISTANT_MODEL || "";
  },

  // Configurable monthly spending budget ceiling (USD)
  get defaultMonthlyBudgetUsd(): number {
    const val = Number(process.env.AI_MONTHLY_BUDGET_USD);
    return !isNaN(val) && val > 0 ? val : 25.0;
  },

  // Maximum characters allowed per chat question (rate limiting & safety)
  maxQueryLength: 500,

  // Rate limiting (max 30 in production, 200 in development/testing per 10 minutes per IP)
  rateLimitWindowMs: 10 * 60 * 1000,
  get rateLimitMaxRequests(): number {
    return process.env.NODE_ENV === "production" ? 30 : 200;
  },
  // Service Area configuration for In-Home Measurements
  serviceArea: {
    primaryRegion: "Central Connecticut & Greater Hartford",
    allowedStates: ["CT", "CONNECTICUT"],
    primaryCounties: ["Hartford County", "Tolland County", "Middlesex County"],
    get publishedShowroomAddress(): string {
      return siteConfig?.contact?.fullAddress || "2434 Berlin Turnpike #7, Newington, CT 06111";
    },
    get showroomPhone(): string {
      return siteConfig?.contact?.phoneDisplay || "(860) 757-3330";
    },
  },

  // Urgent triggers for priority human intervention & alerts
  urgentTriggers: [
    "urgent",
    "call me now",
    "call me immediately",
    "i need a staff member",
    "speak to a human now",
    "talk to a human now",
    "need human now",
    "emergency",
    "talk to someone right now",
    "have someone call me",
    "need staff",
    "talk to a specialist now",
  ],

  // Newington showroom working hours
  showroomHours: {
    openHourET: 9, // 9:00 AM
    closeHourET: 18, // 6:00 PM (18:00)
    timeZone: "America/New_York",
    display: "Daily 9:00 AM – 6:00 PM ET",
  },
};

/**
 * Normalized click-to-call link derived dynamically from CMS contact settings.
 * Standardizes label to "Call Showroom Directly: (860) 757-3330" and destination to "tel:+18607573330".
 */
export function getShowroomCallLink() {
  const display = siteConfig?.contact?.phoneDisplay || "(860) 757-3330";
  const rawTel = siteConfig?.contact?.phoneTel || "+18607573330";
  const digits = rawTel.replace(/\D/g, "");
  const normalizedTel = digits.startsWith("1") ? `tel:+${digits}` : `tel:+1${digits}`;
  return {
    label: `Call Showroom Directly: ${display}`,
    shortLabel: `Call: ${display}`,
    display,
    href: normalizedTel,
  };
}

/**
 * Checks whether current wall-clock time in Newington, CT (America/New_York)
 * is within published showroom hours (daily 9:00 AM – 6:00 PM ET).
 */
export function isWithinShowroomHours(date: Date = new Date()): boolean {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "numeric",
      minute: "numeric",
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const hour = parseInt(parts.find((p) => p.type === "hour")?.value || "0", 10);
    const minute = parseInt(parts.find((p) => p.type === "minute")?.value || "0", 10);
    const totalMinutes = hour * 60 + minute;
    // 9:00 AM = 540 min; 6:00 PM = 18 * 60 = 1080 min
    return totalMinutes >= 540 && totalMinutes < 1080;
  } catch {
    // Default safe fallback
    const hourUtc = date.getUTCHours();
    // ET is UTC-4 or UTC-5. 9am-6pm ET is approx 13:00-23:00 UTC
    return hourUtc >= 13 && hourUtc < 23;
  }
}

/**
 * Checks whether a user message matches configured urgent trigger rules.
 */
export function matchesUrgentTrigger(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  return assistantConfig.urgentTriggers.some((trigger) => lower.includes(trigger.toLowerCase()));
}

/**
 * Extract phone number from text string if present.
 */
export function extractPhoneNumber(text: string): string | null {
  if (!text) return null;
  const match = text.match(/(?:\+?1\s*[-.]?\s*)?(?:\(\s*(\d{3})\s*\)|\b(\d{3})\b)\s*[-.]?\s*(\d{3})\s*[-.]?\s*(\d{4})\b/);
  if (!match) return null;
  const area = match[1] || match[2];
  const mid = match[3];
  const last = match[4];
  return `(${area}) ${mid}-${last}`;
}

