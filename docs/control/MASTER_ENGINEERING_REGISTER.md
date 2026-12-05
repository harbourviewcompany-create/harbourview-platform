# Harbourview Master Engineering Register

**HOLD — development only.** Canonical branch: recovery/snapshot-security-20261205. Production main baseline: 157768d6fb57482580bc2ab55ed43470c131a964. Integration parent: 514260ec2972840741a8e274d07abd78b252f7ec.

This is the single index for forensic and strategic audits, recovery sprints and Phase A. Preserve historical evidence, IDs, and original results. Update this register with exact commits, tests, dependencies and blockers. Do not restart independent audits or duplicate implementations. Existing migration ownership and release-control policy remain canonical.

| ID | Priority | Current state | Next acceptance gate |
|---|---|---|---|
| HV-000 | P0 | Master register and existing integration branch | Coordinate concurrent writers; keep evidence current |
| HV-001 | P0 | Existing six-RPC grant draft retained; synthetic ACL, catalog and tracked caller inventory passed | Full-schema tests; validate dynamic/external callers and managed network permissions |
| HV-002 | P0 | Migration inventory and 17 pinned equivalences | Resolve 163 unreferenced versions and nine duplicate groups semantically |
| HV-003 | P0 | SMS/classify/embed/discovery/worker caller candidates retained; diagnostic guard integrated using shared auth | Deployed parity, coordinated caller/secret config, negative tests, managed pg_net permissions |
| HV-004 | P0 | Missing governance DB URL; existing PR #2233 | Authorized protected credential recovery |
| HV-005 | P0 | Existing release gates and PR #2201 | Resolve required ruleset verification |
| HV-006 | P0 | All 1,531 default assertions and 12/12 recovered suites certified at 6cb9b007; explicit security 123/123; no active quarantine | Retain warning/todo/skipped backlog; full authenticated E2E and release verification |
| HV-007 | P0 | Synthetic organization database dump/restore passed; recovery reconstruction PR #2224 retained | Full production-like isolated DB/storage restore; RPO/RTO and rollback |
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
| HV-029 | P2 | Tenant isolation | Organization migration/RLS fixture passed; full authenticated browser and tenant isolation remains required |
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
- E009: local Phase A package reported 30/30 isolated tests; historical evidence only. New diagnostic uses existing shared auth, no competing helper. New branch tests added to isolated workflow; exact-commit JavaScript contracts passed 11/11 on 2990540f7edb122d18b02b772d99842341c15502 (run 47559496299, job 145797223161). SQL fixture failed separately; real pg_net and full application certification remain pending.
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

## Integration checkpoint — 2026-12-05

- Register first persisted: 17037165688f3ca8ff5acdca8d03c08ff7b4ee16.
- Diagnostic authorization correction: b11615c31340bc17d0de40aafc41ce4a92be305e. Existing canonical shared helper used; downstream requests remain anonymous-scoped. No live invocation or deployment.
- Quarantine launcher correction: d16a6426c066b7b18916428aeb116ada5b70ec92. Exact manifest/config set parity 12/12; this is not a pass of the 12 quarantined suites themselves.
- Regression contracts: 96bcd103cbc87fc2dd98289f522b91888d4e5a4c; isolated CI wiring: 2990540f7edb122d18b02b772d99842341c15502.
- [Isolated CI run 47559496299](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47559496299): JavaScript contracts 11 passed, 0 failed, including both new master Phase A tests. Synthetic PostgreSQL step failed parsing a concurrent fixture edit (single-dollar quoting); latest fixture already contains corrected double-dollar quoting. Verify rerun before claiming SQL recovery success. Real pg_net job was still in progress when inspected.
- [Governance audit 47559496391](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47559496391): failed, main ruleset missing, incomplete, or unauthorized. Do not weaken the gate.
- [Application certification 47559492546](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47559492546): offline application checks pending as of inspection; exact final-commit app certification not established.
- Concurrent branch edits were preserved. First multi-file atomic ref update failed; individual path-scoped, blob-checked updates succeeded. No force push. The branch contains additional worker caller, network RPC and synthetic fixture changes from the concurrent recovery work; tests of those changes remain separate acceptance gates.

Next: certify corrected SQL fixtures, review the latest branch CI, complete caller/dependency tracing and full application isolation. Release remains HOLD.

