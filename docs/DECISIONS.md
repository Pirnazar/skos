# Decisions — SKOS

All decisions below are verified against current files unless marked `[Unverified / Historical]`.

## Architecture & Data Model
- **Modular monolith + Next.js BFF** (**Verified** in `backend/docs/architecture.md`, `frontend/docs/ARCHITECTURE.md`): One FastAPI process + one Celery worker + Postgres/Redis/MinIO. Browser never calls FastAPI directly (`/api/v1/*` returns 404 at Nginx); Next.js BFF holds service keys and `httpOnly` auth cookies.
- **Integer minor units (`BIGINT` / `Money`) with no FX conversion** (**Verified** in `backend/docs/architecture.md`, `frontend/docs/ARCHITECTURE.md`): Prices are stored per currency (`RUB`, `TMT`) in minor units without automatic conversion.
- **Private S3 bucket (`skos-private`) + HMAC-signed 10-minute URLs for Virtual Wardrobe** (**Verified** in `docs/virtual-wardrobe.md`): User photos and try-on results strip EXIF/GPS on client and server, require versioned consent, and never enter the public MinIO bucket.
- **RU-only catalog & RUB pricing in production** (**Verified** in `deploy/skos.store/README.md` v1.0.2): Storefront/admin operate in RU market with RUB prices imported from Wildberries.

## Auth & Security
- **Admin 2FA removed in Release 1.0.6 (2026-11-28)** (**Verified** in `deploy/skos.store/README.md` and `frontend/README.md`): Admin login uses email + password only. `/admin/auth/mfa/*` endpoints were removed and `ADMIN_MFA_REQUIRED` dropped from `.env`; `mfa_*` DB columns remain unused without a destructive migration.
- **Single Node process assumption for admin refresh rotation** (**Verified** in `frontend/docs/ADMIN.md`): Backend uses single-use refresh token rotation, so BFF uses an in-memory single-flight lock; horizontal scaling of `web` would require a shared Redis/session coordinator.

## Infrastructure & Dev Environment
- **Local dev backend port `18100` on Windows** (**Verified** in `.claude/launch.json`): Hyper-V excludes `8036–8135`, blocking default port `8100`. `skos-dev-api18100` uses `18100`, while `frontend/.env.local` may still reference `8100`.
- **Co-hosted on shared `144.31.63.249` VPS via local Docker builds / code-patch images** (**Verified** in `deploy/skos.store/README.md`): Server has 1 vCPU / 2 GB RAM, so images are built locally and shipped via `docker save | ssh docker load` or `Dockerfile.*-update` patch archives.
- **Honest stubbing of uncontracted external services** (**Verified** in `backend/README.md`): YooKassa, T-Bank, CDEK/Russian Post/Boxberry, SMS auth (`501`), Chestny ZNAK, and OFD receipts return `isAvailable: false` until credentials/contracts are configured.
