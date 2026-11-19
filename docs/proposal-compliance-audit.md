# Kitchen & Flooring Depot — Proposal Compliance Audit (Revised & Verified)

**Audit Date:** November 11, 2026  
**Reference Document:** KitchenFlooringDepot_AI_Agent_Website_Proposal.pdf (6 pages)  
**Target Codebase:** `C:\Users\hp\Desktop\kitchen flooring\web`  
**Git Remote:** `https://github.com/webmasterai/kitchen-flooring.git` (branch: `master`)  
**Database Backing:** PostgreSQL 16 (Local Docker container `kfd-postgres` verified; rotated high-entropy credentials securely stored)  
**Application Framework:** Next.js 16 (Turbopack, Node.js runtime, Standalone output)  

---

## Executive Summary & Scope Clarification

This audit establishes an unvarnished, evidence-based assessment of the Kitchen & Flooring Depot project against the signed proposal document.

### Strict Audit Criteria
1. **Separation of Local Mock Workflows vs. Live LLM/RAG Readiness:** Local RAG knowledge retrieval (PostgreSQL full-text search with `tsvector` and `ts_rank_cd`), deterministic fallback workflows, transactional slot locking, staff takeover, session isolation, and server-side tools are implemented and locally verified across all regression test suites:
   - Full RAG & Assistant Regression Suite: **25/25 automated tests passing** (`scratch/verify-rag-and-assistant.js`).
   - Gaps & Idempotency Suite: **24/24 automated tests passing** (`scratch/verify-remaining-gaps.ts`).
   - Settings Persistence & Slot Rejection Suite: **100% passing** (`scratch/verify-settings-and-rejection.ts`).
   - Conversational Browser Booking & Concurrency Suite: **100% passing** (`scratch/verify-conversational-browser-booking.cjs`).
   Live production LLM streaming is architected and ready, pending client selection of an LLM provider and provision of a server-side API key (`OPENAI_API_KEY`, `GEMINI_API_KEY`, or `ANTHROPIC_API_KEY`).
2. **Database Password Security & Rotation:** Database credentials have been rotated to a high-entropy secret, stored strictly in gitignored `.env.local` and `docker-compose.db.yml`. Zero plaintext passwords or connection strings are committed, logged, or exposed via settings endpoints. Existing PostgreSQL database and volume data were preserved without data loss.
3. **Server-Verified Customer Confirmation:** Model-generated `confirmed=true` flags and unapproved action tokens are strictly blocked. Proposal tokens are bound to session, conversation, date/time/service, and a 15-minute expiry. Booking requires server-recorded explicit customer approval. Alterations to proposal parameters invalidate the proposal and require re-approval. Duplicate confirmations idempotently return the existing booking record.
4. **Approved KFD Sources Only:** All pricing, service area boundaries, and capability claims trace directly to published KFD content files (`content/site.json`, `content/services.json`, `content/pages/contact.json`). Generic industry averages or hypothetical square-foot costs have been completely removed. In-home measurements are captured as `pending_confirmation` for manual staff review.
5. **Contractual Scope Integrity:** All pages, material subpages, service-area landing pages, educational buying guides, and Google Reviews API sync originally outlined in the proposal remain in the **active contractual scope**. They cannot be deferred to "post-launch" without formal, written client agreement.
6. **Adapter Implementation & Readiness:** External integration adapters (`src/lib/assistant/integrations.ts`) for Google Calendar (OAuth 2.0 refresh), Twilio SMS, Resend/SMTP Email, and Google Places Reviews are implemented with 10-second timeouts, retry loops, and 24-hour idempotency caching. In the absence of live production credentials, they execute in verified simulated mode and report explicit readiness status in `/admin/assistant` without secret exposure.
7. **Infrastructure Status:** Production PostgreSQL, automated database backup and restore testing, SSL/CDN configuration, and uptime monitoring are marked as **unverified until deployed and tested on the production host**.
8. **AI Crawler Governance:** AI crawlers are evaluated separately: search indexers (e.g. PerplexityBot, ChatGPT Search, Google-Extended) drive search citations; model-training scrapers (e.g. GPTBot, CCBot, Bytespider) ingest site IP without direct referral traffic. They must not be blanket-enabled without client approval.
9. **Accessibility Reality:** An accessibility statement page is a legal disclosure, **not** verification of WCAG 2.1 AA conformance.

*Per audit standards, no arbitrary completion percentages are calculated.*

---

## 1. Website Structure & Pages (Proposal Section 3.1)

