# Architecture — SKOS

## Production Topology (`deploy/skos.store/README.md`)

```
Internet (:443 HTTPS, Certbot)
  └── Host Nginx 1.24 (144.31.63.249, shared with yatlama.com & cargo.yyldyrymcargo.com)
        ├── /               ──▶ 127.0.0.1:3200  web (Next.js storefront + /admin BFF)
        ├── /skos-media/    ──▶ 127.0.0.1:9200  minio (GET public objects only)
        ├── /api/v1/webhooks/, /health/live ──▶ 127.0.0.1:8200  api (FastAPI)
        └── /api/v1/*       ──▶ 404 (browser accesses API only via Next.js BFF)

Docker Compose stack (/opt/skos):
  web ──▶ api (FastAPI) ──▶ postgres, redis, minio (public + skos-private buckets)
  worker (Celery --concurrency=1 + beat) ──▶ postgres, redis, minio, FASHN API
```

## Frontend Architecture (`frontend/src/`)

- **Layered Clean Architecture**:
  - `domain/models/`, `domain/contracts/`, `domain/services/` — Pure TypeScript domain entities (`Money` in integer minor units, `ProductVariant`, `CartItem`, `Wardrobe`), repository interfaces, and cart/outfit logic.
  - `infrastructure/container.ts` — Switches between `infrastructure/mock/` (16 demo products) and `infrastructure/api/` (Zod DTOs + mappers) via `DATA_SOURCE` (`mock` | `api`). ESLint `no-restricted-imports` blocks direct mock imports outside `infrastructure/`.
  - `app/[locale]/` — SSR/Server Component storefront pages (`/ru`, `/tk`), catalog, product, cart, checkout, customer `/account`, and `/virtual-wardrobe`.
  - `app/admin/` & `features/admin/` — Admin UI with independent root layout; calls `/api/admin/[...path]` BFF.
  - `app/api/` — Next.js BFF route handlers holding `BACKEND_API_BASE_URL`, `BACKEND_API_KEY`, and `httpOnly` `SameSite=Strict` auth cookies for both customer (`/api/auth/*`) and admin (`/api/admin/*`, with CSRF/Origin checks and single-flight refresh).

## Backend Architecture (`backend/app/`)

- **Modular Monolith**:
  - `core/` — Settings, JWT + Argon2id security, middleware, rate limiting, encryption, market config.
  - `modules/` — 17+ domain modules: `catalog` (PG FTS + `pg_trgm`), `inventory` (`SELECT ... FOR UPDATE` reservations), `cart`, `checkout` (`Idempotency-Key`), `orders` (state machine + `SK-XXXXXX` sequence), `payments`, `shipping`, `promotions`, `content`, `media` (WebP/thumbnails -> S3), `users`, `auth`, `admin` (RBAC + audit log), `returns`, `compliance` (152-FZ consents/DSAR/retention), `notifications` (transactional outbox), `analytics`, plus `wardrobe` (outfits, private assets, FASHN try-on jobs).
  - `integrations/` — Payment adapters (YooKassa, T-Bank, mock), shipping, S3, email, SMS, FASHN (`tryon-v1.6`, `tryon-max`).
  - `workers/` — Celery tasks (`skos.run_try_on` with PG advisory lock concurrency limit, `skos.expire_try_on_data` every 15 min, notification outbox, reserve expiry).
