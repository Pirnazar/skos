# SKOS backend — developer shortcuts. All commands run inside Docker; no local Python needed.
# Windows: use Git Bash / WSL (`make` from Chocolatey or scoop), or copy the commands from this file.

COMPOSE ?= docker compose
PROD    := docker compose -f docker-compose.prod.yml --env-file .env.production
RUN     := $(COMPOSE) exec -T api

.PHONY: help up down logs ps migrate migration seed admin test lint format openapi keys backup restore smoke \
        prod-up prod-down prod-migrate prod-admin prod-backup

help:            ## Show this help
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  %-14s %s\n", $$1, $$2}'

up:              ## Build and start the local stack (API, worker, scheduler, Postgres, Redis, MinIO, Mailpit)
	$(COMPOSE) up -d --build

down:            ## Stop the local stack (data volumes are kept)
	$(COMPOSE) down

logs:            ## Follow API/worker logs
	$(COMPOSE) logs -f api worker scheduler

ps:              ## Service status
	$(COMPOSE) ps

migrate:         ## Apply database migrations
	$(RUN) alembic upgrade head

migration:       ## Create a migration: make migration m="add something"
	$(RUN) alembic revision --autogenerate -m "$(m)"

seed:            ## Load demo data (products, content, demo orders). Development only.
	$(RUN) python -m scripts.seed_demo

admin:           ## Create a super_admin interactively (password is never stored in code)
	$(COMPOSE) exec api python -m scripts.create_admin

test:            ## Run the test suite against a real PostgreSQL test database
	$(RUN) python -m pytest -q

lint:            ## Ruff lint + format check
	$(RUN) ruff check app tests scripts
	$(RUN) ruff format --check app tests scripts

format:          ## Auto-format and fix lint issues
	$(RUN) ruff format app tests scripts
	$(RUN) ruff check --fix app tests scripts

smoke:           ## End-to-end smoke test against the running stack
	$(RUN) python -m scripts.smoke_test

openapi:         ## Export openapi.json (for TypeScript client generation)
	$(RUN) python -m scripts.export_openapi /tmp/openapi.json
	$(COMPOSE) cp api:/tmp/openapi.json ./openapi.json

keys:            ## Print fresh secrets for a new environment
	$(RUN) python -m scripts.generate_keys

backup:          ## Dump the local database to backups/
	./scripts/backup.sh

restore:         ## Restore a dump: make restore f=backups/skos-....dump
	./scripts/restore.sh $(f)

prod-up:         ## Production: build and start (needs .env.production)
	$(PROD) up -d --build

prod-down:       ## Production: stop
	$(PROD) down

prod-migrate:    ## Production: apply migrations
	$(PROD) run --rm migrate

prod-admin:      ## Production: create a super_admin interactively
	$(PROD) exec api python -m scripts.create_admin

prod-backup:     ## Production: database backup
	./scripts/backup.sh prod
