# Kitchen & Flooring Depot — AI Sales Assistant Architecture & Operations

This document describes the complete architecture, database schema, operational flows, and integration verification for the Kitchen & Flooring Depot AI Sales Assistant (`webmasterai/kitchen-flooring`).

---

## 1. Scope & System Overview

The AI Sales Assistant is an enterprise-grade customer engagement and sales pipeline system directly integrated into Kitchen & Flooring Depot's Next.js and CMS application:

1. **PostgreSQL Database & Migration Pipeline**:
   - Structured relational persistence for conversations, messages, enquiry links, callback requests, staff handoffs, availability schedules, appointments, and reviewed FAQs.
   - Dedicated migration file: `migrations/001_assistant_tables.sql`.
   - Dual-engine adapter: Connects to PostgreSQL (`DATABASE_URL`) with connection pooling (`pg.Pool`), automatically executing DDL migrations. Gracefully falls back to persistent local storage (`data/assistant-db.json`) when `DATABASE_URL` is unset, ensuring zero local friction while guaranteeing production PostgreSQL readiness.

2. **Private Transcripts & CMS Staff Viewer**:
   - Customer queries and assistant/staff responses are recorded in private conversation sessions.
   - Authorized staff can inspect transcripts, review live project summaries, jump to linked quote enquiries or callback requests, and reply directly to customers.

3. **5-Step Guided Product Finder & Estimate Intake**:
   - Asks one question at a time across **Room**, **Style**, **Budget**, **Dimensions**, and **Materials**.
   - Compares published KFD options with explicit trade-offs (e.g., Luxury Vinyl vs. Hardwood vs. Tile; Quartz vs. Granite vs. Marble).
   - Generates an editable project summary in the **Free Estimate** tab.
   - Supports **Private Project Photos**: Homeowners can attach floor plans or room pictures. Photos are stored securely in `data/private-uploads/` (outside public web paths) with authenticated staff access control (`/api/admin/assistant/photos/[id]`).
   - Strict guardrails: Never invents pricing, inventory counts, warranties, or exact installation timelines.

4. **"Talk to our Team" & Live Human Takeover**:
   - Homeowners can request a team callback with preferred contact windows.
   - Staff can trigger live chat takeover in `/admin/assistant`.
   - While staff controls the chat, automated assistant replies are **paused**. Staff replies render in real-time in the customer's chat with a `"Showroom Specialist: [Name]"` attribution badge.

5. **Atomic Appointment Booking (Newington Local Time, ET)**:
   - Configurable staff availability (default Mon–Fri 9am–5pm, Sat 10am–4pm, America/New_York timezone).
   - Real-time slot availability for **Showroom Consultations** (64 Market Square, Newington, CT) and **In-Home Measurements**.
   - **Atomic concurrency control**: Strict database locks and unique constraints prevent double-booking. If two customers request the same slot simultaneously, the second is gracefully reprompted.
   - Supports reschedule and cancellation flows.
   - Displays "Confirmed" only after successful database reservation.

6. **CMS Reporting & Documented Conversion Tracking**:
   - Comprehensive dashboard under `/admin/assistant`.
   - **Documented Conversion Rate**:
     $$\text{Conversion Rate} = \left(\frac{\text{Total Converted Conversations}}{\text{Total Conversations}}\right) \times 100\%$$
     *A conversation is counted as "Converted" if it resulted in at least one submitted Quote Enquiry, Staff Callback Request, or Booked Appointment.*
   - One-click CSV exports for Leads and Appointments.

7. **Configurable LLM Provider & Privacy Guardrails**:
   - Provider configurable: `mock` (default deterministic CMS engine), `openai`, `gemini`, `anthropic`.
   - Automatic PII redactor: Strips phone numbers, email addresses, and physical addresses from any external model payloads. Photos and contact forms are never sent to external LLMs.

---

## 2. Environment Variables

