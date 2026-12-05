# Employee Management API

FastAPI app. Run everything from the repo root with `make dev`; see the root `Makefile`.

## Employer sign-in (Google)

1. In Google Cloud Console → APIs & Services → Credentials, create an **OAuth client ID** of type *Web application*.
2. Add the authorised redirect URI `http://localhost:5173/api/v1/auth/google/callback`
   (in production: `<WEB_ORIGIN>/api/v1/auth/google/callback`). The browser only talks to the web origin, which proxies `/api`.
3. Put the client ID and secret in the repo-root `.env` as `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
4. Allowlist the employer's email (run from `apps/api`):

```bash
uv run python -m app.cli employer add someone@gmail.com --note "Shop on MG Road"
uv run python -m app.cli employer list
uv run python -m app.cli employer remove someone@gmail.com
```

`remove` locks the employer out immediately (their session stops working) but keeps their data.