## Continued execution checkpoint — 2026-12-05

### Verified recovery CI
- Starting head e9a5b3b551746c0f5de11a731e5548bd573dadcf. [Recovery run 47559686760](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47559686760) passed both jobs: 11/11 Node contracts, synthetic PostgreSQL 17 including six-RPC ACL, worker caller/SMS/network grant and rollback/replay contracts; real pg_net emitted REAL_PGNET_CONTRACT=PASS. No production data/network/credentials used. Later [run 47560239007](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47560239007) on 5312d64e1b862b9fa51bcdafaac3a52a42119252 also passed both recovery jobs.
- [Application run 47559602630](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47559602630): typecheck, lint (warnings), Next.js build passed. Vitest: 1,406 passed assertions, 203 files passed, 2 skipped, 15 todo, 5 file-load failures. One missing describe/expect/it import; four Node-native recovery contract files incorrectly discovered by Vitest. No assertion weakening.
- 4d658cd794b61225bf234995fe73769cf91e8bc9 reuses exact import correction from PR #2231; a7000d13d23b8b74ae494d53d82133e7df417be0 excludes only Node-native *_contract.test.mjs in recovery directory from Vitest discovery (all four continue running in isolated CI); 5312d64e1b862b9fa51bcdafaac3a52a42119252 adds vitest.config.ts trigger and explicit 12-suite quarantine command. [Application rerun 47560239056](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47560239056): pending at initial checkpoint, no claim of pass.
- c16969cd516c8eb310150c2277e2a43a89289cb8 plus b3651c607185c51ea44e690ec6c42a7ae4e9f6d0 add tracked-file caller reference inventory to existing branch-only workflow; filenames only, no credential/source values. Not a new audit or independent service.
- [Governance run 47559686753](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47559686753): 8 checks passed, 1 failed (active main ruleset missing, incomplete or unauthorized). Do not weaken the gate. Requires authorized repository admin verification.

### HV-001 / HV-003 caller dependency evidence (read-only catalog, 2026-12-05)

| Target | Direct database references found | Effective anon/authenticated execute | Candidate |
|---|---|---|---|
| capture_one_source_now(uuid) | none in inspected routines/cron/policies/views | yes/yes | six-RPC ACL draft |
| capture_one_source_sync(uuid) | none in inspected routines/cron/policies/views | yes/yes | six-RPC ACL draft |
| capture_source_snapshot_batch_v2(integer) | active harbourview-source-snapshot-v2 cron as postgres | yes/yes | six-RPC ACL + async draft |
| reconcile_source_snapshot_depth() | enabled trg_reconcile_source_snapshot_depth on public.source_snapshots, owner postgres | yes/yes | six-RPC ACL draft; verify real trigger semantics |
| hv_title_dispatch_tick(integer) | active hv-title-dispatch cron as postgres | yes/yes | six-RPC ACL + coordinated worker caller draft |
| promote_accepted_full_depth_candidates(integer) | inactive harbourview-full-depth-adjudication-promotion cron as postgres | yes/yes | six-RPC ACL draft |
| hv_classify_corpus_dispatch(integer,integer) | hv_pipeline_tick definer, active hv-quality-pipeline cron postgres | no/no | worker caller draft |
| hv_reclassify_dispatch(text,integer) | no matching live direct caller | no/no | worker caller draft |
| hv_trigger_embed() | active hv-embed-every-30min cron postgres | no/no | worker caller draft |
| intel_pipeline_tick() | no matching live direct caller | no/no | worker caller draft |
| hv_alert_tick() | active hv-pipeline-alerts cron postgres | no/no | SMS caller draft |
| hv_gemini_embed_backfill_tick(integer) | no matching live direct caller | yes/yes | network RPC grant draft |
| prune_net_http_response() | active prune-net-http-response cron postgres | yes/yes | network RPC grant draft |