| Variable | Required | Description |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_AI_ASSISTANT_ENABLED` | Yes | Controls assistant launcher visibility (`true` in demo/staging). |
| `AI_ASSISTANT_PROVIDER` | No | `mock` (default), `openai`, `gemini`, or `anthropic`. |
| `AI_ASSISTANT_API_KEY` | Pending Client | Client's server-side LLM key (never exposed to client bundle). |
| `AI_ASSISTANT_MODEL` | No | Optional model override (e.g., `gpt-4o-mini`, `gemini-1.5-flash`). |
| `DATABASE_URL` | Production | PostgreSQL connection string (`postgres://user:pass@host:5432/kfd`). |
| `DATABASE_SSL` | No | `true` if PostgreSQL requires SSL. |
| `GOOGLE_CALENDAR_ID` | Pending Client | Google Calendar ID for live appointment synchronization. |
| `GOOGLE_CALENDAR_CREDENTIALS`| Pending Client | Google Service Account JSON for calendar API. |
| `TWILIO_ACCOUNT_SID` | Pending Client | Twilio Account SID for live SMS confirmations. |
| `TWILIO_AUTH_TOKEN` | Pending Client | Twilio Auth Token for live SMS confirmations. |
| `STAFF_NOTIFICATION_WEBHOOK`| Pending Client | Webhook URL for team callback alerts. |

---

## 3. Live vs. Simulated Integration Status

| Integration | Current Local Status | Production Action Required |
| :--- | :---: | :--- |
| **Relational Database** | **Verified (Dual Engine)** | Connect production PostgreSQL via `DATABASE_URL`. |
| **LLM Provider** | **Verified (Deterministic CMS Mock)** | Add client's `AI_ASSISTANT_API_KEY` and select provider. |
| **Google Calendar Sync** | **Simulated with Structured Logging** | Add Google Service Account JSON and Calendar ID. |
| **SMS / Email Confirmation** | **Simulated with Structured Logging** | Add Twilio credentials / configure SMTP in `.env`. |
| **Quote Enquiry Pipeline** | **Verified Live** | Saves directly to CMS storage (`data/enquiries/*.json`). |
| **Private Photo Uploads** | **Verified Live** | Stores in `data/private-uploads/` with session auth. |

---

## 4. How to Demo Each Flow

### Flow 1: Guided Product Finder to Quote Enquiry
1. Navigate to `http://localhost:3000/`.
2. Click the green chat launcher at the bottom-right.
3. Type *"I want to remodel my kitchen"* or click *"Explore flooring"*.
4. Answer the guided questions (Room → Style → Budget → Dimensions).
5. Review the tailored recommendation and click *"Request a Kitchen Remodel Estimate"*.
6. Switch to the **Free Estimate** tab, view the pre-filled editable notes, optionally click *"Choose Image"* to attach a private photo, and submit.
7. Open `/admin/enquiries` to see the new enquiry with reference and transcript links.

### Flow 2: "Talk to our Team" & Live Staff Takeover
1. In the chat, click *"Request a Callback"* or type *"Talk to our team"*.
2. Fill in customer name and phone number, and submit.
3. Observe the chat status update: *"Request sent! Our team will contact you promptly."*
4. In another tab, log into CMS at `/admin/assistant`.
5. Under the **Conversations** tab, select the conversation and click *"Take Over Live"*.
6. Type a staff reply (e.g., *"Hello! Eleanor here from the Newington showroom."*) and send.
7. Return to the customer chat: observe the live staff badge and paused automated responses.

### Flow 3: Atomic Appointment Booking & Double-Booking Prevention
1. Open the assistant modal and click the **Book Visit** tab.
2. Select **Showroom Visit** or **In-Home Measurement**.
3. Pick a date (e.g. tomorrow) and select an available time slot (e.g. 10:00 AM ET).
4. Enter contact details and submit.
5. Receive confirmation code `#APT-...`.
6. Open an incognito browser window, select the exact same date and slot: verify the slot is either no longer in the list or returns a clean conflict notice without double-booking.
7. Open `/admin/appointments` to view the booking, reschedule, or cancel.
