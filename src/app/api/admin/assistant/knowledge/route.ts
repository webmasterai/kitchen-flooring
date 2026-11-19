import { NextResponse } from "next/server";
import { assistantDb } from "@/lib/assistant/db";
import { reindexPublishedContent, retryModuleSync, getModuleSyncStatuses } from "@/lib/assistant/rag/indexer";
import { searchKnowledge } from "@/lib/assistant/rag/retrieval";
import { getCurrentSession } from "@/lib/cms-auth";

export const runtime = "nodejs";

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const stats = await assistantDb.getKnowledgeIndexStats();
    const moduleStatuses = await getModuleSyncStatuses();
    return NextResponse.json({ ok: true, stats, moduleStatuses });
  } catch (err: unknown) {
    console.error("[Admin Knowledge GET Error]:", err);
    return NextResponse.json({ ok: false, error: "Failed to retrieve knowledge stats: " + String(err) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));

    if (body.action === "preview" && body.query) {
      const retrieval = await searchKnowledge(String(body.query), 5);
      return NextResponse.json({
        ok: true,
        query: body.query,
        chunks: retrieval.chunks,
        isSufficient: retrieval.isSufficient,
      });
    }
    if (body.action === "retry" && body.modulePath) {
      const retryResult = await retryModuleSync(body.modulePath);
      const stats = await assistantDb.getKnowledgeIndexStats();
      const moduleStatuses = await getModuleSyncStatuses();
      return NextResponse.json({
        ok: retryResult.ok,
        message: retryResult.ok
          ? `Module ${body.modulePath} re-indexed successfully.`
          : `Module ${body.modulePath} retry failed: ${retryResult.error}`,
        retryResult,
        stats,
        moduleStatuses,
      });
    }

    const reindexResult = await reindexPublishedContent();
    const stats = await assistantDb.getKnowledgeIndexStats();
    const moduleStatuses = await getModuleSyncStatuses();
    return NextResponse.json({
      ok: true,
      message: "Knowledge base re-indexed successfully from published CMS content.",
      reindexResult,
      stats,
      moduleStatuses,
    });
  } catch (err: unknown) {
    console.error("[Admin Knowledge POST Reindex Error]:", err);
    return NextResponse.json({ ok: false, error: "Re-indexing failed: " + String(err) }, { status: 500 });
  }
}

