# Harbourview Master Engineering Register

**HOLD — development only.** Canonical branch: recovery/snapshot-security-20261205. Production main baseline: 157768d6fb57482580bc2ab55ed43470c131a964. Integration parent: 514260ec2972840741a8e274d07abd78b252f7ec.

This is the single index for forensic and strategic audits, recovery sprints and Phase A. Preserve historical evidence, IDs, and original results. Update this register with exact commits, tests, dependencies and blockers. Do not restart independent audits or duplicate implementations. Existing migration ownership and release-control policy remain canonical.

| ID | Priority | Current state | Next acceptance gate |
|---|---|---|---|
| HV-000 | P0 | Master register and existing integration branch | Coordinate concurrent writers; keep evidence current |
| HV-001 | P0 | Existing six-RPC grant draft retained | Caller tracing, role inheritance, policy dependencies, full-schema tests |
| HV-002 | P0 | Migration inventory and 17 pinned equivalences | Resolve 163 unreferenced versions and nine duplicate groups semantically |
| HV-003 | P0 | SMS/classify/embed/discovery/worker caller candidates retained; diagnostic guard candidate prepared using shared auth | Deployed parity, coordinated caller/secret config, negative tests, managed pg_net permissions |
| HV-004 | P0 | Missing governance DB URL; existing PR #2233 | Authorized protected credential recovery |
| HV-005 | P0 | Existing release gates and PR #2201 | Resolve required ruleset verification |
| HV-006 | P0 | Explicit launcher correction prepared for all 12 quarantined suites; parity test prepared | Execute and diagnose all 12; full app checks |
| HV-007 | P0 | Recovery reconstruction PR #2224; restore unverified | Disposable DB and storage restore; RPO/RTO, rollback |
| HV-008 | P1 | Async snapshot candidate and controlled pg_net tests | Full-schema triggers, concurrency, egress, redirect/DNS, PDF/provenance, cutover |
| HV-009 | P1 | Source health | Freshness and retry metrics |
| HV-010 | P1 | Extraction | Typed failure recovery |
| HV-011 | P1 | Provenance | Traceable evidence |
| HV-012 | P1 | Temporal intelligence | Verified timestamps |
| HV-013 | P1 | Deduplication | Canonical signal identity |
| HV-014 | P1 | Quality evaluation | Labeled evaluation and precision |
| HV-015 | P1 | Jurisdiction coverage | Verified coverage queue |
| HV-016 | P1 | Publication governance | Reviewed publication |
| HV-017 | P1 | Knowledge architecture | Consolidate existing ingestion estates; review PR #2216 |
| HV-018 | P1 | Hybrid search | Assess existing search |
| HV-019 | P1 | AI research workspace | Evidence-linked research |
| HV-020 | P1 | Regulatory monitoring | Mapped obligations and changes |
| HV-021 | P2 | Personalized Command | Role-based workflows |
| HV-022 | P2 | Canonical dossiers | Consolidate routes |
| HV-023 | P2 | Design system | Accessible components |
| HV-024 | P2 | iPhone performance | Real-device results |
| HV-025 | P2 | Reviewed report delivery | Private boundary and delivery tests |
| HV-026 | P2 | Customer discovery | Validate demand |
| HV-027 | P2 | Paid report pilot | Owner approval before spend/activation |
| HV-028 | P2 | Cost accounting | Measured operating costs |
| HV-029 | P2 | Tenant isolation | End-to-end organization authorization |
| HV-030 | P2 | Second vertical | Evidence-based readiness |

## Evidence and coverage

- E001: main baseline above; required checks Type Check, Next.js Build, Security / Leakage. Admin enforcement/ruleset verification unresolved.
- E002: 3,879 baseline blobs; initial recovery head 580a1f6684631fadd44048129c3b918ca42face0 has 3,891 blobs and 14 differing paths. Subsequent worker, caller and workflow changes reviewed; newly concurrent SQL/test drafts preserved, not certified. Unchanged blobs compared by hash, not fully source-audited.
- E003: six exposed state-changing privileged RPCs; 14 authenticated-only helpers reviewed. Canonical draft supabase/migrations_pending_review/recovery_privileged_rpc_grants.sql; caller tracing pending.
- E004: 88 deployed Edge Functions vs 38 repo entrypoints, 52 deployed-only, two repo-only, 18 gateway JWT-off at audit. Retired stubs distinguished from active workers. schema-drift-monitor deployed handler differs from authorized repository implementation. source-engine-fetch retrieved placeholder is inconclusive.
- E005: 1,253 migration files, 1,243 distinct versions, 1,099 live versions; 246 repo-only, 102 live-only; 17 pinned equivalences; 128 repo-only and 35 live-only unreferenced across 18 manifests; nine duplicate version groups. References do not establish semantic reconciliation.
- E006: 2,202 failures in 2,203 snapshot cron runs; same-transaction pg_net wait root cause. Async candidate exists. Historical counts 39,910 signals, 2,171 registry records, 46,154 snapshots, 72.7% failure/error outcomes.
- E007: isolated recovery run 47558545149 success at 580a1f; governance run 47558545085 failed. Production DB governance run 47517006589 failed missing SUPABASE_DB_URL.
- E008: 104 workflow trigger declarations screened at 580a1f. Only read-only governance and isolated recovery contracts match branch; subsequently added recovery-application-certification inspected (no lifecycle scripts, no-network runtime, fixture env). Vercel permits main and preview/* only. No PR or production dispatch. Undisclosed external automation cannot be certified.
- E009: local Phase A package reported 30/30 isolated tests; historical evidence only. New diagnostic uses existing shared auth, no competing helper. Prepared branch tests; integration and exact-commit CI pending.
- E010: full app, full-schema recovery, deployed parity, storage restore, complete migration semantics, cost/customer validation not certified.

## Existing PRs to reconcile — no automatic merge

#2233 governance credentials; #2232 dependency security; #2231 export boundary tests; #2224 replay recovery DO NOT MERGE; #2221 outage resilience; #2216 multi-database architecture; #2205 organization regression; #2201 production promotion; #2190 control plane; #2170 migration ledger; #2235 markets route verification. Review actual diffs/dependencies/CI before integrating.

## Architecture and release decisions

- ADR-ME-01: retain canonical repository, stack and migration ownership; no new hosted service.
- ADR-ME-02: use existing recovery branch and expected-head updates; preserve concurrent work.
- ADR-ME-03: reuse harbourview-auth.ts and six-RPC draft; no parallel auth library or duplicate migration.
- ADR-ME-04: pending SQL stays outside automatic migration discovery; no merge, production mutation, deployment, credential changes, infrastructure deletion, schedule activation or additional spend without separate approval.
- ADR-ME-05: static/fixture evidence is not production certification. Preserve canonical release gates.

Historical evidence: [snapshot recovery](RECOVERY_SNAPSHOT_SECURITY_20261205.md), [sprint 2](RECOVERY_SPRINT_2_EVIDENCE_20261205.md). Next: inspect exact-commit isolated/application CI, trace RPC/worker callers, reconcile managed pg_net preflight, and continue independent unblocked tasks. Release HOLD.
