import { NextResponse } from "next/server";
import { assistantDb, StorageUnavailableError } from "@/lib/assistant/db";
import { getCurrentSession } from "@/lib/cms-auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const url = new URL(request.url);
    const period = url.searchParams.get("period") || "all";
    const includeTestData = url.searchParams.get("includeTestData") === "true";

    const analytics = await assistantDb.getAnalytics({ period, includeTestData });
    const budgetStatus = await assistantDb.getBudgetStatus();
    const recentUsage = await assistantDb.getRecentUsageRecords(20);

    return NextResponse.json({
      ok: true,
      analytics,
      budgetStatus,
      recentUsage,
      documentation: {
        conversionDefinition:
          "Conversion Rate = (Unique Converted Conversations in Window / Total Eligible Conversations in Window) * 100%. A conversation is counted as 'Converted' when the customer successfully submits a Quote Enquiry, requests a Staff Callback, or confirms a Showroom/In-Home Appointment. Each conversation is counted at most once in the numerator even if multiple actions occurred. Cancelled or rejected requests are strictly excluded.",
        leadsDefinition:
          "Total Leads is the sum of all submitted Quote Enquiries, Staff Callback Requests, and non-cancelled Showroom/In-Home Measurement Appointments.",
      },
    });
  } catch (err: unknown) {
    if (err instanceof StorageUnavailableError || (err instanceof Error && err.name === "StorageUnavailableError")) {
      return NextResponse.json(
        { ok: false, error: "Database storage is temporarily unreachable.", storageUnavailable: true },
        { status: 503 }
      );
    }
    console.error("[Admin Analytics GET Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to load analytics." }, { status: 500 });
  }
}