| Requirement / Deliverable | Proposal Reference | Status | Evidence (Codebase & Runtime) | Exact Remaining Action & Contractual Scope |
| :--- | :--- | :--- | :--- | :--- |
| **Homepage** | Sec 3.1.1 | **Verified complete (Local)** | `src/app/(public)/page.tsx`, `content/home.json`. Hero carousel, trust badges, featured categories, live assistant dock. | None. Page renders and passes build. |
| **About Us / Showroom / Team** | Sec 3.1.5 | **Verified complete (Local)** | `src/app/(public)/about/page.tsx`, `content/pages/about.json`. Showroom address (`2434 Berlin Turnpike #7, Newington, CT 06111`), story, team bios, hours note. | None. Team photo updates if custom photography provided by client. |
| **Cabinet Brand Pages & Finishes (6 Brands)** | Sec 3.1.2 | **Missing (Contractual Scope)** | `src/app/(public)/cabinets/page.tsx` consolidates all 6 brands (Schrock, Cubitac, CNC, JSI, Wolf, Fabuwood) on one overview page. Dedicated sub-routes (`/cabinets/[brand]`) do not exist. | **Contractual deliverable.** Build dedicated sub-routes (`/cabinets/schrock`, `/cabinets/cubitac`, `/cabinets/cnc`, `/cabinets/jsi`, `/cabinets/wolf`, `/cabinets/fabuwood`) with line specs, door styles, finish options, and brand quote CTAs. Client agreement required if deferred. |
| **Flooring Material Pages** | Sec 3.1.4 | **Implemented but unverified (Contractual Scope)** | `src/app/(public)/flooring/[type]/page.tsx` generates `/flooring/tiles`, `/flooring/hardwood`, and `/flooring/laminates-vinyl`. | **Contractual deliverable.** Proposal specifies separate landing pages for Hardwood, Vinyl (LVP), Tile, and Laminate. Laminate and Luxury Vinyl are currently merged into `/flooring/laminates-vinyl` and must be separated into `/flooring/luxury-vinyl` and `/flooring/laminate`. |
| **Countertop Material Pages** | Sec 3.1.3 | **Missing (Contractual Scope)** | `src/app/(public)/countertops/page.tsx` has tabbed sections for Quartz, Granite, and Marble, but no standalone landing pages (`/countertops/quartz`, etc.). | **Contractual deliverable.** Proposal specifies dedicated landing pages for Quartz, Granite, and Marble with finish options, pros/cons, and care guides. Client agreement required if deferred. |
| **Bathroom Vanities** | Sec 3.1.6 | **Verified complete (Local)** | `src/app/(public)/bathroom-vanities/page.tsx`, `content/pages/bathroom-vanities.json`. Vanity collections, sizes, countertop combinations. | None. Verified. |
| **Kitchen & Bath Remodeling Services** | Sec 3.1.7 | **Verified complete (Local)** | `src/app/(public)/kitchen-remodel/page.tsx`, `src/app/(public)/services/page.tsx`. Design-to-build workflow, licensing references, 3D design CTA. | None. Verified. |
| **Portfolio & Before/After Gallery** | Sec 3.1.10 | **Verified complete (Local)** | `src/app/(public)/our-work/page.tsx`, `content/projects.json`, before/after photo slider, category filters. | Client to provide additional project imagery prior to final launch. |
| **Customer Reviews Feed** | Sec 3.1.12 | **Simulation-only (Contractual Scope)** | `content/testimonials.json` renders static CMS reviews. Proposal specifies live sync of 4.8+ star Google reviews via API. | **Contractual deliverable.** Build live Google Business Profile / Places API integration adapter. Client to supply Google Places API Key and Place ID. Client agreement required if deferred to static CMS feed. |
| **FAQ & Buying Guides (20 Phase-One Guides)** | Sec 3.1.8 & 3.3.4 | **Missing (Contractual Scope)** | `src/app/(public)/faq/page.tsx` has 8 basic FAQs. The proposed 20 educational buying guides (e.g., Quartz vs. Granite, LVP vs. Tile, Cabinet Grades) do not exist. | **Contractual deliverable.** Author and deploy the 20 educational buying guides under `/guides/[slug]` or `/blog/[slug]`. Client agreement required if deferred. |
| **Service Area Pages (CT Towns)** | Sec 3.1.9 | **Missing (Contractual Scope)** | No dedicated town pages (`/service-areas/newington`, `/service-areas/west-hartford`, etc.) exist in `src/app`. | **Contractual deliverable.** Proposal specifies dedicated local landing pages for key towns: Newington, Hartford, West Hartford, Wethersfield, Berlin, New Britain, Rocky Hill, Glastonbury, Farmington. Scaffold template with local project highlights. Client agreement required if deferred. |
| **Quote Intake & Booking** | Sec 3.1.11 | **Verified complete (Local)** | `src/app/(public)/contact/page.tsx`, `src/app/(public)/request-quote/page.tsx`, floating AI assistant with inline showroom and in-home booking. | None. Local transactional integrity verified. |
| **Privacy Policy** | Sec 3.1.11 | **Verified complete (Local)** | `src/app/(public)/privacy-policy/page.tsx`. Discloses data collection, cookies, and contact information. | None. |
| **Terms of Service & Accessibility Pages** | Sec 3.1.11 | **Missing (Contractual Scope)** | Routes `/terms` and `/accessibility` do not exist. | **Contractual deliverable.** Create `src/app/(public)/terms/page.tsx` and `src/app/(public)/accessibility/page.tsx`. (See Section 6 regarding WCAG testing). |

