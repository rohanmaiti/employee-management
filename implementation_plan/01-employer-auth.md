# Step 1 — Employer auth

**Goal:** only allowlisted employers can sign in with Google and reach the portal shell.

## Data
- `employer_allowlist`: `email` (pk, stored lower-case), `note`, `added_at`.
- `employers`: `id`, `email` (unique), `name`, `language` (`en`|`bn`), `created_at`. Created on first successful login.

## Allowlist CLI (`app/cli.py`)
```bash
uv run python -m app.cli employer add someone@gmail.com --note "..."
uv run python -m app.cli employer list
uv run python -m app.cli employer remove someone@gmail.com
```
`remove` blocks future logins; it does not delete the employer's data.

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/auth/google/login` | Redirect to Google (scopes: `openid email profile`) |
| GET | `/auth/google/callback` | Verify ID token, check `email_verified` and allowlist, create/find employer, set session cookie, redirect to `/employer` |
| GET | `/auth/me` | Current user and role, or 401 |
| POST | `/auth/logout` | Clear session |

- Session: signed httpOnly cookie, `SameSite=Lax`, `Secure` in production, holding `{role, id}`.
- `get_current_employer` dependency used by every employer route. It re-checks the allowlist so a removed employer is locked out immediately.
- Non-allowlisted login redirects to `/login?error=not_allowed`.

## Web
- `/login` page with "Sign in with Google" and a "contact us to get access" message for refused accounts.
- Auth context built on `/auth/me`; route guard for `/employer/*`.
- Employer shell: sidebar with **Dashboard, Employees, Groups, Attendance, Payments** (placeholder pages), language switcher, logout.

## Tests
- Allowlisted email logs in; other email is refused; unverified email is refused.
- Removed employer's existing session stops working.
- Employer routes return 401 without a session.
- CLI add / list / remove.

## Done when
An allowlisted Google account lands on the employer shell, and any other account sees the "not allowed" message.
