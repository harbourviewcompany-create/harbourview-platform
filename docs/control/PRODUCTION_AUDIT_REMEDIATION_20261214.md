# Production audit remediation — 2026-12-14

Authority: the user's explicit instruction to fix every audit finding and execute necessary production changes. Base: 157768d6fb57482580bc2ab55ed43470c131a964. Branch: fix/production-audit-20261214. Registry: existing Harbourview Platform web, intelligence and database systems; no new paid service or deployment target.

## Acceptance and invariants

Restore consistent billing, protect server-owned profile fields, enforce shared source-search quotas, bound source fetching, preserve React Hook order and real network failures, eliminate known dependency advisories, and run every maintained default test without quarantine. Public data remains reviewed and redacted. Authenticated routes retain server authorization. No intelligence facts or clinical publication reviews may be invented. Changes merge through a PR; no direct main pushes.

## Verification and production boundary

Focused regression evidence is recorded in the PR and EVIDENCE_LOG after integrated checks. Local PostgreSQL fixtures contain only synthetic data. Historical migration provenance and pending schema activation are recorded separately in PRODUCTION_AUDIT_MIGRATION_RECONCILIATION_20261214.md. Parsing is not execution proof. Already-equivalent SQL must not be replayed, and different historical function bodies must not overwrite newer production behavior just to repair the ledger.

Production application follows source review and merge, migration preflight, compatible migration application, exact-SHA web deployment, then runtime/auth/leakage verification. Provider credentials stay in secret stores. Missing credentials and unavailable administrative permissions remain failures; no placeholder is production configuration.

## Recovery

Revert the application PR to restore the previous web artifact. Preserve subscription history, profile rows and private workspace records. Keep additive billing/quota schema on application rollback; never restore unsafe browser grants as a routine rollback. A failed new billing transaction rolls back subscriptions, profile and auth metadata together. Remove a new service RPC only after all callers are reverted and in-flight operations drained. Preserve the previous Vercel production deployment for alias rollback. Historical migrations require individual reviewed recovery decisions; no bulk down migration is authorized by this document.

## External constraints observed

The GitHub connector returns HTTP403 for Actions-secret administration and legacy branch-protection reads. An empty live ruleset list was verified. Supabase refused isolated branch creation because branching requires Pro; no paid infrastructure was created. Production HF/Gemini credentials were requested through a secure configuration handoff. These observations do not prevent local repairs and verification, and are not claims of production completion.

## Integrated local proof

Default full suite:226 files/1621 tests passed without skips or TODOs. Typecheck exit0. Full lint exit0 with0errors248existingwarnings. Optimized Next16.5.1 build exit0 with142prerenderedpages. npm audit reports0vulnerabilities. Independent integration review approved after corrections. Chromium headless smoke at1440px and390px: homepage and marketplace200; anonymousadmin redirects tologin. Fixturebrowser usesplaceholderanonkey, not productioncredentials. Productionconfiguration and migrationactivation remain unverified/blocked as above.
