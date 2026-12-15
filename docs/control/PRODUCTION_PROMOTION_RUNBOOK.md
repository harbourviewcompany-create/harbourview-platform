# Harbourview Production Promotion Runbook

## Authority

Vercel is the canonical production web runtime, using Node 24. `.github/workflows/promote-production.yml` owns controlled exact-SHA production activation. Legacy self-hosted Caddy/systemd instructions are not the canonical promotion procedure. Native Git automatic deployments of main are disabled in `vercel.json`; explicit preview branches remain enabled.

## Preparation and schema sequencing

1. Record the source SHA, existing production deployment ID and domain assignment, rollback deployment ID, and dated live migration ledger.
2. Run `npm ci`, lint, typecheck, the full test and security suites, and production build against the integrated repair. Record results in the PR and evidence log.
3. Review each pending migration's producers, consumers, data effects, dependency order and rollback constraints. Rehearse on an isolated PostgreSQL/Supabase instance, including permission assertions and failure recovery.
4. Merge only reviewed source and migration files through a PR. This merge alone must not activate production web code.
5. Apply approved backward-compatible schema before releasing code that requires it. Verify each committed version against the actual resulting schema and ledger. Record executed SQL checks and sanitized results. Do not mark unapplied SQL as applied or bulk-apply unreviewed historical changes.
6. Resolve every drift entry explicitly. At this repair checkpoint, 107 historical pending versions remain unresolved; this is a release blocker, not an automatic migration instruction.
7. Verify live production environment requirements, including provider credentials required by active features. Missing credentials must fail the gate. Never replace this evidence with mirrored CI secrets or disable features merely to pass.

## Controlled activation

The main push or authorized manual dispatch runs the production-promotion workflow. Required exact-SHA Type Check, Next.js Build, Security / Leakage, Critical Env Secrets and migration-ledger checks must succeed. The workflow then reruns release checks, confirms source freshness for automatic releases and requests explicit API deployment of the selected SHA.

Observe the deployment through READY, verify the deployed commit equals the release SHA, and verify `harbourview.vercel.app` is attached. Then perform production runtime, anonymous protected-route denial, public-leakage, billing-state and changed-feature checks. Complete the read-only post-deployment ledger check. Do not report success from a deployment creation response alone.

## Rollback

Retain the prior verified deployment ID. If runtime checks fail, restore the prior deployment using the governed Vercel promotion operation and verify the domain and routes again. Reverting application code does not reverse database changes. Keep additive schema compatible with the rollback release; any destructive migration requires a separately rehearsed restore/recovery procedure before application. Record rollback source/deployment IDs and actual verification evidence.

## Completion

Record exact source SHA, deployment ID, canonical alias, migration ledger, command outputs, runtime results and unresolved limitations in `docs/control/EVIDENCE_LOG.md`. A green preview or successful static build alone is insufficient.
