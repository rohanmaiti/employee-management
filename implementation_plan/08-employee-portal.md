# Step 8 — Employee portal

**Goal:** an employee linked to at least one employer can sign in and see their own records.

> The login method is still an open question (overview, question 1). This step is written for the suggested approach: Google login matched on email, plus phone + PIN for employees without email. Confirm before building.

## Auth
- **Google:** same OAuth flow as employers with `role=employee`. The verified Google email must match `employees.email`.
- **Phone + PIN:** the employer taps "Generate login PIN" on the employee profile; a 6-digit PIN is shown once and stored hashed (argon2). The employee signs in with phone + PIN and is made to choose a new PIN on first login. Five failed attempts lock PIN login until the employer regenerates it.
- Either way, login is refused unless the employee has at least one **active** employment.
- Someone who is both an employer and an employee chooses which portal to enter; the session carries one role at a time.

Data: `employees.pin_hash`, `pin_must_change`, `pin_failed_attempts`.

## API (all read-only, scoped to the logged-in employee)
| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/employee/pin-login` · `/auth/employee/change-pin` | PIN auth |
| POST | `/employees/{employment_id}/pin` | Employer generates a PIN |
| GET | `/me/employers` | Employers I work for, with my balance at each |
| GET | `/me/employers/{employment_id}/attendance?month=` | My attendance and earnings |
| GET | `/me/employers/{employment_id}/payments` | My payments |
| GET | `/me/employers/{employment_id}/ledger` | Running balance |
| PATCH | `/me` | Change my language |

## Web
- `/employee/login`: Google button and phone + PIN form.
- `/employee`: employer picker (skipped when there is only one).
- Per employer: balance card (Pending / Overpaid), month attendance with working hours and OT hours, payments list.
- Mobile-first layout; defaults to the employee's saved language (Bengali by default).
- Anything group-related (e.g. a group name or "Group payout" label) follows that employer's `enable_group_features`: hide it when the employer has groups off.

## Tests
- Login refused with no active employment; allowed again after reactivation.
- Employee sees only their own employments; cannot reach `/employees/*` employer routes.
- PIN: wrong PIN, lockout, forced change, regenerate.
- Deactivated by one employer but active with another: still logs in, sees history only for active ones. **(assumed)**

## Done when
An employee working for two employers can sign in on a phone and see separate attendance, payments and balance for each.