- All original six and both additional network RPCs retain effective postgres/service_role execute pre-remediation; caller fixtures assert intended boundaries. Some internal worker functions are postgres-only (service_role does not have execute); do not grant extra privileges.
- Catalog pg_depend identified one trigger dependency; exposed-schema routine substring search found hv_pipeline_tick -> hv_classify_corpus_dispatch, neither client role can execute wrapper. No direct policy matches for original six, no exposed-schema view matches for 13 targets. Role membership inspected: authenticator may SET ROLE anon/authenticated/service_role but does not inherit their grants automatically; postgres has memberships. No direct inheritance of privileged roles by anon/authenticated observed in inspected membership rows. This does not prove no dynamic, external, transitive or unindexed caller exists.
- Live worker slug scan: classification dispatch/reclassification/title/editorial tick are actual dispatchers; hv_classify_corpus_harvest only mentions slug (no net HTTP call). Discovery promotion routine mentions source-discovery-engine but no net HTTP get/post; actual direct cron source_discovery_engine_10min runs as postgres. Coordinated pending caller draft covers dispatch functions and requires explicit discovery cron rewire; not activated. hv-extract and discovery source occurrences of hv-classify are comments, not callers.
- GitHub default-branch code search found mainly migrations/docs for all 13 names and four slugs; not exhaustive for recovery branch, dynamically constructed calls or external services. Exact branch tracked-path inventory wired above, review its results before release. No direct client application call established by retrieved evidence.
- Managed pg_net: anon/authenticated/service_role have no direct login, authenticator can log in; all four effective roles have net schema USAGE, request SELECT/INSERT, response SELECT. Authenticator configured exposed schemas public, graphql_public, job_search, api (net/vault not listed). This does not prove no API reachability; preserve both managed permission preflight and indirect reachability preflight, verify Management API config, direct credential custody, API wrappers and external access. No managed ACL changes, secret reads, HTTP probes, or privileged function invocations performed.

### Remaining gates
- HV-001/003: exact branch path inventory, dynamic and external caller attestation, production-like full-schema integration, managed pg_net release decision, deploy/caller/secret cutover authorization; do not activate.
- HV-006: new offline app run and all 12 quarantine suites require actual results; retain every failing assertion and diagnose root cause.
- HV-002/004/005/007: semantic migration reconciliation, authorized governance credential and ruleset recovery, full backup/storage restore remain open.
- HV-008: real isolated pg_net now certified, full-schema triggers, concurrency, egress/DNS/redirect safety and extraction/provenance still required.

Release remains HOLD. No production changes authorized.

## Development optimization decision checkpoint — 2026-12-05

