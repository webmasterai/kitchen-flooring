import { readFile } from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { Pool } from "pg";
import type { KnowledgeChunk, RetrievalResult } from "./types";
import { reindexPublishedContent } from "./indexer";

const FALLBACK_FILE_PATH = path.join(process.cwd(), "data", "knowledge-chunks.json");

function getPgPool(): Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return new Pool({
    connectionString: url,
    connectionTimeoutMillis: 2500,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });
}

/**
 * Searches published knowledge chunks using PostgreSQL full-text search (tsvector).
 * Falls back to in-memory/file token ranking when database is unavailable.
 */
export async function searchKnowledge(
  query: string,
  limit = 4,
): Promise<RetrievalResult> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { query, chunks: [], sources: [], isSufficient: false };
  }

  const pool = getPgPool();
  if (pool) {
    try {
      // 1. Extract significant non-stopword tokens for weighted ranking
      const STOPWORDS = new Set([
        "and", "the", "for", "with", "this", "that", "are", "you", "your", "can",
        "have", "our", "all", "from", "what", "which", "how", "does", "they", "will", "would", "about"
      ]);
      const terms = cleanQuery
        .replace(/[^\w\s]/g, " ")
        .trim()
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOPWORDS.has(w.toLowerCase()));

      if (terms.length > 0) {
        const orTsQuery = terms.join(" | ");
        const sql = `
          SELECT id, source_id as "sourceId", source_type as "sourceType", title, url_path as "urlPath",
                 chunk_index as "chunkIndex", content, content_hash as "contentHash", revision,
                 ts_rank_cd(tsv, to_tsquery('english', $1)) as score
          FROM assistant_knowledge_chunks
          WHERE tsv @@ to_tsquery('english', $1)
            AND source_id NOT IN (
              SELECT module_path FROM assistant_module_sync_status WHERE status IN ('failed', 'unpublished', 'deleted', 'pending')
            )
          ORDER BY score DESC
          LIMIT $2;
        `;

        const res = await pool.query(sql, [orTsQuery, limit]);
        if (res.rows.length > 0) {
          const chunks: KnowledgeChunk[] = res.rows.map((r) => ({
            id: r.id,
            sourceId: r.sourceId,
            sourceType: r.sourceType,
            title: r.title,
            urlPath: r.urlPath,
            chunkIndex: r.chunkIndex,
            content: r.content,
            contentHash: r.contentHash,
            revision: r.revision,
            score: parseFloat(r.score || "0"),
          }));

          const sources = deduplicateSources(chunks);
          return {
            query,
            chunks,
            sources,
            isSufficient: chunks[0].score !== undefined && chunks[0].score >= 0.5,
          };
        }
      }

      // If PostgreSQL connected and returned 0 matches, return insufficient evidence without file fallback
      return {
        query,
        chunks: [],
        sources: [],
        isSufficient: false,
        unresolvedTopic: query,
      };
    } catch (err) {
      console.warn("[Knowledge Retrieval] PostgreSQL search error, falling back to file search:", err);
    } finally {
      await pool.end().catch(() => {});
    }
  }

  // Fallback to local file chunks
  return searchFallbackFile(cleanQuery, limit);
}

const STOPWORDS = new Set([
  "and", "the", "for", "with", "this", "that", "are", "you", "your", "can",
  "have", "our", "all", "from", "what", "which", "how", "commercial", "does", "they"
]);

async function searchFallbackFile(query: string, limit: number): Promise<RetrievalResult> {
  let chunks: KnowledgeChunk[] = [];
  if (existsSync(FALLBACK_FILE_PATH)) {
    try {
      chunks = JSON.parse(await readFile(FALLBACK_FILE_PATH, "utf8")) as KnowledgeChunk[];
    } catch {
      // Ignored
    }
  }

  if (chunks.length === 0) {
    // Index once if not yet indexed
    await reindexPublishedContent().catch(() => {});
    if (existsSync(FALLBACK_FILE_PATH)) {
      chunks = JSON.parse(await readFile(FALLBACK_FILE_PATH, "utf8")) as KnowledgeChunk[];
    }
  }

  const queryTerms = query
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));

  if (queryTerms.length === 0) {
    return { query, chunks: [], sources: [], isSufficient: false, unresolvedTopic: query };
  }

  const scored = chunks.map((chunk) => {
    let score = 0;
    const titleLower = chunk.title.toLowerCase();
    const contentLower = chunk.content.toLowerCase();

    for (const term of queryTerms) {
      if (titleLower.includes(term)) score += 3;
      if (contentLower.includes(term)) score += 1;
    }
    return { ...chunk, score };
  });

  const matching = scored
    .filter((c) => (c.score || 0) > 0)
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, limit);

  return {
    query,
    chunks: matching,
    sources: deduplicateSources(matching),
    isSufficient: matching.length > 0 && (matching[0].score || 0) >= 2,
    unresolvedTopic: matching.length === 0 ? query : undefined,
  };
}

function deduplicateSources(chunks: KnowledgeChunk[]): Array<{ label: string; href: string }> {
  const seen = new Set<string>();
  const sources: Array<{ label: string; href: string }> = [];

  for (const c of chunks) {
    if (!seen.has(c.urlPath)) {
      seen.add(c.urlPath);
      sources.push({
        label: c.title.replace(/^(FAQ:\s*|Verified FAQ:\s*)/, ""),
        href: c.urlPath,
      });
    }
  }
  return sources;
}
