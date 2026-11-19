-- Migration: 002_knowledge_and_settings.sql
-- Description: Create knowledge chunks with full-text search vector, sync logging, and assistant settings.

-- 1. Knowledge Chunks (RAG Knowledge Base)
CREATE TABLE IF NOT EXISTS assistant_knowledge_chunks (
  id VARCHAR(120) PRIMARY KEY,
  source_id VARCHAR(100) NOT NULL,
  source_type VARCHAR(50) NOT NULL, -- 'service' | 'page' | 'project' | 'faq'
  title TEXT NOT NULL,
  url_path TEXT NOT NULL,
  chunk_index INT NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  content_hash VARCHAR(64) NOT NULL,
  revision VARCHAR(100) NOT NULL,
  tsv TSVECTOR,
  metadata JSONB DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chunks_tsv ON assistant_knowledge_chunks USING GIN(tsv);
CREATE INDEX IF NOT EXISTS idx_chunks_source ON assistant_knowledge_chunks(source_id);
CREATE INDEX IF NOT EXISTS idx_chunks_type ON assistant_knowledge_chunks(source_type);

-- Trigger to maintain tsv on insert/update
CREATE OR REPLACE FUNCTION assistant_chunks_trigger() RETURNS trigger AS $$
BEGIN
  NEW.tsv := setweight(to_tsvector('english', COALESCE(NEW.title, '')), 'A') ||
             setweight(to_tsvector('english', COALESCE(NEW.content, '')), 'B');
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_assistant_chunks_tsv ON assistant_knowledge_chunks;
CREATE TRIGGER trg_assistant_chunks_tsv
BEFORE INSERT OR UPDATE ON assistant_knowledge_chunks
FOR EACH ROW EXECUTE FUNCTION assistant_chunks_trigger();

-- 2. Knowledge Sync Log
CREATE TABLE IF NOT EXISTS assistant_knowledge_sync_log (
  id SERIAL PRIMARY KEY,
  revision VARCHAR(100) NOT NULL,
  total_chunks INT NOT NULL,
  status VARCHAR(50) NOT NULL, -- 'synced' | 'failed'
  details JSONB DEFAULT '{}'::jsonb,
  synced_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Assistant Settings (Server-side configuration and business policy cache)
CREATE TABLE IF NOT EXISTS assistant_settings (
  id VARCHAR(50) PRIMARY KEY DEFAULT 'current',
  is_enabled BOOLEAN DEFAULT TRUE,
  provider VARCHAR(50) DEFAULT 'mock',
  model_name VARCHAR(100) DEFAULT '',
  business_policies JSONB DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed initial settings row if not present
INSERT INTO assistant_settings (id, is_enabled, provider, model_name, business_policies)
VALUES ('current', TRUE, 'mock', 'gpt-4o-mini', '{"serviceArea": "Central Connecticut & Greater Hartford", "pricingPolicy": "Custom quote only based on laser measurement"}'::jsonb)
ON CONFLICT (id) DO NOTHING;