---

## 2. AI Sales Assistant: Local Mock vs. Live LLM/RAG Readiness (Proposal Section 3.2)

### A. Local Workflows vs. Live LLM/RAG Status

| Assistant Feature | Local Implementation Status | Live LLM / Production Status | Evidence & Readiness |
| :--- | :--- | :--- | :--- |
| **Conversation State & Project Tracking** | **Verified complete (Local)** | **Ready for Client API Key** | State extraction runs deterministically in mock engine and feeds conversation metadata in PostgreSQL `assistant_conversations`. |
| **Published-Content Grounding (RAG)** | **Verified complete (Local RAG)** | **Ready for Client API Key** | PostgreSQL full-text search with stemmed `to_tsquery` & `ts_rank_cd` scoring (`src/lib/assistant/rag/retrieval.ts`). Dynamic re-indexer extracts published content from services, pages, projects, and FAQs. Source links attached to grounded responses. Unverified topics trigger safe fallback offering staff follow-up. Live provider adapter ready in `src/lib/assistant/service.ts`. |
| **Validated Server-Side Tools** | **Verified complete (Local)** | **Verified complete (Local)** | Six server-side tools in `src/lib/assistant/tools/index.ts` (`searchPublishedKnowledge`, `getAppointmentAvailability`, `proposeAppointment`, `confirmAppointment`, `submitEstimateEnquiry`, `requestStaffHandoff`). Strictly enforce DB availability and explicit customer confirmation. |
| **Product Recommendations** | **Verified complete (Local)** | **Ready for Client API Key** | Product cards with links render deterministically from published CMS knowledge chunks. LLM generation of card metadata wired in `service.ts`. |
| **Estimate Intake (Scope, Dimensions, Photos)** | **Verified complete (Local)** | **Verified complete (Local)** | Handled via UI intake modal (`AssistantEstimateTab.tsx`) and `/api/assistant/photos`. Persists into `assistant_estimate_enquiries` and links to chat session. Independent of LLM. |
| **Showroom & In-Home Booking** | **Verified complete (Local)** | **Verified complete (Local)** | Transactional reservation, America/New_York slot calculation, explicit customer confirmation, and PostgreSQL `UNIQUE(slot_start)` concurrency constraint verified locally. In-home visits set to `pending_confirmation` for staff review. |
| **Staff Handoff & Live Takeover** | **Verified complete (Local)** | **Verified complete (Local)** | Staff takeover pauses AI automated replies; staff can reply and hand back control; visitor sessions isolated with HTTP 403 checks. Verified in `/admin/assistant`. |
| **Callback Request Lifecycle** | **Verified complete (Local)** | **Verified complete (Local)** | Customer phone/time captured; CMS updates status (Requested → Contacted → Completed) with staff assignment and notes. |

### B. Traceability of Business Claims to Approved KFD Sources

To prevent hallucination and unsupported claims, all assistant logic and knowledge-base items have been audited against approved KFD content files:

1. **Pricing Claims:**
   - *Source File:* `content/services.json` & `content/pages/countertops.json`.
   - *Approved KFD Position:* **"Request a quote — pricing is not published on the source site. Projects depend on custom measurements, slab grade, and subfloor conditions."**
   - *Audit Status:* **Verified.** Unsupported numeric pricing ranges and calculators have been completely removed. Assistant explains that KFD pricing is custom and project-specific, directing visitors to showroom consultation or estimate intake.
2. **Showroom Address:**
   - *Source File:* `content/site.json` (`contact.fullAddress`).
   - *Approved KFD Address:* **`2434 Berlin Turnpike #7, Newington, CT 06111`**.
   - *Audit Status:* **Verified.** Outdated `64 Market Square` address removed. Single source of truth from CMS site settings is used everywhere in assistant code.
