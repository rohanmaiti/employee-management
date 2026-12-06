# Step 2 — Employees

**Goal:** an employer can add employees, link ones that already exist in the system, give employees without a group their own wage terms, and manage their own list. Screens and API follow `design/employer-panel/SPEC.md` §4.2–4.4 and §6.1.

## Data
- `employees`: `id`, `name`, `phone` (unique), `email` (unique, nullable), `aadhaar_number` (12 digits, nullable, encrypted at rest — application-level, key from env), `aadhaar_last4` (nullable, kept for display and search), `language` (`en`|`bn`, default `bn`), `created_at`.
- `employments`: `id`, `employer_id`, `employee_id`, `group_id` (nullable, used in Step 3), own terms `rate`, `ot_rate` (nullable = same as rate), `work_hours`, `status` (`active`|`inactive`), `joined_at`. Unique on (`employer_id`, `employee_id`).
- No `default_ot_hours`: OT always prefills as 0 (drop the column in a migration, or leave it nullable and unused).
- Migration: existing `aadhaar_last4` values stay in `aadhaar_last4`; `aadhaar_number` is added alongside.

Phone numbers are normalised to E.164 (`+91XXXXXXXXXX`) before storing or searching. Emails are lower-cased.

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/employees/lookup?phone=` | Drives the add-modal states: not found / in the system (name, masked phone, email, masked Aadhaar) / `match.employment_id` set = already my employee |
| POST | `/employees` | Create (`EmployeeCreate`) or link (`EmployeeLink`), with `group_id`, `rate`, `ot_rate`, `work_hours` and `joined_at` in the same call |
| GET | `/employees?search=&status=&group_id=&page=&page_size=` | My employees; `group_id=none` = no group. Each item has `effective_terms`, `balance` and `today_status` (`present`/`absent`) |
| GET | `/employees/{employment_id}` | Profile: adds `effective_terms`, `earned_total`, `paid_total`, `balance`, `payments_count`, `last_payment_date`, and the full `aadhaar_number` |
| PATCH | `/employees/{employment_id}` | Edit, including `group_id`, `rate`, `ot_rate` and `work_hours` |
| POST | `/employees/{employment_id}/deactivate` · `/reactivate` | Unlink without deleting history |

`effective_terms`: `{ rate, ot_rate, work_hours, source: "group" | "own", group: {id, name, color} | null }`. Until Step 3 every employee is `source: "own"`. Balance, today's status and payment totals read 0 / absent / none until Steps 4–5 add attendance and payments.

Rules:
- Lookup returns the minimum needed to confirm identity, so the endpoint cannot be used to harvest details of other employers' workers.
- Creating with a phone or email that already exists returns 409 with the existing `employee_id`, so the UI can offer to link.
- Shared fields (name, phone, email, Aadhaar) belong to the global employee. An employer who linked an existing person can edit only their own employment, not the shared identity. **(assumed)**
- Linking someone already linked to this employer returns the existing employment (reactivating it if inactive).
- Aadhaar is exactly 12 digits if given. Responses carry `aadhaar_masked` (`XXXX XXXX 1234`) everywhere; only `GET /employees/{id}` also returns `aadhaar_number`. Never log it.
- Without a group, `rate` and `work_hours` are required; `ot_rate` is optional. `work_hours` defaults to 8.
- `joined_at` defaults to today and cannot be in the future.
- Term changes apply from the next attendance; past days are unchanged.

## Web
- Employees list: search by name or phone, group select (All / each group / No group), Active / Inactive / All segmented control (default Active). Columns: employee (avatar, name, phone), group chip, rate / hr, OT rate / hr, work hrs, today, due. Fetch with `page_size=100`, no pager. Mobile list layout per SPEC §4.2.
- **Add / Edit employee modal** (replaces the `employees/new` page): phone first with live lookup on every keystroke —
  - already my employee → warning banner with "Open their profile", every field and the save button disabled;
  - in the system, not mine → personal details hidden, "Existing person found" card, button **Link employee**;
  - not found → normal create, then personal details (name, email, Aadhaar auto-formatted `1234 5678 9012`), group & wage terms (Rate / hr, Overtime rate / hr mirroring the rate until edited, Work hours / day default 8), and joining date (create only).
- Profile page: profile card (masked Aadhaar with Show / Hide, Edit, Deactivate with confirm / Reactivate), the 3 summary cards (due, total paid, wage terms). The calendar and payments cards arrive in Steps 4–5.

## Tests
- Create, duplicate phone → 409, link existing.
- Create with own terms; missing rate or work hours without a group → 422; future `joined_at` rejected.
- Aadhaar is stored encrypted, returned in full only from the profile, masked in list and lookup.
- Two employers link the same employee; each sees only their own employment.
- Employer A gets 404 on employer B's employment id (every route).
- Deactivate keeps the row; reactivating restores it.

## Done when
Two different employers can each add the same phone number, the second one gets the "existing person found" state and links them, neither can see the other's record, and the profile shows the employee's own terms and masked Aadhaar with Show.
