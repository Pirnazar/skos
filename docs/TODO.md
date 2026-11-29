# TODO — SKOS

## Open Tasks, Launch Blockers & Technical Debt

### Production Configuration (`deploy/skos.store/README.md`)
- [ ] **Email (`SMTP`)**: Currently `EMAIL_BACKEND=disabled` in production `/opt/skos/.env`. Configure `SMTP_*` and set `EMAIL_BACKEND=smtp`.
- [ ] **Payments & Fiscalization**: YooKassa / T-Bank keys are empty (`isAvailable: false`); online payments, webhooks, and 54-FZ OFD receipts are not active yet.
- [ ] **Shipping Integrations**: CDEK / Russian Post / Boxberry use manual tariffs only; live carrier APIs not connected.
- [ ] **`www.skos.store` DNS & TLS**: Add A-record pointing `www.skos.store` to `144.31.63.249`, expand Certbot cert, and add Nginx redirect.
- [ ] **Celery Worker Concurrency**: Worker runs with `--concurrency=1`; long FASHN try-on jobs (up to 3 min) can delay notification outbox tasks unless a second worker or queue split is added.
- [ ] **Manual Admin Login Verification (v1.0.6)**: `[Unverified / Historical]` After removing 2FA on 2026-11-28, real admin credential login + rotating the password from `backend/.admin-local.json` (which appeared in session history) was left for the owner.

### Legal, Brand & Content Readiness (`frontend/README.md`, `docs/virtual-wardrobe.md`)
- [ ] **152-FZ Legal Review for AI Try-On & Storefront**: Cross-border photo transfer to FASHN and draft legal texts (`frontend/src/content/pages.ts`, seller requisites in `src/config/site.ts`) need legal approval.
- [ ] **Brand Assets & Copy**: Replace dashed placeholder logo with `public/assets/brand/skos-logo.svg`, replace low-res mockup photos with real shoots (where not already imported from WB), and native-proofread Turkmen (`tk`) dictionary.
- [ ] **Rate Limiting & Error Monitoring**: Replace in-memory `POST /api/orders` rate limit with infrastructure/Redis rate limiting and evaluate Sentry after privacy review.

### Pending Features & Git Hygiene
- [ ] **Multi-garment Outfit Try-On**: Currently FASHN `tryon-v1.6` tries one garment per job; chaining top -> bottom sequentially (`2` credits, ~20–60s) is designed/discussed but not implemented.
- [ ] **Customer Profile & Order History**: Customer login/register and look sync exist in API mode, while full profile/addresses/order history sync remains incomplete (`frontend/README.md`).
- [ ] **Commit Working Tree to Git**: `backend/`, `deploy/`, `docs/`, and all post-`9769481` frontend changes (admin + virtual wardrobe) are still uncommitted on `main`.
- [ ] **Local `.env.local` port alignment**: `frontend/.env.local` may still reference `8100` while Windows Hyper-V blocks `8036–8135` (use `18100` or `skos-dev-api18100`).
