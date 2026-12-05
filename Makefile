.PHONY: dev db-up db-down db-reset db-shell api web install migrate migration gen-client test lint

API := cd apps/api &&
WEB := cd apps/web &&

# --- Everything ---
# Postgres in Docker, then the API (:8000) and web (:5173) together. Ctrl-C stops both.
dev: db-up
	@trap 'kill 0' INT TERM; \
	$(MAKE) --no-print-directory api & \
	$(MAKE) --no-print-directory web & \
	wait

# Install API and web dependencies
install:
	$(API) uv sync
	$(WEB) pnpm i   nstall

# --- Database (Docker) ---
db-up:
	docker compose up -d --wait

db-down:
	docker compose down

db-reset:
	docker compose down -v
	docker compose up -d --wait

db-shell:
	docker compose exec db psql -U app -d employee_mgmt

# --- API ---
# Run the API with auto-reload on http://localhost:8000
api:
	$(API) uv run uvicorn app.main:app --reload --port 8000

# Apply all pending migrations
migrate:
	$(API) uv run alembic upgrade head

# Create a migration from model changes: make migration name="add employees"
migration:
	@test -n "$(name)" || (echo 'usage: make migration name="describe the change"' && exit 1)
	$(API) uv run alembic revision --autogenerate -m "$(name)"

# --- Web ---
# Vite dev server on http://localhost:5173 (proxies /api to the API)
web:
	$(WEB) pnpm dev

# Regenerate the web app's TypeScript API types from the FastAPI OpenAPI schema.
# Reads the schema straight from the app, so the API doesn't need to be running.
gen-client:
	@mkdir -p apps/web/node_modules/.tmp
	$(API) uv run python -c "import json; from app.main import app; print(json.dumps(app.openapi()))" \
		> ../web/node_modules/.tmp/openapi.json
	$(WEB) pnpm exec openapi-typescript node_modules/.tmp/openapi.json -o src/api/schema.d.ts

# --- Checks ---
test:
	$(API) uv run pytest
	$(WEB) pnpm test

lint:
	$(API) uv run ruff check . && uv run ruff format --check .
	$(WEB) pnpm lint
