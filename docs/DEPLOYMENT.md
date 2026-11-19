# Deployment (Coolify) — Kitchen & Flooring Depot

Staging-first Coolify plan (access status, clean DB, packs, rollback): **[COOLIFY.md](./COOLIFY.md)**.  
Staging inventory: **[staging-manifest.json](./staging-manifest.json)**.

## Tested runtime / dependencies

| Item | Version |
|------|---------|
| Node.js (Docker / `.nvmrc`) | **26.13.0** Active LTS |
| Node.js (local verify host) | **24.14.0** Maintenance LTS |
| Next.js | **16.4.6** |
| React / React DOM | **19.3.1** |
| TypeScript | **5.9.3** |
| Tailwind CSS | **4.3.3** |
| Zod | **4.6.7** |
| Nodemailer | **10.3.1** |
| sanitize-html | **2.18.1** |
| PostgreSQL (assistant) | **16** (`docker-compose.db.yml`) |

Production start (standalone image): `node server.js`  
Local production: `npm run build && npm run start`

## Coolify / Docker notes

1. Build with the included `Dockerfile` (multi-stage, Node 26.13.0).
2. Do **not** bake secrets into the image. Set env vars in Coolify.
3. Mount **one persistent volume at `/app/data`** covering:
   - `enquiries/` (quote leads)
   - `private-uploads/` (assistant photos)
   - `drafts/`, `backups/`, `sessions/`, `users.json`, `audit.json`
   - Never mount over `/app` itself.
4. Defaults in image: `ENQUIRY_DATA_DIR=/app/data/enquiries`.
5. Expose port `3000`. Terminate TLS at the proxy / Coolify HTTPS.
6. Entrypoint seeds **missing** content files only (`scripts/sync-initial-content.mjs`) — existing volume files are never overwritten.
7. Do **not** run `migrate-json-to-postgres.mjs --live` against a database that already holds live rows.

## PostgreSQL

Required production env:

- `DATABASE_URL` — managed Postgres (or Coolify Postgres) connection string
- `DATABASE_SSL=true` when the provider requires TLS
- `ASSISTANT_POSTGRES_ENABLED=true`

Apply schema (idempotent SQL in `migrations/001`–`004`):

```bash
npm run db:migrate
```

App boot also runs the same migration files via `ensurePgInitialized()` when Postgres is enabled. Image includes `./migrations`.

**Do not** re-import local JSON into production if Postgres already has live assistant data.

## Email

Quote notifications (`src/lib/mail.ts`) require:

- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`
- `QUOTE_NOTIFY_TO`, `QUOTE_NOTIFY_FROM` (optional overrides)

If SMTP is unset, enquiry is still **saved**; `notificationStatus=skipped`.

Assistant/staff email can use `RESEND_API_KEY` **or** the same SMTP settings (`src/lib/assistant/integrations.ts`).

## Backup and restore

| Asset | Backup | Restore |
|-------|--------|---------|
| PostgreSQL (`kfd_assistant`) | `pg_dump` (see `scripts/take-pre-cutover-backup.mjs`) | `psql` / `pg_restore` into target DB **before** pointing traffic |
| Enquiries + uploads + CMS runtime | Snapshot `/app/data` volume | Remount / extract volume; do not delete existing files |
| Published CMS JSON | Volume `/app/content` (if mounted) or image `content-init` seed | Prefer restore volume; seed only copies **missing** files |

Local pre-cutover helper (writes under gitignored `data/backups/`):

```bash
node scripts/take-pre-cutover-backup.mjs
```

Verify restore on a **non-production** database/volume before any cutover.

## Environment variables

See `.env.example` for placeholders only. Never commit `.env`, `.env.local`, or `.env.production`.

## Manual / unverified external controls

Do **not** claim these are enabled without access and verification:

- [ ] HTTPS certificate + redirect
- [ ] Coolify management access restricted
- [ ] Origin protection / allowlist
- [ ] Cloudflare WAF rules
- [ ] Cloudflare rate limiting
- [ ] Scheduled backup job for `/app/data` **and** Postgres + restore drill
- [ ] Production SMTP (or Resend) credentials set and test email sent
- [ ] Production `DATABASE_URL` + `ASSISTANT_POSTGRES_ENABLED=true` + migrations applied
