export type KnowledgeSourceType = "service" | "page" | "project" | "faq" | "site";

export interface KnowledgeChunk {
  id: string;
  sourceId: string;
  sourceType: KnowledgeSourceType;
  title: string;
  urlPath: string;
  chunkIndex: number;
  content: string;
  contentHash: string;
  revision: string;
  metadata?: Record<string, unknown>;
  score?: number;
}

export interface RetrievalResult {
  query: string;
  chunks: KnowledgeChunk[];
  sources: Array<{ label: string; href: string }>;
  isSufficient: boolean;
  unresolvedTopic?: string;
}

export interface KnowledgeIndexStatus {
  totalChunks: number;
  sourceCount: number;
  lastRevision: string;
  lastSyncedAt: string;
  status: "synced" | "failed" | "unindexed";
  error?: string;
}

