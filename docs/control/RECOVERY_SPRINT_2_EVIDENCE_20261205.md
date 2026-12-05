# Sprint 2 recovery evidence and draft PR description

Release status: HOLD. This branch is unmerged; no production changes authorized.

## Implemented
- Correct unsupported GitHub Actions administration permission; retain the full governance gate.
- Restrict SMS endpoint to a dedicated secret before credential lookup/provider calls. Coordinate the pending Vault-backed caller SQL, preserve gateway authentication and bound the alert body.
- Require owner-approved exact HTTPS source URLs, reject changed/withdrawn/authenticated sources, stale responses and oversized extracted responses. Empty allowlist is fail-closed; this does not solve DNS rebinding, redirects or network egress policy.
- Add synthetic PostgreSQL 17 fixtures, SQL smoke and cross-transaction rollback/replay checks, and mocked SMS authentication tests.
- Add branch-scoped isolated CI, plus a separate real pg_net 0.20.4 source-pinned HTTPS integration test, with no production secrets.
- Add pg_net release preflight to fail closed on untrusted table access or dispatch privileges.

## Verified evidence
- Governance audit run 47557796682: workflow now executes; eight checks pass, active-main-ruleset check fails. Direct repository ruleset list returned empty; branch-protection read returned 403. Do not weaken the gate or change main protection without approval.
- Recovery isolated contracts run 47558096288: success. Five Node tests passed, actual SQL executed against PostgreSQL 17 with no-network pg_net stand-in; fixture and cross-transaction rollback/replay passed.
- Real pg_net run 47558430450: first compile failed on missing ICU headers. Dockerfile corrected in 580a1f6684631fadd44048129c3b918ca42face0; rerun 47558545149 in progress at inspection, synthetic job succeeded. Actual HTTPS/network-worker validation not yet certified.
- Canonical repository main tree: 4,717 entries, not truncated. Full file content audit not complete.
- Six live/repository worker comparisons: schema-drift-monitor, hv-private-pipeline-runner, hv-source-pull-runner, hv-classify and source-discovery-engine differ; hv-embed-worker matches. First three canonical implementations already include dedicated auth hardening; reconcile runtime and caller/secret configuration rather than duplicate source. Classification, embedding and discovery need coordinated caller/worker authorization changes; not yet implemented.
- pg_net access: live metadata shows anon and authenticated have schema usage and SELECT/INSERT on managed request/response tables and execute on HTTP helpers. The tables are owned by supabase_admin. No request contents or secrets inspected. SQL grant evidence does not alone prove public REST exposure. Resolve through approved supported managed-service controls; do not ship new header secrets through this queue until preflight passes.

## Draft PR / release prerequisites
- Keep all candidate SQL in migrations_pending_review. Review SMS caller against current live definition and execute it against a dedicated synthetic fixture; only the SMS handler contract has run. Full app build/lint/typecheck and production-like regression suite not executed.
- Complete real pg_net test and independent concurrency, egress, redirect/DNS, parser/PDF and provenance controls. Verify migration ledger, backups and trigger behavior with full isolated schema.
- Resolve repository governance with authorized admin; restore and certify the canonical required rulesets. No settings edits by this sprint.
- Verify no PR workflow exposes production credentials to candidate code before opening a draft PR. Prepared this description; no PR opened.
- Separate release approval for database changes, schedules, Edge Functions, deployment, merge, secret configuration or rotation. Never activate collector or dispatcher until gates pass. No destructive rollback.
