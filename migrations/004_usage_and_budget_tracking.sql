-- Migration: 004_usage_and_budget_tracking.sql
-- Description: Table for persistent token, model, and cost tracking with concurrency reservations and budget controls.

CREATE TABLE IF NOT EXISTS assistant_usage_records (
  id VARCHAR(120) PRIMARY KEY,
  request_id VARCHAR(120) NOT NULL UNIQUE,
  conversation_id VARCHAR(120) NOT NULL,
  provider VARCHAR(50) NOT NULL,
  model VARCHAR(100) NOT NULL,
  input_tokens INT,
  cached_input_tokens INT,
  output_tokens INT,
  total_tokens INT,
  is_usage_unknown BOOLEAN DEFAULT FALSE,
  pricing_input_rate NUMERIC(14, 9) NOT NULL,
  pricing_cached_rate NUMERIC(14, 9) NOT NULL,
  pricing_output_rate NUMERIC(14, 9) NOT NULL,
  estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
  reserved_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
  status VARCHAR(50) NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usage_conv ON assistant_usage_records(conversation_id);
CREATE INDEX IF NOT EXISTS idx_usage_created ON assistant_usage_records(created_at);
CREATE INDEX IF NOT EXISTS idx_usage_req ON assistant_usage_records(request_id);

-- Add budget columns to assistant_settings if not already present
ALTER TABLE assistant_settings ADD COLUMN IF NOT EXISTS monthly_budget_usd NUMERIC(10, 2) DEFAULT 25.00;
ALTER TABLE assistant_settings ADD COLUMN IF NOT EXISTS alert_80_notified_at TIMESTAMPTZ;
ALTER TABLE assistant_settings ADD COLUMN IF NOT EXISTS alert_100_notified_at TIMESTAMPTZ;
