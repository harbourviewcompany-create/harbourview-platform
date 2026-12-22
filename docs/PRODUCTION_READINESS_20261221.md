# Production readiness audit, 2026-12-21

Audited main at 21d962c. Production database, hosting logs and dashboards were not accessible.

## Passing
- TypeScript: 0 errors. ESLint: 0 errors, 249 warnings. Production build succeeds.
- Unit tests: 1477 passed, 15 todo, 2 files skipped (before this change).
- npm audit (production dependencies): 0 vulnerabilities.

## Fixed in this change
- /api/intelligence/graph served the entity graph to anonymous callers using the service role.
- Public write routes without rate limits: corridor submissions, genetics requests, orientation feedback.
- Genetics requests reported success when nothing was stored.

## Blocking release (needs production access)
1. Migration ledger drift (see docs/control/MIGRATION_DRIFT_20260924.md).
2. Release hold: HARBOURVIEW_PRODUCTION_RELEASE_AUTHORIZED is not true.
3. Failing on main, cause not diagnosed: governance audit, authority capture, authenticated media evidence, Cloudflare and Google Cloud builds.

## Product gaps
- No reviewed signals shown for South Africa: check the collection and review queue.
- Marketplace approved media falls back to representative images.
- Mobile header overlaps the status bar on some screens.

## Still to verify
- Row-level security and Supabase advisors on production.
- Every API route's authorization (this audit used a pattern sweep plus spot checks).
- Stripe checkout and webhook end to end; backup restore; error alerting.
- Upstash configured, otherwise rate limits are per instance.
- Playwright end-to-end tests.

## Cleanup
- 101 workflow files, 8 of them scheduled. Choose one deploy target (Vercel, Cloudflare, Google Cloud) and remove the rest.
- Repository is public; make it private unless that is intended.