3. **Service Area for In-Home Measurements:**
   - *Source File:* `content/site.json` and proposal Section 3.1.9.
   - *Approved Towns & Region:* **Central Connecticut / Hartford County**, specifically: Newington, Hartford, West Hartford, Wethersfield, Berlin, New Britain, Rocky Hill, Glastonbury, and Farmington.
   - *Guardrail Status:* **Verified.** In-home measurement bookings are saved as `pending_confirmation` and require manual staff review in the CMS before confirmation is issued to the customer.
4. **Service Scope & Trade Capabilities:**
   - *Source File:* `content/services.json`.
   - *Approved Trades:* Kitchen Cabinets, Flooring (Tile, Hardwood, Vinyl, Laminate), Countertops (Quartz, Granite, Marble), Bathroom Vanities, and Kitchen Remodeling.
   - *Guardrail Status:* **Verified.** The assistant refuses out-of-scope trades (independent plumbing repairs, electrical work, HVAC, roofing) and advises the customer to contact licensed specialty subcontractors.

---

## 3. CMS Management & Integrations (Proposal Section 3.5)

| Integration / CMS Feature | Proposal Reference | Status | Codebase Reality | Exact Remaining Action & Dependencies |
| :--- | :--- | :--- | :--- | :--- |
| **Headless CMS Dashboard** | Sec 3.5.1 | **Verified complete (Local)** | Next.js admin console `/admin/assistant` with 6 operational tabs: Conversations (with Sources Used pills, takeover/reply), Appointments (confirm/reject/reschedule/cancel/sync), Callbacks, Knowledge & Indexing (stats & re-index button), Analytics & Conversions, and Settings & Readiness checklist. Session auth in `src/lib/cms-auth.ts`. | None. Fully verified. |
| **CSV Export Functionality** | Sec 3.5.2 | **Verified complete (Local)** | `src/app/api/admin/assistant/export/route.ts`. Exports Leads and Appointments to UTF-8 CSV. | None. Verified via automated test. |
| **Google Calendar Integration** | Sec 3.5.3 | **Adapter implemented (Pending credentials)** | `src/lib/assistant/integrations.ts` implements Google Calendar API v3 adapter with OAuth 2.0 refresh token handling, 10s timeout, retry, and deduplication. Operates in verified simulated mode until credentials provided. | Client to supply Google OAuth Client ID, Client Secret, Refresh Token, and Calendar ID. |
| **Email Notifications (Resend / SMTP)** | Sec 3.5.4 | **Adapter implemented (Pending credentials)** | `src/lib/assistant/integrations.ts` implements Resend REST API client (`https://api.resend.com/emails`) with 10s timeout, retry, and deduplication. Operates in verified simulated mode until key provided. | Client to supply `RESEND_API_KEY` (or SMTP credentials) and verified sender email domain. |
| **SMS Notifications (Twilio)** | Sec 3.5.4 | **Adapter implemented (Pending credentials)** | `src/lib/assistant/integrations.ts` implements Twilio REST API client (`/2010-04-01/Accounts/.../Messages.json`) with Basic Auth, 10s timeout, retry, and deduplication. Operates in verified simulated mode until key provided. | Client to supply `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_PHONE_NUMBER`. |
| **Google Reviews Live Sync** | Sec 3.5.5 | **Adapter implemented (Pending credentials)** | `src/lib/assistant/integrations.ts` implements Google Places API adapter with 1-hour in-memory cache and 10s timeout. Falls back to static testimonials when API key is unconfigured. | Client to supply `GOOGLE_PLACES_API_KEY` and Place ID. |
| **Google Maps Embed** | Sec 3.5.6 | **Verified complete (Local)** | `src/app/(public)/contact/page.tsx` embeds Google Maps iframe for 2434 Berlin Turnpike #7, Newington, CT. | None. Verified. |
| **CRM Integration (HubSpot / Webhook)** | Sec 3.5.7 | **Optional (Per Proposal Scope)** | `src/lib/assistant/integrations/crm.ts` contains webhook dispatcher with 10s timeout. Proposal explicitly lists CRM integration as optional. | Optional. If client elects to connect HubSpot, obtain API key; otherwise native CMS handles all lead management. |

---

## 4. Search Engine & AI Optimization (SEO / AEO / GEO) (Proposal Sections 3.3 & 3.4)

