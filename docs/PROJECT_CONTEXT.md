# Project Context — SKOS

## Purpose

**SKOS** is a men's clothing e-commerce platform (`https://skos.store`) with:
- A bilingual (`ru` / `tk`) storefront (`frontend/`) supporting Mock and REST API modes, currently configured for the RU market and RUB pricing.
- A role-based `/admin` panel built into the same Next.js app over a cookie/CSRF-protected BFF.
- A Virtual Wardrobe & AI Try-On module (`/[locale]/virtual-wardrobe`) backed by FASHN (`tryon-v1.6` / `tryon-max`).
- A FastAPI modular monolith backend (`backend/`) with 337 imported Wildberries SKOS product cards and ~1,000 photos in S3/MinIO.

## Tech Stack

- **Frontend (`frontend/`)**: Next.js `16.4.0`, React `19.3.0`, TypeScript `6.0.3` (strict), Tailwind CSS `4.3.3`, Radix UI, TanStack Query `5.104.1`, Zustand `5.0.15`, React Hook Form + Zod `4.6.5`, Vitest `5.0.3`, Playwright `1.64.0`. Requires Node.js >= 20.9.
- **Backend (`backend/`)**: Python `3.12`, FastAPI, PostgreSQL 16, SQLAlchemy 2 (async), Alembic, Pydantic v2, Redis, Celery (+ beat scheduler), S3 / MinIO, Pillow, Ruff, Pytest.
- **Deployment (`deploy/skos.store/`)**: Docker Compose, host Nginx 1.24 + Certbot on Ubuntu 24.04 (`144.31.63.249`).

## Repository & Worktree State

- **Branch**: `main` (commit `9769481 Initial commit: SKOS storefront frontend`, remote `Pirnazar/skos`).
- **Uncommitted / untracked**: `backend/`, `deploy/`, `docs/`, `Design/SKOS Admin mockups/`, `SKOS_Virtual_Wardrobe_Demo.html`, modified `.claude/launch.json`, plus virtual-wardrobe & admin additions in `frontend/`.

## How to Run & Test

- **Local Backend**:
  ```powershell
  cd D:\Projects\SKOS\backend
  $env:SKOS_API_PORT=18100
  docker compose up -d --build
  docker compose exec api alembic upgrade head
  docker compose exec api python -m pytest -q
  ```
- **Local Frontend**:
  ```powershell
  cd D:\Projects\SKOS\frontend
  npm run dev -- -p 3100
  # or launch `.claude/launch.json` -> `skos-dev-api18100`
  npm run check
  ```

## Existing Documentation Inventory (Preserved)

- `API_CONTRACT.md` — Shared storefront API contract.
- `docs/virtual-wardrobe.md` — Virtual Wardrobe & FASHN try-on architecture, API, privacy, cost & DB schema.
- `deploy/skos.store/README.md` — Production topology, release history (`1.0.2`–`1.0.6`), backup/rollback runbook.
- `frontend/README.md`, `frontend/docs/ARCHITECTURE.md`, `frontend/docs/BACKEND_INTEGRATION.md`, `frontend/docs/ADMIN.md`, `frontend/docs/ADMIN-DESIGN-REVIEW.md`.
- `backend/README.md`, `backend/docs/{architecture,database,api,frontend-integration,admin-integration,payment-flow,order-lifecycle,deployment,security,legal-readiness}.md`, `backend/data/wildberries/README.md`.

## External Archive

- `C:\Users\sweet\.gemini\antigravity\claude-migrated-archives\D__Projects-SKOS\INDEX.md`
