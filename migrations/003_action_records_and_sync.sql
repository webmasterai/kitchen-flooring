-- Migration: 003_action_records_and_sync.sql
-- Description: Create persistent action records for idempotency and module sync tracking.

-- 1. Persistent Action Records (Idempotency and outcome tracking)
CREATE TABLE IF NOT EXISTS assistant_action_records (
  idempotency_key VARCHAR(120) PRIMARY KEY,
  action_type VARCHAR(60) NOT NULL,
  status VARCHAR(40) NOT NULL, -- 'pending' | 'succeeded' | 'failed' | 'unknown'
  provider VARCHAR(50) NOT NULL, -- 'postgres' | 'google_calendar' | 'twilio' | 'resend' | 'simulated'
  provider_id VARCHAR(150),
  request_hash VARCHAR(64),
  response_payload JSONB,
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_action_records_type ON assistant_action_records(action_type);
CREATE INDEX IF NOT EXISTS idx_action_records_status ON assistant_action_records(status);

-- 2. Module Knowledge Sync Status
CREATE TABLE IF NOT EXISTS assistant_module_sync_status (
  module_path VARCHAR(120) PRIMARY KEY,
  status VARCHAR(40) NOT NULL, -- 'synced' | 'failed' | 'pending' | 'unpublished' | 'deleted'
  chunk_count INT DEFAULT 0,
  error_message TEXT,
  last_attempt_at TIMESTAMPTZ DEFAULT NOW(),
  last_synced_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_module_sync_status ON assistant_module_sync_status(status);

-- 3. Release appointment slot for rejected appointments as well as cancelled
-- Drop legacy per-service index if present and recreate shared staff slot index
DROP INDEX IF EXISTS idx_unique_active_appointment_slot;
DROP INDEX IF EXISTS idx_unique_active_staff_appointment_slot;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_staff_appointment_slot 
ON assistant_appointments (appointment_date, slot_time)
WHERE status NOT IN ('cancelled', 'rejected');