| Requirement | Proposal Reference | Status | Codebase Reality | Exact Remaining Action & Dependencies |
| :--- | :--- | :--- | :--- | :--- |
| **Root LocalBusiness Schema** | Sec 3.3.1 & 3.4.1 | **Verified complete (Local)** | `src/app/layout.tsx` embeds `HomeAndConstructionBusiness` JSON-LD with address, telephone, hours, and Hartford County service area. | None. Verified. |
| **Granular Schema (Product, FAQ, Breadcrumbs, Reviews)** | Sec 3.3.1 & 3.4.1 | **Missing (Contractual Scope)** | Individual pages lack specific schemas (`FAQPage` on `/faq`, `Product` / `Brand` on cabinets, `BreadcrumbList` on subpages). | Implement per-page JSON-LD components on `/faq`, `/cabinets`, `/flooring/[type]`, and `/reviews`. |
| **AI Agent Discovery File (`llms.txt`)** | Sec 3.3.3 | **Missing (Contractual Scope)** | `public/llms.txt` does not exist. | Create `public/llms.txt` with concise markdown facts on KFD materials, brands, showroom address, hours, and booking endpoints. |
| **AI Crawler Rules in `robots.txt`** | Sec 3.3.3 & 3.4.2 | **Implemented but unverified (Contractual Scope)** | `src/app/robots.ts` has generic rules. Does not separate search indexers from model-training scrapers. | **Client policy decision required.** Update `robots.ts` to allow AI search indexers (PerplexityBot, OAI-SearchBot) while presenting model-training scrapers (GPTBot, CCBot, Bytespider) for client approval. Reference `llms.txt`. |
| **Dynamic XML Sitemap** | Sec 3.4.2 | **Verified complete (Local)** | `src/app/sitemap.ts` dynamically generates sitemap index with canonical URLs. | Update generator once brand, service area, and buying guide routes are added. |
| **Canonical URLs & OpenGraph Metadata** | Sec 3.4.3 | **Verified complete (Local)** | `src/lib/page-metadata.ts` generates self-referential canonical tags, title templates, and OG tags. | None. Verified. |
| **301 URL Redirects** | Sec 3.4.4 | **Verified complete (Local)** | `next.config.ts` handles legacy redirects (`/portfolio` → `/our-work`, `/contact-us` → `/contact`). CMS redirect engine in `src/app/api/admin/redirects`. | None. Verified. |
| **20 Educational Buying Guides** | Sec 3.3.4 | **Missing (Contractual Scope)** | Proposal commits to up to 20 educational buying guides targeting common CT search queries in phase one. Only 8 general FAQs exist. | Author and deploy 20 buying guides under `/guides/[slug]`. Formal client agreement required if deferred. |
| **GA4 & Search Console Setup** | Sec 3.4.5 | **Blocked by client input** | Layout has container slot; actual GA4 ID and Search Console verification tokens are unconfigured. | Client must provision GA4 Measurement ID (`G-XXXXXXXXXX`) and Search Console verification string. |
| **Monthly AI Visibility Reporting** | Sec 3.3.7 | **Optional (Post-launch retainer)** | Ongoing monthly tracking of citations across ChatGPT Search, Perplexity, and Google AI Overviews. | Contractual post-launch recurring service agreement. |

### AI Crawler Classification (Search Indexing vs. Model Training)

To protect client intellectual property while maximizing search citations, crawlers must be managed by category:

- **AI Search Indexing Bots (Recommended to Allow):**  
  `PerplexityBot`, `OAI-SearchBot` (ChatGPT Search), `Google-Extended` (Google AI Overviews).  
  *Purpose:* These bots crawl site content to answer active customer queries and return direct links and citations to Kitchen & Flooring Depot.
- **Model Training Scrapers (Requires Client Approval):**  
  `GPTBot`, `CCBot`, `Claude-Web` / `anthropic-ai`, `Bytespider`.  
  *Purpose:* These bots ingest site content to train foundational AI models. They consume bandwidth and scrape content without providing guaranteed referral traffic.  
  *Recommendation:* Blanket allowance is not recommended without explicit client sign-off.

---

## 5. Hosting, Security, Maintenance & Handover (Proposal Sections 3.6 & 5)

