# Employee Management System

Web app for small employers to manage workers: employees, groups, attendance, hourly wages with overtime, and cash payments. Two portals: employer and employee.

## Where things are

- `revised-plan.md` — product overview, data model, open questions. Source of truth for behaviour.
- `implementation_plan/NN-*.md` — one file per build step, done in order. Read the step's file before working on it; finish its "Done when" check before starting the next.
- `design/employer-panel/SPEC.md` + `employer-panel-design.html` — the approved employer-portal design, business rules and API. Its D1–D10 decisions are already reflected here and in the plans.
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
- `uv run python -m app.cli employer groups <email> on|off [--ungroup-members]` — group features per employer

## Domain rules

- **Tenant isolation.** `employees` are global; everything an employer does hangs off `employments` (the employer–employee link). Every employer query is scoped to the logged-in employer, and another employer's row returns 404, not 403.
- **Employer access** is by Google OAuth and only for emails in the `employer_allowlist` table, managed by the CLI script.
- **Group features are per employer.** `employers.enable_group_features` (default true) is set only by an admin with the CLI. When false, every `/groups` route and every group action (a `group_id` on employees, filters, group payouts) returns 404; search returns no groups and the dashboard's group count is 0. `/auth/me` carries the flag, and the web app hides the Groups tab and every group filter, column, picker and payout through `useGroupsEnabled()`. Past group payouts stay readable in payment history. The CLI refuses to turn groups off while anyone is in a group, unless `--ungroup-members` takes them out (they keep the group's terms). Groups themselves are kept, so turning groups back on restores them.
- **Wages are hourly.** Terms are hourly rate, OT rate per hour (`ot_rate`; empty means the same as the rate) and working hours per day. There are no default OT hours.
- **Group members are locked to the group's terms.** Effective terms are the group's if `group_id` is set, otherwise the employment's own. An employment is in at most one group; adding one that already has a group is 409. Removing someone from a group copies the group's current terms onto their employment.
- **Attendance is `present` or `absent` only** (no leave); everyone not marked present is absent, with 0 hours and 0 earned. **Only today** (Asia/Kolkata) can be marked or edited; writes for any other date return 409.
- **Attendance hours are entered, not derived.** `regular_hours` and `overtime_hours` are separate inputs, prefilled from the working hours and 0, and editable per record.
- **Earnings are frozen per day:** `earned_amount = regular_hours × rate + overtime_hours × ot_rate`, with `rate` and `ot_rate` copied onto the attendance row when it is saved. Later term changes never rewrite past rows.
- **Balance** = Σ earned − Σ non-voided payments, computed in SQL, never stored. Positive is pending; negative is overpaid/advance (advances are allowed).
- **Payments are immutable and final.** No edit, delete or void: there is no void endpoint or button. `payments.voided_at` stays in the schema for later, and every sum ignores voided rows. Method is an enum with only `cash` for now. A group payout is one `payment_batches` row plus one payment per member.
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
