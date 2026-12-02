# Step 9 — Hardening and deploy

**Goal:** the app is safe to put in front of real employers and runs on free tiers.

## Hardening
- **Isolation test suite:** for every employer route, employer A requesting employer B's ids gets 404. Same for employee routes.
- Rate limiting on auth and PIN endpoints (slowapi).
- CSRF: `SameSite=Lax` cookie plus an `Origin` header check on all non-GET requests.
- Security headers, strict CORS (only the web origin), request size limit.
- Structured logging with request ids; no phone numbers or Aadhaar digits in logs.
- Translation check script: every key in `en.json` exists in `bn.json`.
- Seed script for demo data.

## CI (GitHub Actions)
- API: ruff, pytest against a Postgres service container, Alembic "no pending model changes" check.
- Web: eslint, type-check, vitest, build.
- Generated client is up to date with the API schema.

## Deployment (free tier)
| Part | Host | Notes |
|---|---|---|
| Web | Cloudflare Pages (or Vercel / Netlify) | Static build of `apps/web` |
| API | Render free web service (or Google Cloud Run) | Docker image of `apps/api`; sleeps when idle |
| Database | Neon free Postgres | Use the pooled connection string |
| Email | Gmail SMTP or a transactional free tier | For Step 7 |

- **Same-origin API:** proxy `/api/*` from the web host to the API (Pages Function or a rewrite rule), so the session cookie is first-party and browsers do not block it.
- Migrations run as a release step: `alembic upgrade head` before the new API version starts.
- Allowlist script runs from a laptop against the production `DATABASE_URL`.
- Google OAuth: add the production redirect URI and publish the consent screen.
- Backups and storage alerts: see the next section.
- Uptime ping on `/api/v1/health`; this also reduces cold starts on a sleeping free instance.

## Backups and storage alerts (free)

One scheduled GitHub Actions workflow (`.github/workflows/db-maintenance.yml`, nightly) does both jobs. Secrets: `DATABASE_URL`, `BACKUP_PASSPHRASE`, object-storage keys.

### Backup
1. `pg_dump --format=custom` of the production database.
2. Encrypt the dump (`gpg --symmetric` with `BACKUP_PASSPHRASE`); it contains phone numbers and wages.
3. Upload to a private object-storage bucket on a free tier (Cloudflare R2 or Backblaze B2), named by date.
4. Retention: keep 7 daily, 4 weekly and 12 monthly dumps; delete the rest.
5. Weekly: restore the latest dump into a throwaway Postgres container in the workflow and check row counts, so we know the backups actually restore.

The backup lives with a different provider from the database, so losing the database account does not lose the backup. The database host's own point-in-time restore is a second, shorter-lived safety net.

`docs/restore.md` documents recovery: create a new database, `pg_restore` the latest dump, point `DATABASE_URL` at it, redeploy.

### Storage alert
The same workflow runs `SELECT pg_database_size(current_database())` and compares it with `DB_SIZE_LIMIT_MB` (the free-tier cap):

- ≥ 70% → warning email to us.
- ≥ 85% → urgent email, and the workflow is marked failed.

A failed workflow (backup error or the 85% threshold) also triggers GitHub's own failure email, so alerts work even if our SMTP is down. `uv run python -m app.cli db status` prints the current size and percentage on demand.

When the limit is close: move to the host's paid tier, or migrate by restoring the latest dump into a larger database. No application change is needed either way.

Free-tier limits change; re-check each provider's current terms before relying on them. A sleeping API means the first request after idle can take up to a minute.

## Done when
- CI is green on every push.
- A new employer can be allowlisted with the script and complete the full flow in production: add employee → mark attendance → pay → employee receives the receipt and sees it in their portal.