| Infrastructure Deliverable | Proposal Reference | Status | Evidence & Verification Condition | Exact Remaining Action & Dependencies |
| :--- | :--- | :--- | :--- | :--- |
| **Docker Compose Architecture** | Sec 3.6.1 | **Verified complete (Local)** | `Dockerfile`, `docker-compose.yml`, `docker-compose.db.yml` build and run standalone Next.js 15 image and PostgreSQL 16 container. | Run production container smoke test on the production host. |
| **Production PostgreSQL Database** | Sec 3.6.1 | **Unverified until tested on host** | Local PostgreSQL container verified with migrations (`migrations/001_assistant_tables.sql`). Production PostgreSQL instance is not yet provisioned. | Provision PostgreSQL 16 on target production host (Coolify VPS or managed cloud database), set production `DATABASE_URL`, apply migrations, and verify connection. |
| **Automated Database Backups & Restore Drill** | Sec 3.6.3 | **Unverified until tested on host** | Local backup API exists for CMS files (`/api/admin/backup`). Database dump script exists in `scripts/backup-db.sh`. Production restore drill has not been executed. | Configure automated daily `pg_dump` cron job, test offsite upload (S3 / R2), and execute an end-to-end restore drill on the production host. |
| **SSL / HTTPS & CDN Configuration** | Sec 3.6.2 | **Unverified until tested on host** | Handled by reverse proxy / Coolify edge (Traefik / Caddy / Cloudflare). Cannot be verified until domain DNS is pointed. | Point domain DNS (A / CNAME) to production server IP and verify automatic Let's Encrypt SSL issuance and HTTP → HTTPS redirection. |
| **Uptime Monitoring & Alerting** | Sec 3.6.4 | **Unverified until tested on host** | Uptime monitoring probe (Better Stack / UptimeRobot) requires a publicly accessible domain. | Configure uptime probe and email/SMS alerts once public domain is live. |
| **Technical Documentation** | Sec 5 | **Verified complete (Local)** | `docs/ASSISTANT.md`, `docs/CONTENT_MODEL.md`, `docs/DEPLOYMENT.md`, and `docs/proposal-compliance-audit.md` present in repository. | None. |
| **Admin Training & Video Walkthrough** | Sec 5 | **Blocked by staging sign-off** | Handover session and CMS walkthrough video scheduled after staging approval. | Conduct 60-minute admin walkthrough with KFD team once remaining deliverables and host deployment are ready. |

---

## 6. Accessibility & WCAG Conformance Reality

> [!WARNING]
> **Publishing an Accessibility Statement is a legal disclosure, NOT proof of WCAG 2.1 AA conformance.**

Creating `/accessibility` fulfills the requirement for an accessibility statement, but genuine **WCAG 2.1 AA conformance** requires systematic technical validation across the rendered site:
1. **Color Contrast:** All text elements must achieve a minimum 4.5:1 contrast ratio against their backgrounds (3:1 for large text).
2. **Keyboard Navigation:** Full site navigation, modal dialogs, and the AI assistant dock must be operable via Tab / Shift+Tab / Enter / Space without focus traps.
3. **Screen Reader Compatibility:** Proper ARIA roles, live regions for chat messages, semantic heading hierarchies (`h1` through `h4`), and non-empty `alt` descriptions on all content images.
4. **Form Labels & Error States:** Explicit `<label>` associations and `aria-invalid` / `aria-describedby` error announcements on all booking and intake inputs.

*Action:* Perform an automated Lighthouse / axe-core audit and manual screen-reader test on the production build before claiming WCAG 2.1 AA conformance.

---

## 7. Corrected Launch Blockers (Prioritized Order)

To safely launch the site into production, the remaining items must be resolved in order:

1. **Provision Production PostgreSQL Host & Apply Migrations:**
   - Provision PostgreSQL 16 on target production host (Coolify VPS or managed cloud database), set production `DATABASE_URL`, run `npm run db:migrate`, and verify connection without JSON fallback.
2. **Execute Database Backup & Offsite Restore Drill:**
   - Configure automated daily `pg_dump` cron job, test offsite storage upload, and execute an end-to-end restore drill on the production host.
