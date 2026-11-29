# AGENTS.md — SKOS (`D:\Projects\SKOS`)

Full-stack e-commerce storefront, admin panel, and AI Virtual Wardrobe for **SKOS** men's clothing (`https://skos.store`).

## Tech Stack & Structure

- **`frontend/`**: Next.js 16 (App Router), React 19, TypeScript 6 (strict), Tailwind CSS 4, Radix/shadcn UI, TanStack Query 5, Zustand 5, React Hook Form + Zod 4, Vitest, Playwright. Supports `DATA_SOURCE=mock` and `DATA_SOURCE=api`; `/admin` always uses the live backend API.
- **`backend/`**: FastAPI modular monolith (Python 3.12, PostgreSQL 16, SQLAlchemy 2 async, Alembic, Pydantic v2, Redis, Celery + beat, S3/MinIO, Mailpit in dev).
- **`deploy/skos.store/`**: Production runbook, compose, Nginx config, and patch Dockerfiles for `144.31.63.249` (`/opt/skos`).
- **`API_CONTRACT.md`**: Shared frontend/backend API contract in repo root.
- **`Design/`**: Authoritative UI mockups (`SKOS Modern UI mockups/`, `SKOS Admin mockups/`).

## Key Commands & Launch Configs

- **Frontend (from `frontend/`)**:
  - `npm run dev -- -p 3100` (port `3100`; `.claude/launch.json` has `skos-dev` and `skos-dev-api18100` with `BACKEND_API_BASE_URL=http://localhost:18100/api/v1`).
  - `npm run check` (`typecheck` + `lint` + `test` + `build`).
  - `npm run test:e2e -- admin.spec.ts` / `npm run test:admin:live` (live smoke test against `:3100` + dev backend).
- **Backend (from `backend/`, runs inside Docker — local Python is 3.10/3.11 while backend requires 3.12)**:
  - `SKOS_API_PORT=18100 docker compose up -d --build` (see Hyper-V port rule below).
  - `docker compose exec api alembic upgrade head` (run migrations via `api` container after code changes; the `migrate` service uses baked image code).
  - `docker compose exec api python -m pytest -q` (runs against recreated `skos_test` PostgreSQL DB).
  - `docker compose exec api python -m ruff check app tests scripts` & `ruff format --check app tests scripts`.
  - `docker compose exec api python -m scripts.smoke_test` / `scripts.create_admin` / `scripts.seed_demo`.

## Critical Rules & Gotchas

1. **Windows Hyper-V excluded port range (`8100`)**: Windows reserves TCP `8036–8135` on this machine, so `SKOS_API_PORT=8100` fails with `bind: access permissions`. Use `SKOS_API_PORT=18100` (check `netsh interface ipv4 show excludedportrange protocol=tcp`) and the `skos-dev-api18100` launch profile.
2. **Production VPS (`144.31.63.249` / `/opt/skos`)**:
   - Shared 1 vCPU / 2 GB RAM box hosting `yatlama.com`, `cargo.yyldyrymcargo.com`, and `skos.store` (SSH key `~/.ssh/yyldyrym_allinone`).
   - **Never build Next.js on the VPS**. GitHub Actions builds and sends the images after a merge into `main`. See [the production runbook](deploy/skos.store/README.md).
   - Host Nginx is 1.24 (`listen 443 ssl http2`, NOT `http2 on`). No crontab — use systemd timers (`skos-backup.timer`).
   - Before building a code patch, diff the server image's `/app/app` and `node_modules` against local so nothing is accidentally rolled back (e.g. `1.0.5` existed on server before `1.0.6`). Include `alembic/` in backend patches when adding migrations.
3. **Secrets**: Never read or print secrets from `backend/.env`, `backend/.admin-local.json`, or `/opt/skos/.env`. Refer only to variable names (`FASHN_API_KEY`, `BACKEND_API_KEY`, `SMTP_*`).
4. **Git workflow**: The private repository is `Pirnazar/skos`. Open pull requests into `main`. GitHub Actions checks the storefront and backend before merge and deploys the merged revision.
5. **Preserved existing docs**: Keep `docs/virtual-wardrobe.md`, `API_CONTRACT.md`, `frontend/docs/*`, and `backend/docs/*` intact.

## Documentation & Archive

- [Project Context](docs/PROJECT_CONTEXT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Decisions](docs/DECISIONS.md)
- [Progress](docs/PROGRESS.md)
- [TODO](docs/TODO.md)
- Existing Virtual Wardrobe Spec: [docs/virtual-wardrobe.md](docs/virtual-wardrobe.md)
- External Conversation Archive: [INDEX.md](file:///C:/Users/sweet/.gemini/antigravity/claude-migrated-archives/D__Projects-SKOS/INDEX.md)
- **Recovered Claude Memories (3 files)**: [memories/](file:///C:/Users/sweet/.gemini/antigravity/claude-migrated-archives/D__Projects-SKOS/memories)
