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
- Scheduled `pg_dump` via a GitHub Actions cron to private storage, since free database tiers have limited backup history.
- Uptime ping on `/api/v1/health`; this also reduces cold starts on a sleeping free instance.

Free-tier limits change; re-check each provider's current terms before relying on them. A sleeping API means the first request after idle can take up to a minute.

## Done when
- CI is green on every push.
- A new employer can be allowlisted with the script and complete the full flow in production: add employee → mark attendance → pay → employee receives the receipt and sees it in their portal.
