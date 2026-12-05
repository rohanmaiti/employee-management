# Employee Management System

Web app for small employers to manage workers: employees, groups, attendance, hourly wages with overtime, and cash payments. Two portals: employer and employee.

## Where things are

- `revised-plan.md` — product overview, data model, open questions. Source of truth for behaviour.
- `implementation_plan/NN-*.md` — one file per build step, done in order. Read the step's file before working on it; finish its "Done when" check before starting the next.
- `plan.md` — the original rough overview. Do not edit.

The project is built part by part. Do not build ahead of the current step.

## Stack and layout

Monorepo:

- `apps/api` — FastAPI, Python 3.12, SQLAlchemy 2.0, Alembic, Pydantic v2, Typer CLI, PostgreSQL. Managed with `uv`; ruff and pytest.
- `apps/web` — React, TypeScript, Vite, React Router, TanStack Query, Tailwind + shadcn/ui, Recharts, react-i18next. Managed with `pnpm`; eslint and vitest.

## Commands

Defined in the root `Makefile` (created in Step 0):

- `make dev` — Postgres, API and web together
- `make test` / `make lint`
- `make migrate` / `make migration name=...`
- `make gen-client` — regenerate the TypeScript client from the API's OpenAPI schema
- `uv run python -m app.cli employer add|list|remove <email>` — employer allowlist (run from `apps/api`)

## Domain rules

- **Tenant isolation.** `employees` are global; everything an employer does hangs off `employments` (the employer–employee link). Every employer query is scoped to the logged-in employer, and another employer's row returns 404, not 403.
- **Employer access** is by Google OAuth and only for emails in the `employer_allowlist` table, managed by the CLI script.
- **Wages are hourly.** Terms are hourly rate, default working hours and default OT hours, set on the employment or inherited from its group (own value wins).
- **Attendance hours are entered, not derived.** `regular_hours` and `overtime_hours` are separate inputs, prefilled from the defaults and editable per record.
- **Earnings are frozen per day:** `earned_amount = (regular_hours + overtime_hours) × rate` (OT is paid at the same hourly rate; there is no overtime multiplier), computed and stored when the attendance row is saved. Later wage changes never rewrite past rows.
- **Balance** = Σ earned − Σ non-voided payments, computed in SQL, never stored. Positive is pending; negative is overpaid/surplus (advances are allowed).
- **Payments are immutable.** No edit or delete; corrections are a void plus a new payment. Method is an enum with only `cash` for now.
- **Notifications never block a payment.** They run after commit, behind a channel interface.
- **Aadhaar:** store the full 12-digit number, encrypted at rest; show it masked (`XXXX XXXX 1234`) except on the employee profile's Show. Never log phone numbers or Aadhaar digits.

## Conventions

- API routes live under `/api/v1`. The web app always calls the API on its own origin via `/api` (dev proxy locally, host proxy in production).
- Money uses `Decimal` / `NUMERIC(12,2)`, never float.
- Phone numbers are normalised to E.164 before storing or searching; emails are lower-cased.
- Every schema change gets an Alembic migration in the same change.
- After changing API routes or schemas, run `make gen-client`; do not hand-write API types in the web app.
- Every user-facing string goes through `t()` and is added to both `src/locales/en.json` and `bn.json` (English and Bengali).
- Each step adds pytest tests for its API, including the "other employer gets 404" case for every new route.
