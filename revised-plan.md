# Employee Management System — Revised Plan

Revision of `plan.md`. Items marked **(assumed)** are my additions where nothing was specified; items under [Open questions](#7-open-questions) still need a decision. Step-by-step build instructions live in [`implementation_plan/`](implementation_plan/README.md).

## 1. Product summary

A web app for small employers to manage workers: who works for them, attendance, hourly wages with overtime, and cash payments.

| User | How they get access | What they do |
|---|---|---|
| **Employer** | Contacts us; we add their email to the allowlist with a CLI script. Signs in with Google (OAuth2). | Manages employees, groups, attendance, payments; sees a dashboard. |
| **Employee** | Exists only once an employer has added them. Can sign in to the employee portal only while linked to at least one employer. | Read-only view of their own attendance and payments, per employer. **(assumed)** |

Rules:

- An employee can work under several employers. Employee identity is global; the relationship to each employer is separate.
- When an employer adds an employee whose phone or email already exists, they are shown "this person already exists" and can link them without re-entering details.
- **Wages are hourly.** Each employee has an **hourly rate**, an **overtime (OT) rate per hour** and **working hours** per day. If the OT rate is empty it equals the hourly rate. There are no default OT hours: when attendance is recorded, regular hours are prefilled from the working hours and OT hours from 0, and both can be edited for that day.
- **Group members are locked to the group's terms.** Only employees with no group have their own rate, OT rate and working hours. Removing someone from a group copies the group's current terms onto them as their own.
- An employee is in **at most one group** per employer; adding someone who is already in a group is rejected.
- **Attendance is present or absent only** (no leave). Everyone not marked present is absent. **Only today** (Asia/Kolkata) can be marked or edited; past days are read only.
- **Payments are final.** They cannot be edited, deleted or voided from the UI; the review step warns before confirming.
- Payment can be made to one employee or to a whole group. Method is cash only for now; the method is a field so UPI etc. can be added later.
- **Advances are allowed.** An employer can pay more than what is due; the employee's profile then shows the excess as **Overpaid / Surplus**, and it is absorbed by future earnings.
- After a payment, the employee is notified at no cost to us (see Phase 7).
- The UI is available in **English and Bengali**.

### Employer portal sections

1. **Dashboard** — summary cards (total money paid, total due, active employees, today's attendance; no overpaid card), a chart of monthly earned vs paid for the last 6 months, recent payments and highest dues.
2. **Employees**
3. **Groups**
4. **Attendance**
5. **Payments**

## 2. Tech stack

| Layer | Choice |
|---|---|
| Frontend | React + TypeScript + Vite, React Router, TanStack Query, Tailwind + shadcn/ui, Recharts, react-i18next |
| Backend | FastAPI (Python 3.12), SQLAlchemy 2.0, Alembic, Pydantic v2, Typer (CLI) |
| Database | PostgreSQL |
| Auth | Google OAuth2 (Authlib) → our own session in an httpOnly cookie |
| API contract | FastAPI's OpenAPI schema → generated TypeScript client |
| Tooling | `uv` + ruff + pytest (API); `pnpm` + eslint + vitest (web); Docker Compose for local Postgres |

## 3. Monorepo layout

```
employee-management/
├── apps/
│   ├── api/                  # FastAPI
│   │   ├── app/
│   │   │   ├── main.py
│   │   │   ├── cli.py        # employer allowlist management
│   │   │   ├── core/         # config, db session, security
│   │   │   ├── models/
│   │   │   ├── schemas/
│   │   │   ├── routers/      # auth, employees, groups, attendance, payments, dashboard
│   │   │   └── services/     # wage calc, balances, notifications
│   │   ├── alembic/
│   │   ├── tests/
│   │   └── pyproject.toml
│   └── web/                  # React
│       ├── src/
│       │   ├── api/          # generated client
│       │   ├── features/     # auth, dashboard, employees, groups, attendance, payments
│       │   ├── components/
│       │   ├── locales/      # en.json, bn.json
│       │   └── routes/       # /employer/*, /employee/*
│       └── package.json
├── implementation_plan/      # one file per build step
├── docker-compose.yml
├── Makefile
├── .env.example
└── README.md
```

One web app serves both portals under `/employer` and `/employee`, split by role after login.

## 4. Data model

```
employer_allowlist   email (pk), note, added_at            # managed by CLI script
employers            id, email (unique), name, language,
                     enable_group_features (default true; set by CLI), created_at
employees            id, name, phone (unique), email (unique, nullable),
                     aadhaar_number (nullable, encrypted), aadhaar_last4 (nullable),
                     language, created_at
groups               id, employer_id, name, color, rate, ot_rate (nullable),
                     work_hours, created_on, created_at
group_events         id, group_id, kind (created|update|members), title, note,
                     changes, created_at                      # settings history
employments          id, employer_id, employee_id, group_id (nullable),
                     rate, ot_rate, work_hours
                                         (own terms; used only when group_id is null)
                     status, joined_at
                     UNIQUE (employer_id, employee_id)
attendance           id, employment_id, date, status (present|absent),
                     regular_hours, overtime_hours, rate, ot_rate, earned_amount
                     UNIQUE (employment_id, date)
payment_batches      id, employer_id, group_id, note, created_at   # one group payout
payments             id, employment_id, amount, method ('cash'), paid_at,
                     batch_id (nullable), note, voided_at (nullable, kept for later)
notifications        id, payment_id, channel, status, error, sent_at
```

Notes:

- `employments` is the core table: wage, attendance and payments all hang off the employer–employee link, never off the global employee. This keeps one employer's data invisible to another.
- **Effective terms** = the group's if `group_id` is set (`ot_rate` = `group.ot_rate ?? group.rate`), otherwise the employment's own (`ot_rate` empty = same as the rate).
- **Hours are entered, not derived.** `regular_hours` and `overtime_hours` are two separate inputs on each attendance record; regular hours are prefilled from `work_hours`, OT hours from 0, and both are editable for today.
- **Earnings are frozen per day.** When attendance is saved, the effective `rate` and `ot_rate` are copied onto the row and `earned_amount` is computed and stored. Changing terms later does not rewrite history; editing today's attendance recomputes today only.
  - `earned_amount = regular_hours × rate + overtime_hours × ot_rate`
- **Balance** per employment = Σ `earned_amount` − Σ non-voided payments. Positive = pending; negative = overpaid/advance. There are no pay periods to close; it is a running ledger, which is what makes advances work naturally. No void exists yet, so `voided_at` is always null, but sums still ignore voided rows.
- `attendance.status` is `present | absent`; absent rows have 0 hours and 0 earned. Writes are accepted only for today's date (Asia/Kolkata); any other date returns 409.
- A group payout creates one `payment_batches` row plus one `payments` row per included member.
- Money is stored as `NUMERIC(12,2)`, never float.
- Aadhaar: the full 12-digit number is stored, encrypted at rest (application-level, key from env), with `aadhaar_last4` kept for display and search. Only `GET /employees/{id}` returns the full number (revealed by Show on the profile); everywhere else gets the masked form `XXXX XXXX 1234` (decided 6 Dec 2026; see `design/employer-panel/SPEC.md` D8).
- The approved employer-panel design and its API are in `design/employer-panel/SPEC.md`; decisions D1–D10 there are reflected here.

## 5. Employer allowlist

The allowlist is a database table managed by a CLI script, so adding an employer needs no redeploy:

```bash
uv run python -m app.cli employer add someone@gmail.com --note "Shop on MG Road"
uv run python -m app.cli employer list
uv run python -m app.cli employer remove someone@gmail.com
uv run python -m app.cli employer groups someone@gmail.com off   # or: on
```

**Group features** are a per-employer permission (`employers.enable_group_features`, on by default). Turned off, the employer sees no Groups tab and no group filters, columns, pickers or group payouts, and the API returns 404 for every group route and action. Past group payouts stay in the payment history. The CLI refuses to turn groups off while anyone is still in a group; `--ungroup-members` takes them out first, and each keeps the group's current terms as their own. Groups and their history are kept, so turning groups back on restores them. If the employer hasn't signed in yet, the command creates their account and the first login fills in the name.

The script is run against the production database by us. An admin web page can replace it later without changing the table.

## 6. Build phases

Details for each are in [`implementation_plan/`](implementation_plan/README.md).

| # | Phase | Result |
|---|---|---|
| 0 | Scaffold | Monorepo runs locally; i18n wired with English + Bengali |
| 1 | Employer auth | Allowlisted Google accounts reach the portal shell |
| 2 | Employees | Add, link existing, list, edit (own terms), deactivate |
| 3 | Groups and wage terms | Groups with colour, wage terms and settings history; members locked to group terms; global search |
| 4 | Attendance | Today-only present/absent marking with regular and OT hours; earnings frozen |
| 5 | Payments | Pay individual or group; balances; advances; payments feed |
| 6 | Dashboard | Cards, chart, recent payments, highest dues |
| 7 | Notifications | Employee notified after payment |
| 8 | Employee portal | Employees see their own records |
| 9 | Hardening and deploy | Tests, CI, free-tier deployment |

## 7. Open questions

1. **How do employees log in?** Phone is their only required field, but SMS OTP costs money and in India needs DLT registration. Suggested: Google login matched on email, plus phone + a PIN handed over by the employer for employees without email.
2. **Automatic WhatsApp after payment.** Email can be fully automatic and free. Automatic WhatsApp is either paid (official API, small per-message fee) or unofficial (linking a personal WhatsApp; free but against WhatsApp's terms and the number can be banned). Phase 7 is designed so either can be plugged in; the default is automatic email + a one-tap "Send on WhatsApp" button.