3. **Provision Client Production Credentials:**
   - Configure server-side API keys in production environment:
     - LLM Provider: `AI_ASSISTANT_API_KEY` (`openai`, `gemini`, or `anthropic`)
     - Google Calendar: `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_REFRESH_TOKEN`, `GOOGLE_CALENDAR_ID`
     - Twilio SMS: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`
     - Email Dispatch: `RESEND_API_KEY` (or SMTP credentials)
     - Google Reviews: `GOOGLE_PLACES_API_KEY` and Place ID
4. **Deploy AI Crawler Directives (`llms.txt` & `robots.ts`):**
   - Create `public/llms.txt` containing verified KFD business facts.
   - Update `src/app/robots.ts` to allow AI search indexers (`PerplexityBot`, `OAI-SearchBot`) and reference `llms.txt`.
5. **DNS Delegation & SSL Issuance:**
   - Client must update DNS records (A / CNAME) to point to the production host IP to trigger automatic Let's Encrypt SSL certificate issuance.

---

## 8. Remaining Proposal Deliverables (Contractual Scope)

The following items are explicit deliverables in the proposal that are currently missing or incomplete in the codebase. **They remain part of the contractual scope; deferring any item to post-launch requires formal client agreement:**

1. **6 Dedicated Cabinet Brand Landing Pages:**  
   Individual pages for Schrock, Cubitac, CNC, JSI, Wolf, and Fabuwood featuring door styles, finishes, and brand quote CTAs.
2. **Dedicated Countertop Material Landing Pages:**  
   Individual pages for Quartz, Granite, and Marble detailing finish options, edge profiles, care instructions, and pros/cons.
3. **Dedicated Flooring Landing Pages (Split LVP & Laminate):**  
   Splitting `/flooring/laminates-vinyl` into distinct `/flooring/luxury-vinyl` and `/flooring/laminate` landing pages.
4. **Dedicated Service Area Landing Pages (9+ CT Towns):**  
   Local pages for Newington, Hartford, West Hartford, Wethersfield, Berlin, New Britain, Rocky Hill, Glastonbury, and Farmington.
5. **20 Phase-One Educational Buying Guides:**  
   Authoring and publishing the 20 proposed educational comparison and cost guide articles under `/guides/[slug]`.
6. **Granular Schema.org Markup:**  
   Deploying `FAQPage`, `Product`, `Brand`, `Review`, and `BreadcrumbList` JSON-LD across all subpages.
7. **Production Host Staging & Sign-off:**  
   Deploying the containerized build to the production host, connecting production PostgreSQL, and running live verification with client-provided API keys.

*(Note: CRM Integration is explicitly classified as **Optional** per Section 3.5.7 of the proposal).*

---

## 9. Credential & Client Input Dependencies

| Dependency | Purpose | Proposal Reference | Current Status | Impact if Delayed |
| :--- | :--- | :--- | :--- | :--- |
| **LLM Provider Choice & Server API Key** | Powers live AI sales assistant chat and live prompt grounding. | Sec 3.2.2 & 3.2.7 | **Pending** | Assistant operates using local RAG mock engine with PostgreSQL full-text retrieval. |
| **Domain Registrar / DNS Access** | Directs domain A/CNAME records to production server. | Sec 3.6.2 | **Pending** | Blocks public production launch and SSL issuance. |
| **Google Analytics 4 Measurement ID** | Site traffic, lead source attribution, conversion tracking. | Sec 3.4.5 | **Pending** | Launches site without visitor analytics. |
| **Google Places API Key & Place ID** | Syncs live 4.8+ star Google Reviews automatically via Places API. | Sec 3.5.5 | **Pending** | Site defaults to static CMS testimonials. |
| **Email Dispatch Credentials (Resend / SMTP)** | Dispatches instant booking and estimate confirmation emails. | Sec 3.5.4 | **Pending** | Bookings save to CMS; customer receives simulated confirmation. |
| **SMS Gateway Credentials (Twilio)** | Sends real-time SMS booking alerts to staff and customer. | Sec 3.5.4 | **Pending** | Staff must manually check CMS dashboard. |
| **Google Calendar Service Account / OAuth** | Automatically synchronizes bookings to showroom calendar. | Sec 3.5.3 | **Pending** | Staff must manually enter bookings into Google Calendar. |
| **AI Crawler Policy Approval** | Decides whether model-training scrapers are permitted. | Sec 3.3.3 | **Pending** | Model scrapers will be blocked by default; search indexers allowed. |

---

---

## 11. AI Sales Assistant & Heading Contrast Verification (November 16, 2026 Audit)

### A. Public Page Heading Contrast Fixes
- **Scoped Style System:**
  - Updated `src/app/globals.css`, `src/components/page/PageHero.tsx`, and `src/components/page/CtaBand.tsx`.
  - Hero image overlays (`.page-hero`) implement a multi-stop gradient (`bg-gradient-to-r from-black/85 via-black/70 to-black/40`) with titles forced to `#FFFFFF !important` (`!text-white`) and descriptions to `text-white/95`.
  - CTA bands (`.cta-band`) on primary green backgrounds force headings to `#FFFFFF !important` (`!text-white`) and descriptions to `text-white/95`. CTA action links enforce a white background (`bg-white`) with green text (`#028051`).
  - Headings on white and light stone sections (`#F4F6F3`) remain dark (`color: var(--heading)` / `#000000`) for high-contrast readability.
  - Global styles avoid universal `h1, h2 { color: white }` overrides, preserving layout hierarchy across all routes.

### B. Live AI Provider & RAG Retrieval
- **OpenAI Integration:** Configured in `src/lib/assistant/config.ts` via `AI_ASSISTANT_API_KEY || OPENAI_API_KEY` in gitignored `.env.local`. Verified live completion with model `gpt-4o-mini-2024-07-18`.
- **Live Assistant Badge:** Public chat widget header displays `"AI Assistant (Live)"` during live operation and `"Live Staff"` during staff takeover, replacing placeholder test mode labels.
- **Natural Language Grounding:** Robotic `"not published in our online catalog"` phrases completely removed from both LLM system prompt (`grounding.ts`) and deterministic engine (`mock-engine.ts`). Unverified pricing inquiries receive natural, helpful explanations outlining custom measurement factors, free laser measurements, and Newington showroom consultations.

