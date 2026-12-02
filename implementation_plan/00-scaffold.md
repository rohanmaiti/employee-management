# Step 0 — Scaffold

**Goal:** an empty but fully wired monorepo that runs locally with one command.

## Tasks

### Repo
- `git init`, `.gitignore` (Python, Node, `.env`), `README.md` with setup steps.
- `docker-compose.yml` with PostgreSQL 16 and a named volume.
- `.env.example`: `DATABASE_URL`, `SESSION_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `WEB_ORIGIN`.
- `Makefile`: `dev`, `api`, `web`, `migrate`, `migration name=...`, `test`, `lint`, `gen-client`.

### API (`apps/api`)
- `uv init`; dependencies: fastapi, uvicorn, sqlalchemy, alembic, psycopg, pydantic-settings, authlib, itsdangerous, typer, httpx; dev: pytest, ruff.
- `app/core/config.py` (pydantic-settings), `app/core/db.py` (engine, session dependency).
- `app/main.py` with CORS for `WEB_ORIGIN` and `GET /api/v1/health` that checks the database.
- Alembic initialised and pointed at the SQLAlchemy metadata; an empty first migration runs.
- `app/cli.py` Typer entry point (commands added in Step 1).
- pytest fixture providing a transactional test database.

### Web (`apps/web`)
- Vite + React + TypeScript; Tailwind + shadcn/ui; React Router; TanStack Query.
- Dev proxy: `/api` → `http://localhost:8000`, so the browser always talks to one origin.
- `openapi-typescript` + `openapi-fetch` generating `src/api/schema.d.ts` from the running API.
- **i18n:** react-i18next with `src/locales/en.json` and `bn.json`, a language switcher in the layout, choice persisted in `localStorage`. Load a Bengali-capable font (Noto Sans Bengali).
- Base layout and a home page that shows the API health result.

## Done when
- `make dev` starts Postgres, API and web.
- The home page shows "API: ok" and switching language changes the text to Bengali.
- `make test` and `make lint` pass.
