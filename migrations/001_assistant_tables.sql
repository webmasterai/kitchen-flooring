-- Migration: 001_assistant_tables.sql
-- Description: Create assistant conversations, messages, enquiry links, callback requests,
-- staff handoffs, availability schedules, appointments, and reviewed FAQs.

-- 1. Conversations
CREATE TABLE IF NOT EXISTS assistant_conversations (
  id UUID PRIMARY KEY,
  session_token VARCHAR(255) NOT NULL,
  channel VARCHAR(50) DEFAULT 'web',
  status VARCHAR(50) DEFAULT 'active', -- 'active' | 'staff_takeover' | 'closed'
  project_summary TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_token ON assistant_conversations(session_token);
CREATE INDEX IF NOT EXISTS idx_conversations_created_at ON assistant_conversations(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_status ON assistant_conversations(status);

-- 2. Messages (Full Transcripts)
CREATE TABLE IF NOT EXISTS assistant_messages (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
  sender VARCHAR(20) NOT NULL, -- 'user' | 'assistant' | 'staff'
  staff_name VARCHAR(150),
  content TEXT NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON assistant_messages(conversation_id, created_at ASC);

-- 3. Enquiry Links (Links Quote Enquiries to Conversations)
CREATE TABLE IF NOT EXISTS assistant_enquiry_links (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
  enquiry_id VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT unique_conv_enquiry UNIQUE(conversation_id, enquiry_id)
);

CREATE INDEX IF NOT EXISTS idx_enquiry_links_enquiry ON assistant_enquiry_links(enquiry_id);

-- 4. Callback Requests ("Talk to our team")
CREATE TABLE IF NOT EXISTS assistant_callback_requests (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
  customer_name VARCHAR(150) NOT NULL,
  phone VARCHAR(50) NOT NULL,
  email VARCHAR(150),
  preferred_time VARCHAR(100),
  notes TEXT,
  project_summary TEXT,
  status VARCHAR(50) DEFAULT 'pending', -- 'pending' | 'assigned' | 'in_progress' | 'completed' | 'cancelled'
  assigned_to VARCHAR(150),
  staff_notes TEXT,
  notification_status VARCHAR(50) DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_callbacks_status ON assistant_callback_requests(status);
CREATE INDEX IF NOT EXISTS idx_callbacks_created ON assistant_callback_requests(created_at DESC);

-- 5. Staff Handoffs (Live takeover)
CREATE TABLE IF NOT EXISTS assistant_staff_handoffs (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
  staff_user_id VARCHAR(100) NOT NULL,
  staff_name VARCHAR(150) NOT NULL,
  status VARCHAR(50) DEFAULT 'active', -- 'active' | 'ended'
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_handoffs_conv ON assistant_staff_handoffs(conversation_id, status);

-- 6. Availability Slots (Staff Configurable Schedule in Newington Local Time)
CREATE TABLE IF NOT EXISTS assistant_availability (
  id UUID PRIMARY KEY,
  day_of_week INT NOT NULL, -- 0 (Sun) to 6 (Sat)
  start_time VARCHAR(10) NOT NULL, -- '09:00'
  end_time VARCHAR(10) NOT NULL, -- '17:00'
  slot_duration_mins INT DEFAULT 60,
  service_type VARCHAR(50) DEFAULT 'all', -- 'all' | 'showroom_visit' | 'in_home_measurement'
  capacity INT DEFAULT 1,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_availability_day ON assistant_availability(day_of_week, is_active);

-- 7. Appointments (Showroom Visits & In-Home Measurements with Atomic Concurrency Protection)
CREATE TABLE IF NOT EXISTS assistant_appointments (
  id UUID PRIMARY KEY,
  conversation_id UUID REFERENCES assistant_conversations(id) ON DELETE SET NULL,
  service_type VARCHAR(50) NOT NULL, -- 'showroom_visit' | 'in_home_measurement'
  appointment_date DATE NOT NULL,
  slot_time VARCHAR(20) NOT NULL, -- e.g. '10:00 AM'
  customer_name VARCHAR(150) NOT NULL,
  customer_email VARCHAR(150) NOT NULL,
  customer_phone VARCHAR(50) NOT NULL,
  customer_address TEXT,
  status VARCHAR(50) DEFAULT 'confirmed', -- 'confirmed' | 'rescheduled' | 'cancelled'
  calendar_event_id VARCHAR(255),
  notification_status VARCHAR(50) DEFAULT 'pending',
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Partial unique index ensures shared staff schedule (no two active bookings for the same date & time)
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_staff_appointment_slot 
ON assistant_appointments (appointment_date, slot_time)
WHERE status != 'cancelled';

CREATE INDEX IF NOT EXISTS idx_appointments_lookup ON assistant_appointments(appointment_date, slot_time, status);

-- 8. Reviewed FAQs (Staff Q&A Promotion Pipeline)
CREATE TABLE IF NOT EXISTS assistant_reviewed_faqs (
  id UUID PRIMARY KEY,
  conversation_id UUID REFERENCES assistant_conversations(id) ON DELETE SET NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  category VARCHAR(100) DEFAULT 'general',
  status VARCHAR(50) DEFAULT 'pending', -- 'pending' | 'approved' | 'rejected'
  reviewed_by VARCHAR(150),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_faqs_status ON assistant_reviewed_faqs(status);