### C. Constructive Budget & Sales Feature Verification
- **Budget Inquiry Handling:** Recognizing inquiries like *"My budget is $5,000; what can you do?"* as valid sales opportunities. The assistant outlines achievable project scopes (LVP/hardwood flooring, quartz/granite countertop transformation, or bathroom vanity refresh) and persists `statedBudget: "$5,000"` in conversation metadata rather than presenting an unauthorized quote.
- **Complaint & Urgent Routing:** Grievances and urgent callback requests are calmly acknowledged without promotional selling. The assistant collects customer contact details and flags the conversation with priority status in `assistant_action_records`.
- **Automated AI Reply Pause:** When a staff specialist activates live takeover, automated AI replies are paused while keeping the customer informed.

### D. Real-Time Chat & Console Synchronization
- **Incremental Cursor-Based Polling:** Both the public chat modal and CMS console implement incremental polling using cursor `after` (every 1.5s) to deliver incoming messages with < 3s latency without requiring external realtime infrastructure.
- **Draft & Focus Preservation:** Typing drafts (`inputText` and `staffReplyText`) and input focus are preserved across all background polls.
- **Smart Auto-Scroll:** The chat container automatically scrolls to the bottom only when the user is within 90px of the newest message; otherwise, a floating `"New messages ↓"` pill button is displayed.
- **Session Privacy & Security:** Server-enforced customer session isolation returns HTTP 403 Forbidden whenever an unauthorized visitor attempts to read or write to another customer's conversation without a matching session token or authenticated CMS session.

### E. Trustworthy Booking & Concurrency Protection
- **Capacity-One Concurrency Protection:** Verified transactional booking with concurrency collision tests (`scripts/verify-sales-assistant.mjs`). Exactly one concurrent session reserves an available slot; the losing session receives an honest unavailability notification.
- **Standard Showroom Phone Links:** Showroom phone links consistently route to `tel:+18607573330` with label `(860) 757-3330`.

### F. CMS Console Redesign
- **Conversation List:** Displays prominent badges: `COMPLAINT`, `URGENT`, `Awaiting Staff`, `Staff Active`, and `AI Active`, with stated budget, room, service, and assigned specialist.
- **Transcript Header:** Displays an Alert Banner for complaints and urgent requests with one-click `[✓ Acknowledge]` and `[Assign to Me]` buttons, alongside a compact Project Summary card.
- **Tab 4 ("Assistant Knowledge"):** Redesigned with a plain-English overview, CMS modules sync and health status table with `Retry Sync` buttons, a live Knowledge Retrieval Preview search tool, and expandable Advanced Technical Details.

### G. Test Suite & Verification Results
- **Automated Verification Suite:** 20/20 tests passing (`node scripts/verify-sales-assistant.mjs`).
- **TypeScript Typecheck:** Zero errors (`npm run typecheck` exited with code 0).
- **ESLint Quality Gate:** Zero errors (`npm run lint` exited with code 0).
- **Production Build:** Compiled successfully (`npm run build` exited with code 0; 87 static and dynamic routes generated).


1. **Deploy Search-Optimized AI Directives:**
   - Create `public/llms.txt` with verified KFD showroom, brand, material, and booking endpoint facts.
   - Update `src/app/robots.ts` with explicit rules allowing AI search indexers (`PerplexityBot`, `OAI-SearchBot`) while referencing `llms.txt`.
2. **Author Dedicated Brand, Material, and Service Area Routes:**
   - Scaffold the 6 cabinet brand pages (`/cabinets/schrock`, `/cabinets/cubitac`, etc.).
   - Scaffold countertop material subpages (`/countertops/quartz`, `/countertops/granite`, `/countertops/marble`).
   - Separate flooring routes (`/flooring/luxury-vinyl` and `/flooring/laminate`).
   - Author the 9 central CT town service area landing pages.
3. **Deploy Granular Schema.org JSON-LD:**
   - Add `FAQPage` schema on `/faq`, `BreadcrumbList` on all hierarchical routes, and `Product`/`Brand` schemas.
4. **Prepare Production Environment Specification:**
   - Provide clean `.env.production.example` documenting all necessary production environment keys (`DATABASE_URL`, `AI_ASSISTANT_API_KEY`, `RESEND_API_KEY`, `TWILIO_*`, `GOOGLE_*`) with zero hardcoded credentials.