Decision evidence (not a new independent audit):
- [Application run 47560239056](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47560239056), job 145799600214: typecheck and build passed; standard regression 204 files passed, 2 skipped; 1,411 assertions passed, 15 todo. Explicit quarantine run: 6 files passed, 6 failed, 15 failed assertions. Lint: 69 errors, 249 warnings. Release certification failed. These are historical exact-run results, not current-head certification.
- Quarantine failure distribution: clinical interaction query (3), clinical corpus release (3), evidence OS (1), Command Centre (4), globe radial clearance (1), identity/org context (3). Includes behavioral and source-text assertions; do not weaken either without establishing the intended contract. Clinical fixture fallback and identity/membership behaviors require security/provenance review, not indiscriminate restoration.
- [Compared intervening edits](https://github.com/harbourviewcompany-create/harbourview-platform/compare/5312d64e1b862b9fa51bcdafaac3a52a42119252...608f719560eb2650918212bf7614d9369f30cc5d): concurrent changes include Command Centre, KYB gate/create route and new KYB authorization test, clinical/identity/globe tests, and isolated workflow. Preserve these; do not duplicate or overwrite while exact-code results are pending.
- Observed head 608f719560eb2650918212bf7614d9369f30cc5d: [isolated contracts 47561185490](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47561185490) in progress, [application certification 47561185525](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47561185525) queued, [governance 47561185501](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47561185501) failed at inspection. Do not claim green status from prior revisions.

### Prioritization decision
| Candidate | Evidence | Decision |
|---|---|---|
| HV-001/003 privilege and caller verification | E003/E004, managed ACL and deployed parity unresolved | P0 mandatory gate; continue independent read-only caller evidence and full-schema isolated validation |
| HV-006 application certification | Concrete CI failures, concurrent candidate fixes | P0; inspect exact candidate CI before further overlapping edits; retain all failing assertions |
| HV-002/004/005/007 migration, governance and recovery | E005/E007/E010 | P0; proceed on independent nonproduction tasks; no unauthorized credentials, ruleset mutation or deployment |
| HV-008 snapshot pipeline | E006: 2,202 failures of 2,203 cron runs; isolated pg_net passed historically | First evidence-backed intelligence vertical slice after prerequisite security gates; design/isolated tests can proceed without activation |
| HV-017/018/019 broad knowledge/search/AI architecture | No comparable quality, cost, or retrieval baseline certified | Defer architecture expansion; inventory existing capabilities and define evidence-based experiments before selecting new infrastructure |

ADR-ME-06: select a gated recovery + intelligence reliability strategy, not a rewrite or new technology adoption. Existing security/recovery requirements override discretionary weighted scores. Snapshot reliability is a demonstrated bottleneck; this does not prove it is the sole or globally optimal commercial investment. Prioritize measurable end-to-end source freshness, capture/harvest success, idempotency, evidence linkage and retrieval quality before expanding agent/graph infrastructure. Reassess after exact-head CI, caller inventory and full-schema results. Customer demand, live cost, and intelligence retrieval benchmarks are unknown; external competitor/technology comparison remains outstanding, not certified. No new hosted service selected.

Release HOLD; no production authorization or new deployment requested.

## Application remediation and caller inventory checkpoint — 2026-12-05

### Verified results before latest changes
- [Application run 47560239056](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47560239056), commit 5312d64e1b862b9fa51bcdafaac3a52a42119252: typecheck PASS, default regression PASS (204 test files / 1,411 tests; 2 skipped files, 15 todo), build PASS. Lint FAIL (69 errors / 249 warnings). Quarantine FAIL (six suites passed, six failed; 92 assertions passed, 15 failed of 107). This supersedes the earlier file-load failure. Do not claim all suites passed.
- [Recovery run 47560542364](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47560542364), commit b3651c607185c51ea44e690ec6c42a7ae4e9f6d0: both isolated recovery and real pg_net jobs PASS, including tracked-file caller inventory. Inventory found no direct app/lib/components callers for the 13 targeted RPC names; remaining matches are historical migrations, pending drafts, docs, tests, a replay preparation script and production security workflow. Worker slug references in hv-extract/discovery are comments, worker endpoints themselves, migrations and controlled drafts. No direct browser override of RPC grants inferred. Dynamic/external callers remain unproven. Catalog direct caller verification, tracked path inventory, role and policy checks are complete for this bounded scope; full-schema integration/production cutover remain gates.
- Additional deployed-only cron metadata: daily-job-pull and daily-follow-up-scheduler are active as postgres; retain for HV-003 canonical source and authorization reconciliation (not deleted or modified).

### Latest committed candidate changes (not yet certified by current CI)
- 7316b97e496bbd3e4334d331a2360fcf6d78ad41 / 1b16bb4841907f6cf16fc2ccba3868e56cf6b03c / 245e33935be9da95afe327de3c03d8f422c3fcaa: clinical interaction tests mock actual service client and supply source locator; test explicit development fixture state, production/no-opt-in denial, missing provenance review-required. No clinical production behavior weakened.
- 495ebf530f96fad12e3736a933aedb09367e0d11: globe test coordinates now generate a true 40.51 degree great-circle edge at 65N; preserve >35-degree setup check and 8-degree refinement assertion.
- 7b89298de8ca1db48530180cabf2cd2a8051de98: JSX entity correction for supply page.
- 41af79d5f895932a9d7311d0644751c901285220: fix 58 conditional-hook lint errors at root cause across BankingDirectoryPage, PriceIntelligencePage, LogisticsDirectoryPage, JobsBoardPage, InsuranceDirectoryPage, LandedCostPage. Loader owns unconditional loading/error hooks; loaded child owns data-dependent hooks. Preserve lazy data import and loaded behavior; add failed-load status. Real client navigation test remains required.
- be516c4d618d370a77c771c9732927acb6e56694: KYB gate now uses canonical API-schema service-client type rather than explicit any parameters. No gate behavior changed by this type-only patch.
- 2d97152e4606b930b7448df96c10b3244db6e064: reuse PR #2205 Suspense-aware Command regression tests (exact prior blob matched PR base). Preserve DOM assertions and add reviewed-signal differential count check.
- 6c7a66dc7219b09bfa44c4f37961ecfbd554cda6: reuse applicable organization test corrections from PR #2205, confirmed against atomic creation migration, current onboarding choices and full-document navigation. Did not blindly import PR's unrelated workflow and fixture changes; isolated atomic onboarding integration remains a separate task.
- e2cfa9c4b186c7bc72ab38713c684abb277cff4f / b907be9b3b75e8a81bd4cb6bb1a09d9622f66052 / 343ffa132593bf03a8293549bca12f4314c88046: align clinical static contracts to actual explicit-jurisdiction workspace and inspectable source locator, add behavioral missing-jurisdiction assertions. Preserve governed publication and fixture safeguards.

### Newly confirmed authorization defect (HV-003 subordinate finding HV-003-KYB-01)
- Existing participant POST /api/marketplace/deal-rooms/create accepted any truthy kyb_override with a reason after ordinary authentication, skipped KYB and proceeded to service-role insert. No administrator check in that route. This contradicted the canonical gate's admin-promotion-only override design. Existing admin match promotion has requireAdminAuth. No production endpoint invoked or exploited.
- 90f005af879aeb9155d85559ebf0d615dd6b3ced rejects participant overrides before service client creation, handles invalid JSON shapes, and always runs ordinary KYB gate for new rooms. Existing authorized room retrieval and normal valid room creation retained; admin route not changed.
- 608f719560eb2650918212bf7614d9369f30cc5d adds mocked route tests: authentication, six invalid override values, malformed payload, denied KYB and normal success. Verify exact candidate CI; no production release approval. Separate review needed for listing ownership resolution, active organization membership and administrator override audit semantics; do not change legitimate workflows without contract evidence.

### Current gate
- Latest application candidate: 608f719560eb2650918212bf7614d9369f30cc5d. [Application certification 47561185525](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47561185525) and [isolated contracts 47561185490](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47561185490) not completed at checkpoint. Application workflow is path-filtered; documentation-only register commits do not trigger another app run. Verify exact code diff/CI before marking fixes accepted.
- Prior six passing quarantined suites may be restored to default only after confirming final candidate results; keep explicit quarantine coverage and do not weaken assertions. Full app, governance authorization, managed pg_net permissions, migration ledger reconciliation, full-schema backup/storage restore, deployed function parity and production authorization remain HOLD gates.

## Intelligence collection hardening checkpoint — 2026-12-05

- Independently inspected [application certification 47561185525](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47561185525), job 145802660954, candidate 608f719560eb2650918212bf7614d9369f30cc5d. All five checks passed: typecheck, lint (0 errors, 249 warnings), standard regression (205 files passed, 2 skipped; 1,421 passed, 15 todo), explicit quarantine (12 files / 110 assertions passed), build. Subsequent test discovery/CI changes require new verification.
- HV-008: official pg_net documentation (https://supabase.com/docs/guides/database/extensions/pg_net) confirms post-commit dispatch and default six-hour response TTL. Supports existing split dispatcher/collector design; not proof of production reliability.
- 8c620956062f79d069a8e5fc06b4d20e45f4f434 extends existing SQL smoke with approval revocation, source URL change, disabling and newly required authentication; asserts no publication, freshness mutation or retained request.
- 8f4f7336868757ec6a993b2d2886467eff466028 fixes source-confirmed MIME classification gap: prefix matching admitted invalid lookalikes. Normalize case/parameters and accept exact supported media types only. Pending-review SQL, not applied.
- 6cb9b007ba590e9e7a77a3fbd93b0dad74a72a64 adds positive/negative MIME cases to existing smoke. Unsupported content must fail extraction, skip processing and retain no text/hash. [Isolated run 47565691957](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565691957) queued at inspection; [application run 47565692040](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565692040) pending. No local PostgreSQL/Docker runtime; new SQL assertions not yet certified. Earlier application run 47565429037 cancelled, not passed or failed.
- Decision: harden existing ingestion pipeline without additional infrastructure. Full-schema triggers, managed permissions, redirect/DNS safety, disaster recovery, deployed parity, commercial ROI and competitor comparison remain unverified. Preserve concurrent edits and inspect exact-code CI before more overlapping changes. Release HOLD; no production changes or spend authorized.

## Certification, restored regression gate and bounded recovery checkpoint — 2026-12-05

### Verified exact-code certification
- [Application run 47561185525](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47561185525), job 145802660954, commit 608f719560eb2650918212bf7614d9369f30cc5d: all five checks PASS. Typecheck, lint (0 errors, 249 warnings), default regression (205 passing files, 2 skipped, 1,421 passed assertions, 15 todo), 12 formerly quarantined suites (110 passed assertions), Next.js build. All 10 KYB route authorization tests passed. Total 1,531 passing Vitest assertions across the disjoint standard and quarantine runs. HV-003-KYB-01 isolated mocked authorization correction verified, not deployed; listing resolution, active membership and admin workflow remain separate dependencies.
- [Recovery run 47561185490](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47561185490) same commit: both jobs PASS (11 Node contracts, tracked caller inventory, disposable PostgreSQL, real pg_net HTTPS). Tree comparison between 608f7195 and 0492a4b35caea121b74473554c7194debfd2e7ea found only register changed; no hidden application edits between those commits.
- 47479f0363bb03cfec25198ecf3cd9526d71ad96 restores all 12 suites to default Vitest discovery, retains exact historical list as test:recovered, preserves test:quarantined as compatibility alias, asserts empty active quarantine and complete explicit coverage, and adds npm run test:security to existing offline workflow. [Recovery run 47565429112](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565429112) PASS. Application rerun 47565429037 cancelled by subsequent candidate; no claim of combined default-run success yet.

### HV-007 / HV-029 isolated atomic organization recovery
- 715bf41f64ebaab4ec6dbab12d4bae1fc9794e69 reuses exact two-column passport fixture correction from PR #2205, repairs existing organization E2E workflow migration selection, adds a third job to canonical recovery-isolated-contracts workflow, and tests actual migrations 20260814122000 and 20260920154810 in a fresh no-network PostgreSQL 17 container with synthetic auth users only. Existing PR/manual trigger scope retained; no production or external service credentials.
- [Organization job 145816448253](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565573221/job/145816448253) PASS, log markers ORGANIZATION_ATOMIC_CONTRACT=PASS and ORGANIZATION_FIXTURE_RESTORE=PASS. Assertions cover service-only create/invitation function grants, private invitation table and API view access, atomic workspace/admin membership/passport/active context, second organization, rollback of failed user creation, wrong email and expired invitation denial, idempotent consumption, existing role preservation, RLS nonmember active-context denial and cross-user preference protection. Actual pg_dump custom-format backup restored into separate database in same disposable cluster; verified restored row counts, invitations, preferences, RLS and ACLs. No production data/Storage, separate cluster roles, RTO/RPO, concurrency stress or real browser session certified. This is bounded synthetic recovery evidence, not full HV-007 closure.
- [Recovery run 47565573221](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565573221) completed SUCCESS on 715bf41f, including org, isolated Node/SQL (11/11) and real pg_net jobs. Application run 47565573257 cancelled by concurrent snapshot tests; latest concurrent source changes 6cb9b007/12eaf8c9 preserved. [Application run 47565692040](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565692040) and [recovery run 47565742827](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565742827) pending at inspection. Do not overwrite overlapping changes or treat cancelled runs as passes.

### HV-002 bounded collision reconciliation (read-only)
Inspected actual SQL object operations for all 19 files in nine duplicate-version groups and compared exact Git blob hashes across the current repository migration tree. Five duplicate groups include a redundant byte-identical repository alias; no canonical migration or release manifest changed. Historical reconciliation manifest 20260925 declares five renamed targets, none of those stated targets exists in the current tree; four have different extant adjacent aliases and one has none. This discrepancy must be reconciled rather than blindly following stale manifest instructions.

| Version | Distinct effects and evidence | Decision |
|---|---|---|
| 20260923043000 | Evidence lineage/RLS/views/assertion function vs Kazakhstan pathway/calendar data; Kazakhstan blob dcebd43f57e163d0481c2ab9bea823f006acc14e equals existing 20260923043001 alias | Exact repo alias identified; live ledger identity/effect not proven |
| 20260923060000 | Jurisdiction evidence schema/claims vs Oman enrichment; Oman blob ca2eb26bcf0c81e6628dc61958e4e257edb33b45 equals 20260923060001 alias | Jurisdiction migration exact live body confirmed at 20260924112814; Oman unresolved |
| 20260923063000 | Snapshot batch function/cron vs Montenegro evidence; Montenegro blob b0c20dea03f4836a86ceb459f2c371f90dcbe7ad equals 20260923063001 alias | Repo alias only; network/cron ordering requires isolated replay review |
| 20260923064000 | Four-jurisdiction evidence + capture_one_source_sync vs snapshot-depth trigger | Two distinct bodies, no exact alternate alias, preserve both |
| 20260923065000 | 291x32 dimension/state schema/views vs Tunisia/Tonga evidence | Live 20260924113009 name matches control plane but bytes differ; preserve both |
| 20260923070000 | Ghana format/calendar vs Kuwait/Libya enrichment; KW/LY blob 3fd9c2a5ac9e7522ff5d6f3f9fbbf4647dafa881 equals 20260923070001 alias | Repo alias only |
| 20260924073000 | Depth evidence/conflicts/research/policy schema vs Senegal enrichment; Senegal blob 0485800b9438ec10d3a4c956227b97080cf37d8a equals 20260924073001 alias | Repo alias only |
| 20260924150000 | Authoritative evidence backfill vs heatmap publication data | Live row named publish_heatmap_us_states_and_priority_nationals has null statements; no content equivalence |
| 20260925060000 | Dimension adjudication functions/schema, dimension RLS hardening, Kyrgyzstan enrichment | Three distinct bodies, no exact alternate alias; dependency order unresolved |

- Live migration metadata inspection found only three normalized name matches among 19 colliding files. Using server-side SHA-1 Git-blob framing on single recorded SQL statement (no SQL text returned), live 20260924112814 is exact 12,682-byte blob 8f0d763dd859003e52a43cfb46a7d58882dd62ee matching 20260923060000_jurisdiction_evidence_depth_291.sql. Live 20260924113009 is 15,412-byte blob 740c82cff94a61d6de8de293eec2ec42929ca87c, differs from checked 7451f04ace90a5ccb2ba4cb6c7fadfabe1f22bf3 even after trailing-newline variant. No automatic equivalence manifest entry for ambiguous shared version; require canonical identity resolution before changing release controls. Remaining 16 names not matched by this bounded metadata query; do not infer not applied.
- HV-002 next gate: compare distinct live control-plane SQL effects and actual postconditions, reconcile stale collision map, review canonical replay planner and full isolated replay; no automatic rename/skip/ledger repair. Remaining 163 unreferenced versions still require review. These nine groups are now classified by source operations/alias evidence, not certified semantically reconciled.

### HV-003 managed network reachability checkpoint
- Read-only catalog check against current exposed schemas identifies five client-executable routines with direct network or Vault references: capture_one_source_now, capture_source_snapshot_batch_v2, hv_title_dispatch_tick (definers), hv_gemini_embed_backfill_tick and prune_net_http_response (invokers). All five already covered by existing pending grant corrections. No matching exposed view or unreviewed direct-login role found by preflight predicate. This is bounded literal-reference evidence, not proof of no transitive/dynamic access; managed net table ACL gate still fails, external credentials and API configuration unverified. No secrets, request payloads or actual function invocations.

### Decision and handoff
- HV-006 prior application failures resolved at exact certified code; zero active quarantines committed. Combined regression/security run has now passed at 6cb9b007; see final evidence below. Existing 249 lint warnings, 15 todo and 2 skipped files remain technical debt.
- HV-003 KYB candidate verified in isolated application tests, not production. HV-007 synthetic restore passed; full database/storage restore still blocked by isolated real backup access and authorization. HV-005 active main ruleset gate remains failed; owner/admin verification required. HV-008 concurrent snapshot hardening is under CI; do not duplicate it.
- Release HOLD. Preserve production SHA and all authorization boundaries. Next executable work: inspect newest exact-code app and recovery runs, resolve actual remaining failures, then continue HV-002 collision semantic comparison and full-schema/recovery prerequisites. Do not introduce competing infrastructure.

## Evidence completeness and consolidated certification checkpoint — 2026-12-05

- [Isolated run 47565691957](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565691957), candidate 6cb9b007ba590e9e7a77a3fbd93b0dad74a72a64: all three jobs passed. Job 145816827710: 11/11 JavaScript recovery contracts and disposable PostgreSQL smoke including approval revocation and exact MIME cases; job 145816827547: REAL_PGNET_CONTRACT=PASS; job 145816827679: ORGANIZATION_ATOMIC_CONTRACT=PASS and ORGANIZATION_FIXTURE_RESTORE=PASS. Synthetic organization restore is not full production database/storage recovery.
- [Application certification 47565692040](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565692040), job 145816843504: typecheck, lint (0 errors, 249 warnings), consolidated regression (217 files passed, 2 skipped, 1,531 assertions passed, 15 todo), explicit recovered suites (12 files, 110 assertions passed), security (21 files, 123 assertions passed), build all passed. Recovered/security reruns overlap the main regression count and must not be summed as unique tests. HV-006 isolated application gate passed for this candidate, not production acceptance.
- HV-008/HV-010: code inspection showed the collector accepted all 2xx responses as potential successful evidence, including HTTP 206 fragments, and classified null text/plain content inconsistently. RFC 9110 sections 6.4.1 and 15.3.7 (https://www.rfc-editor.org/rfc/rfc9110.html) distinguish full GET representations from partial content. No range assembly is implemented. d7b013afb611a19bc25ce876eda3d6214675945c restricts extraction success to HTTP 200, rejects null/empty content and records explicit failure reason. This is a conservative source capture contract, not proof that every HTTP 200 body is complete or authoritative.
- df8cc48e59580a766daf2fd774102d79d1eae3fd adds executable SQL regression for full 200, partial 206, 204, whitespace-only and null 200 responses; verifies failed extraction/skipped state/no evidence text or hash, and specific reason. [Isolated CI 47566006482](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47566006482) queued at inspection; this change is not yet certified.
- Next: verify exact-code CI, resolve full-schema/egress/managed ACL gates, and measure source health via existing registry/snapshot schema before expanding knowledge infrastructure. Production HOLD, no activation, migration, merge, spend or credential changes.

### Final exact-code verification — 2026-12-05
- [Application certification 47565692040](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565692040), commit 6cb9b007ba590e9e7a77a3fbd93b0dad74a72a64, job 145816843504: all six checks PASS. Default npm test now executes 217 passing files, 1,531 passed assertions, 2 skipped files and 15 todo. Recovered targeted run 12 files/110 assertions PASS. Explicit security run 21 files/123 assertions PASS. Targeted counts overlap default suite, not additive. Typecheck, lint (0 errors/249 warnings) and build PASS. KYB suite 10/10 included in default. This verifies zero active Vitest quarantine and restoration to standard gate, superseding cancelled reruns.
- [Recovery certification 47565742827](https://github.com/harbourviewcompany-create/harbourview-platform/actions/runs/47565742827), commit 12eaf8c92274bc5d218691c1351f2170ea5f9e49: all three jobs PASS (145816993111 isolated Node/SQL 11/11 and caller inventory; 145816992958 real pg_net; 145816993083 organization migrations and actual synthetic restore). Markers REAL_PGNET_CONTRACT=PASS, ORGANIZATION_ATOMIC_CONTRACT=PASS, ORGANIZATION_FIXTURE_RESTORE=PASS. This also verifies the concurrent snapshot hardening at that exact recovery commit, not production integration.
- Full Git tree comparison from application-tested 6cb9b007 to 713f3239de3f89e861e4ed680d5c110202feb47f shows only pending-review snapshot SQL and register changes. Recovery-tested 12eaf8c9 includes the SQL candidate. No production release certification claimed; preserve separate test evidence by exact commit. Production main and Vercel alias both remain 157768d6fb57482580bc2ab55ed43470c131a964, Vercel READY. Governance remains failed (active main ruleset unavailable/incomplete/unauthorized). No production change, merge, credential rotation, deployment or migration applied.
- Next work package HV-002: reconcile live 20260924113009 vs repository control-plane schema, resolve the five exact aliases and four nonalias collision groups under canonical migration ownership policy, then expand disposable full-schema replay and restore. Independent P0 release blockers: authorized governance credentials/ruleset, managed pg_net ACL/custody, dynamic/external caller attestation, full DB/Storage restoration, deployed function parity. Release HOLD.
