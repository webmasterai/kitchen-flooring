# Coolify configuration — Kitchen & Flooring Depot (staging first)

**Do not change the main domain / WordPress DNS until staging passes.**

## Access status

| Check | Result |
|-------|--------|
| Coolify server/project API or panel for this app | **Not verified** (no `COOLIFY_*` credentials in environment; no project URL supplied; no Coolify containers locally) |
| Public `coolify.io` / `app.coolify.io` | Reachable marketing/app sites only — **not** project access |
| Live `kitchenflooringdepot.com` | WordPress — **unchanged**; leave DNS as-is |

An unreachable or unauthenticated Coolify target is **not verified**, not assumed missing forever.

---

## Staging-first rules

1. Deploy Next.js to a **staging hostname only**.
2. Keep WordPress on the apex/www until staging sign-off.
3. Database: **migrations only**, then optional **knowledge seed**.  
   **Do not** import local chats, appointments, users, enquiries, or test data.
4. Secrets: generate in deploy environment / gitignored file; load via Coolify UI. **Never paste secrets into chat.**
5. API keys and SMTP: enter only in Coolify secure env UI.

---

## Verified local rehearsal (clean DB)

| Step | Result |
|------|--------|
| Create empty DB `kfd_staging_clean` | OK |
| `npm run db:migrate` / `scripts/migrate-db.mjs` | Exit **0** — 14 assistant tables |
| Business row counts after migrate | conversations/messages/appointments/enquiries/usage = **0** |
| `scripts/seed-knowledge-only.mjs` | RAG chunks only; chats/appts remain **0** |
| `scripts/generate-deploy-secrets.mjs` | Writes `data/backups/.deploy-secrets.env` (gitignored); values **not** printed |
| `scripts/prepare-staging-manifest.mjs` | Writes `docs/staging-manifest.json` |

---

## Coolify app (when access is verified)

| Field | Value |
|-------|--------|
| Type | Dockerfile |
| Dockerfile | `Dockerfile` |
| Port | `3000` |
| Domain | **staging FQDN only** (user-provided) |
| Volume | `kfd-app-data` → `/app/data` |
| Optional volume | `kfd-app-content` → `/app/content` |
| Postgres | PostgreSQL 16, new empty DB (e.g. `kfd_assistant`) |

### Env (non-secret defaults + placeholders)

Set in Coolify UI (merge generated secrets file locally; do not commit):

- `NEXT_PUBLIC_SITE_URL=https://<STAGING_HOST>`
- `DATA_DIR=/app/data`
- `ENQUIRY_DATA_DIR=/app/data/enquiries`
- `ASSISTANT_POSTGRES_ENABLED=true`
- `DATABASE_URL=<staging Postgres>`
- `DATABASE_SSL=<per provider>`
- `AI_MONTHLY_BUDGET_USD=25`
- `NEXT_PUBLIC_AI_ASSISTANT_ENABLED=true` (or `false` until smoke passes)
- `AI_ASSISTANT_PROVIDER=openai` or `mock` for safe first boot
- `AI_ASSISTANT_MODEL=gpt-4o-mini`
- `AI_ASSISTANT_API_KEY` → Coolify UI only
- `SMTP_*` / `RESEND_API_KEY` / `QUOTE_NOTIFY_*` → Coolify UI only
- `ADMIN_SESSION_SECRET` / `IP_HASH_SALT` → from generated secrets file
- `ADMIN_INITIAL_EMAIL` / `ADMIN_INITIAL_PASSWORD` / `ADMIN_INITIAL_NAME` → Coolify UI only (entrypoint bootstrap)

---

## Approved packs (ship) vs excluded (never auto-import)

| Pack | Source | Action |
|------|--------|--------|
| CMS JSON | `content/**/*.json` | Included in image / content-init seed (missing files only) |
| Media | `public/media/**` | Included in image |
| RAG knowledge | `data/knowledge-chunks.json` | Seed with `scripts/seed-knowledge-only.mjs` after migrations |
| Admin user | Coolify `ADMIN_INITIAL_*` | Bootstrap on first boot; **do not** copy `data/users.json` |
| Chats / appointments / enquiries / uploads | local runtime | **Excluded** |

Manifest: `docs/staging-manifest.json`.

---

## Staging procedure (after Coolify access + hostname)

1. Create staging app + `/app/data` volume + empty Postgres 16.  
2. Paste non-secret env + secrets from Coolify UI / generated file.  
3. Deploy image; confirm migrations on boot (or run `node scripts/migrate-db.mjs`).  
4. Exec knowledge seed only (optional): `node scripts/seed-knowledge-only.mjs`.  
5. Confirm admin login via bootstrap env.  
6. Smoke: `/` 200, quote save on volume, assistant (if enabled), budget $25.  
7. Email test via Coolify-configured SMTP/Resend.  
8. **Only then** plan apex DNS cutover (separate change window).

### Rollback (staging)

Redeploy previous image; keep volume; restore Postgres dump if needed. WordPress/DNS untouched.

---

## Remaining information you must provide

1. **Coolify access** — panel/API URL + auth (token or login) for the real server/project  
2. **Staging hostname** — FQDN for this Next app only (apex/www stay on WordPress)  
3. Confirm staging Postgres will be created in Coolify (or provide connection via Coolify UI)  
4. Enter **OpenAI** (or choose `mock` first) and **SMTP/Resend** in Coolify env UI — not in chat  
5. Enter **admin bootstrap** email/password in Coolify env UI — not in chat  
6. Confirm monthly budget **$25** or state another amount  

No deployment or DNS changes until (1) and (2) are available and verified.
