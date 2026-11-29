# Progress — SKOS

## Completed Milestones

- **2026-10-08 – 2026-10-09**: Built Next.js 16 storefront (`frontend/`), moved `API_CONTRACT.md` to repo root, initialized GitHub repo `Pirnazar/skos` (`9769481`), and built full FastAPI + PostgreSQL + Celery + S3 backend (`backend/`).
- **2026-10-09 – 2026-10-10**: Deployed SKOS (`skos.store`) alongside `yatlama.com` on `144.31.63.249` (`/opt/skos`) with Certbot HTTPS, systemd daily `pg_dump` backups (`skos-backup.timer`), and imported 337 real Wildberries SKOS products + photos.
- **Release 1.0.2**: Switched storefront/admin to RU market & RUB pricing with Wildberries size-stock sync (`deploy/skos.store/update-1.0.2.sh`).
- **2026-10-24 – 2026-11-08 (Release 1.0.3 & 1.0.4)**: Built and deployed Virtual Wardrobe (`/[locale]/virtual-wardrobe`, customer `/account/login` & `/register`, `0003_virtual_wardrobe` migration, `skos-private` bucket, admin settings/stats). Configured `FASHN_API_KEY` and enabled FASHN `tryon-v1.6` with conservative limits (`3/day/user`, `6/day/IP`, `30/day/store`, `1` concurrent job) and highlighted **"AI Гардероб"** menu item.
- **2026-11-07 (Release 1.0.5)** `[Unverified / Historical]`: Moved "AI Гардероб" to the rightmost header slot in production.
- **2026-11-27 – 2026-11-28 (Release 1.0.6)**: Removed admin 2FA requirement and `/admin/auth/mfa/*` endpoints; deployed patch `1.0.6` to `skos.store` and verified live `/ru`, `/admin`, and `404` on old MFA route.
