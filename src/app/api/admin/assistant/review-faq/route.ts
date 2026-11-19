import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import { getCurrentSession } from "@/lib/cms-auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || undefined;
    const faqs = await assistantDb.listReviewedFaqs(status);

    return NextResponse.json({ ok: true, faqs });
  } catch (err: unknown) {
    console.error("[Admin Review FAQ GET Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to list reviewed FAQs." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { conversationId, question, answer, category, status } = body;

    if (!question || !answer) {
      return NextResponse.json({ ok: false, error: "Question and Answer are required." }, { status: 400 });
    }

    const faq = await assistantDb.createReviewedFaq({
      conversationId: conversationId || undefined,
      question: question.trim(),
      answer: answer.trim(),
      category: category ? category.trim() : "general",
      status: status || "pending",
      reviewedBy: session.name,
      reviewedAt: new Date().toISOString(),
    });

    return NextResponse.json({ ok: true, faq });
  } catch (err: unknown) {
    console.error("[Admin Review FAQ POST Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to create reviewed FAQ." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { id, status, question, answer, category } = body;

    if (!id) {
      return NextResponse.json({ ok: false, error: "Missing FAQ ID." }, { status: 400 });
    }

    await assistantDb.updateReviewedFaq(id, {
      status,
      question,
      answer,
      category,
      reviewedBy: session.name,
      reviewedAt: new Date().toISOString(),
    });

    return NextResponse.json({ ok: true, message: "Reviewed FAQ updated successfully." });
  } catch (err: unknown) {
    console.error("[Admin Review FAQ PATCH Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to update reviewed FAQ." }, { status: 500 });
  }
}

