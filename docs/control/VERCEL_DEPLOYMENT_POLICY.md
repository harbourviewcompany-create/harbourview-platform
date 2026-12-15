# Harbourview Vercel Deployment Policy

Canonical production web project: `harbourview`, `prj_Zp8HBDstqAAOCN6W7LAElahsq3qS`, team `team_0rK4jTvMLlSufR0ZzX4LCKYi`. Canonical domain: https://harbourview.vercel.app. Node runtime: 24.

## Admission and production authority

Native Git deployments are disabled for `main` and all branches except one-level `preview/*`. This prevents a merge from deploying application code ahead of migration and credential verification. The explicit preview workflow remains available; `ignoreCommand` is an additional build control, not an authorization gate.

Production deployment authority is `.github/workflows/promote-production.yml`. It waits for required checks on the exact source SHA, runs release checks, rejects superseded automatic releases, then requests an explicit Vercel API production deployment pinned to that SHA. Disabling native Git deployment does not disable explicit API deployment. Manual dispatch still must pass the same checks; it is not a bypass.

Before production deployment, reviewed backward-compatible migrations must be committed and merged, rehearsed against an isolated database, then applied in dependency order with ledger evidence. Destructive changes require their own verified recovery and compatibility plan. Never create placeholder applied records for unapplied SQL, suppress drift, or bypass required checks to release.

At the December 2026 repair checkpoint, 107 historical migrations remain unresolved in addition to repair sequencing. Production promotion remains blocked until the exact live-ledger comparison succeeds and all required credentials are verified. This document does not authorize treating pending versions as applied.

See [Production Promotion Runbook](PRODUCTION_PROMOTION_RUNBOOK.md) for activation and rollback evidence. Preview visibility does not establish production readiness.
