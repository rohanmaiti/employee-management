# Step 2 — Employees

**Goal:** an employer can add employees, link ones that already exist in the system, and manage their own list.

## Data
- `employees`: `id`, `name`, `phone` (unique), `email` (unique, nullable), `aadhaar_last4` (nullable), `language` (`en`|`bn`, default `bn`), `created_at`.
- `employments`: `id`, `employer_id`, `employee_id`, `group_id` (nullable, used in Step 3), `hourly_rate`, `default_work_hours`, `default_ot_hours` (all nullable, used in Step 3), `status` (`active`|`inactive`), `joined_at`. Unique on (`employer_id`, `employee_id`).

Phone numbers are normalised to E.164 (`+91XXXXXXXXXX`) before storing or searching. Emails are lower-cased.

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/employees/lookup?phone=&email=` | Does this person already exist? Returns name + masked phone only |
| POST | `/employees` | Create a new employee and link to me, or link an existing one by `employee_id` |
| GET | `/employees?search=&status=&group_id=` | My employees (paginated) |
| GET | `/employees/{employment_id}` | Profile |
| PATCH | `/employees/{employment_id}` | Edit |
| POST | `/employees/{employment_id}/deactivate` · `/reactivate` | Unlink without deleting history |

Rules:
- Lookup returns the minimum needed to confirm identity, so the endpoint cannot be used to harvest details of other employers' workers.
- Creating with a phone or email that already exists returns 409 with the existing `employee_id`, so the UI can offer to link.
- Shared fields (name, phone, email, Aadhaar) belong to the global employee. An employer who linked an existing person can edit only their own employment, not the shared identity. **(assumed)**
- Linking someone already linked to this employer returns the existing employment (reactivating it if inactive).

## Web
- Employees list: search, status filter, "Add employee".
- Add form: phone first. On blur, call lookup:
  - found → popup "This person is already in the system: *Name*. Add them?" → one click links them.
  - not found → show the rest of the form (name, email, Aadhaar last 4, language).
- Profile page: details, status, placeholders for wage, attendance and payments tabs.

## Tests
- Create, duplicate phone → 409, link existing.
- Two employers link the same employee; each sees only their own employment.
- Employer A gets 404 on employer B's employment id.
- Deactivate keeps the row; reactivating restores it.

## Done when
Two different employers can each add the same phone number, the second one gets the "existing employee" popup, and neither can see the other's record.
