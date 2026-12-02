.PHONY: db-up db-down db-reset db-shell api migrate migration test lint

API := cd apps/api &&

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

# API-only for now; the web app's tests and lint join these in Part D.
test:
	$(API) uv run pytest

lint:
	$(API) uv run ruff check . && uv run ruff format --check .
