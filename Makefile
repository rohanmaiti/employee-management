.PHONY: db-up db-down db-reset db-shell

db-up:
	docker compose up -d --wait

db-down:
	docker compose down

db-reset:
	docker compose down -v
	docker compose up -d --wait

db-shell:
	docker compose exec db psql -U app -d employee_mgmt
