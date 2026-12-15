# Harbourview Database Control

## Purpose

This file controls Harbourview database, Supabase, RLS, service-role and data-model work. It prevents unsafe migrations, schema assumptions and public leakage of private marketplace or intelligence data.

## Required database ticket fields

Every database-affecting ticket must state:

- Environment: local, preview, staging or production
- Tables and columns affected
- RLS policies affected
- Functions, triggers or views affected
- Service-role paths affected
- Public API routes affected
- Migration file name
- Backward compatibility impact
- Rollback or forward-fix path
- Required tests
- Human approval status

## Current verified database-adjacent evidence

`docs/control/PROJECT_STATE.md` records production marketplace smoke evidence for:

- `quote_routing`
- `listing_submission`
- `wanted_request_submission`
- smoke cleanup to `closed`

This proves the recorded smoke path at the recorded commit. It does not prove unrelated database state.

## Data classification

| Data class | Examples | Public visibility |
|---|---|---|
| Public listing display fields | Approved title, category, general description | Only after review |
| Submission contact data | Name, email, phone, company, private notes | Never public by default |
| Buyer inquiry data | Quote request, requirements, buyer identity | Never public by default |
| Wanted request submitter data | Contact and negotiation details | Never public by default |
| Source/provenance data | Source URLs, evidence, review workflow | Admin/operator only |
| Admin workflow data | Status history, internal notes, decisions | Admin/operator only |
| Secrets | Supabase keys, tokens | Never logged or exposed |

## Public visibility rule

Public users must not see:

- Source URLs
- `View source listing`
- Evidence captured
- Provenance logs
- Internal review workflow
- Internal notes
- Raw submitter contact data
- Buyer identity fields
- Service-role diagnostics

## Decision Intelligence Stage 0 product boundary

Stage 0 customer/product reads are not direct table SELECTs. Authenticated Intel/operator product users consume only the tier-gated `SECURITY DEFINER` RPC `api.get_intel_event_dossier(text)` and `api.resolve_intel_event_route(text)`. Server dashboard hydration uses the service-role-only `api.resolve_intel_dashboard_routes(text[])` helper. Canonical bases, allowlisted dossier views and raw evidence remain staff/service paths. Full migration, RLS and publication rules live in `docs/control/INTEL_DECISION_OS_RLS_MIGRATION.md` and `docs/control/INTEL_DECISION_OS_EXISTING_TARGET.md`.

## Migration rules

Every migration must:

- Be additive where possible
- State RLS impact
- Avoid destructive operations unless approved
- Preserve existing data unless approved
- Include rollback or forward-fix notes
- Avoid real confidential seed data
- Be testable locally or in a controlled environment

Forbidden without explicit approval:

- Dropping tables or columns
- Disabling RLS
- Broadening public select policies
- Granting write access to anon users beyond approved intake paths
- Exposing service-role behavior through public routes
- Backfilling production data without dry-run evidence

## RLS posture

- Public read is deny-by-default unless intentionally public
- Public insert may exist for controlled intake forms only
- Admin/operator access must be role-gated
- Service role access must remain server-only
- Provenance and evidence fields are private by default

## Service role rules

Service-role code must be server-side only, never log raw keys, validate inputs, avoid browser bundle exposure and return minimal diagnostics.

## Required verification

Database changes require static route/action review, migration review, RLS review, typecheck, build, targeted data-path tests and public leakage tests where public routes are affected.

## Completion criteria

Database work is complete only when environment, SQL/migrations, RLS impact, public/private exposure, tests and production approval status are all recorded.

## 2026-07-13 — Digest LLM fallback + pipeline_manual_review_queue

- Environment: production (`zvxdgdkukjrrwamdpqrg`)
- Tables/columns: new `public.pipeline_manual_review_queue` (id, pipeline, reference_date, reason, detail, created_at, notified_at, resolved_at, resolved_by; unique on pipeline+reference_date); `_digest_jobs` and `_editorial_digest_jobs` gained a `provider` column
- RLS: `pipeline_manual_review_queue` has RLS enabled, no policies (service-role only, matching `service_role`'s RLS-bypass default; no anon/authenticated grants — internal ops data, not a public surface)
- Functions replaced (all additive/backward-compatible, no signature changes): `run_daily_digest()`, `run_editorial_digest()`, `run_signal_extraction(integer)`
- Public API routes affected: none directly; `app/api/dashboard/digest/route.ts` continues reading `daily_digest` unchanged — it now just gets fresher data
- New route: `app/api/cron/pipeline-manual-review-notify` (service-role, `db.schema='api'`, reads/updates via new `api.pipeline_manual_review_queue` security-invoker view)
- Migration files: `20260713213101_digest_llm_fallback_and_manual_review_queue.sql`, `20260713213743_expose_pipeline_manual_review_queue_via_api.sql`
- Backward compatibility: additive only — existing `daily_digest`/`_digest_jobs`/`_editorial_digest_jobs` rows and callers untouched; `run_signal_extraction`'s only change is one `INSERT` in its existing all-degraded branch
- Rollback: `DROP VIEW api.pipeline_manual_review_queue; DROP TABLE public.pipeline_manual_review_queue;`, revert the three functions to their prior `CREATE OR REPLACE` bodies (see migration history), `ALTER TABLE ... DROP COLUMN provider` on both job tables. Forward-fix preferred — see Evidence Log for live-recovery proof same day.
- Required tests: `npm run lint` / `npm run typecheck` / `npm run test` / `npm run build` all clean on this change (see Evidence Log)
- Human approval status: Tyler approved scope (3-tier fallback on both digest functions + manual-review bucket with daily email notification) via explicit go-ahead in-session before any migration was applied

## 2026-08-20 — PR #1598 classifier pre-filter and authoritative review queue

- Environment: repository/local verification only. Production was inspected
  read-only for current function/cron authority; no SQL write, migration apply,
  cron change, deployment or merge was performed.
- Tables: proposed internal
  `public.hv_signal_review_queue`,
  `public.hv_classify_prefilter_dispositions` and
  `public.hv_pipeline_stage_log`.
- RLS/ACL: all three tables enable RLS; `anon` and `authenticated` receive no
  privileges; `service_role` receives read-only table access. Queue DML occurs
  through service-role-only `SECURITY DEFINER` RPCs. Classifier dispatch and
  promotion do not gain service-role execution.
- Functions changed:
  `hv_classify_corpus_dispatch(integer,integer)` extends the exact August 14
  budget/five-attempt/manual-review path with translated-text pre-filtering;
  `hv_promote_signals(numeric)` adds borderline queueing while retaining the
  `classifier_validation` gate; review approve/reject/list and pre-filter helper
  functions are added.
- Functions deliberately unchanged: `hv_classify_corpus_harvest`,
  `hv_dedup_assign`, `hv_pipeline_tick` and `hv_quality_promote_tick`. This
  preserves HNSW KNN, `pg_catalog, public, extensions` operator resolution and
  the pending-embedding exclusion.
- Indexes: no new vector index. `idx_signals_embedding_1024_hnsw` remains the
  sole canonical index; the draft duplicate
  `signals_embedding_1024_hnsw_idx` was removed from the migration.
- Cron state: read-only 2026-08-20 evidence records
  `hv-quality-pipeline = */30 * * * * / active` and
  `hv-quality-promote = 10,40 * * * * / active`. The migrations contain no cron
  mutation and the apply checklist requires pre/post equality.
- Public API/routes: none. The new objects contain internal operational
  dispositions and review state; no public DTO or customer-visible field is
  added.
- Migration files:
  `20260820130000_hv_pipeline_optimization.sql` and
  `20260820131000_hv_review_queue_resolve.sql`, ordered as listed.
- Backward compatibility: current function signatures remain callable; the
  classifier adds only a bounded selection gate. Filtered inputs receive an
  explicit stored disposition and changed translated input is re-evaluated.
  Human rejection writes an authoritative marker and blocks later automatic
  promotion.
- Forward-fix: use a new migration based on
  `20260814180000_bound_classify_retries.sql` (dispatch/harvest),
  `20260814143000_fix_hv_dedup_assign_search_path.sql` (dedup),
  `20260730184257_fix_duplicate_dispatch_translate_and_embed.sql` (tick), or
  `20260723084602_stage_c_classifier_validation_gate.sql` (promotion). Do not
  restore the stale July baseline or drop the additive audit tables.
- Replay fidelity: the temporary verification workspace alone restores the
  missing `pg_trgm` prerequisite and policy identities, skips absent
  production-local staging relations while hardening every extant relation,
  evaluates the reconstructed `source_registry.content_type text[]` shape
  correctly, places the recorded production-shape Clinical reconciliation before
  its fail-closed preflight, additively reconciles the recorded legacy and
  Prescriber OS concept, alias and claims-table contracts, resolves hard-coded
  cron IDs through the recorded by-name successor and gives each exact duplicate
  repository version a unique replay-only version. No checked migration
  filename/body or production-ledger row is changed.
- Required tests: full production-faithful zero-state replay through both files,
  same-database idempotent replay, PostgreSQL 17 targeted behavior,
  multilingual fixture recall, RLS/ACL assertions, SQL parse/static contracts,
  typecheck, build and security suites. Exact results are recorded in
  `EVIDENCE_LOG.md` and the PR body.
- Human approval status: authorized to repair and verify PR #1598 only.
  Production apply, cron mutation, deployment and merge remain unapproved.

## 2026-08-28 — run_signal_counterparty_extraction() CTE-scope defect

- Environment: production (`zvxdgdkukjrrwamdpqrg`). **Not applied.** Migration is
  committed and awaiting apply sign-off; production still carries the defect.
- Tables/columns: none. No schema object is created, altered or dropped. The only
  effect is the text of one function body.
- Defect: the collect branch of `public.run_signal_counterparty_extraction()`
  ends its `WITH resp -> parsed -> ok -> extracted -> ins -> mark_used -> done`
  chain with `select count(*) from ins into v_inserted;`, then references
  `(select provider from parsed)` from a *separate* `RETURN` statement. CTEs are
  scoped to the statement that defines them, so every collect-phase call raises
  `ERROR: relation "parsed" does not exist`, aborting the transaction and rolling
  back the `ia_counterparties` upserts, the `ia_signals.counterparty_extracted_at`
  marks and the `_counterparty_jobs.collected` flag written by the same statement.
- Observed impact (read-only `cron.job_run_details` query, 2026-08-28): the
  `counterparty-extraction` cron failed **161 consecutive runs**, every run since
  2026-08-24 18:10 UTC. Last success 2026-08-24 17:40 UTC. No counterparties were
  extracted in that window.
- Functions replaced: `public.run_signal_counterparty_extraction()` only. Signature,
  return shape and JSON keys are unchanged — `provider` is still returned, now via a
  variable resolved inside the CTE's own statement.
- Explicitly NOT changed: `run_daily_digest()` and `run_editorial_digest()` were both
  inspected and neither carries this defect. Both already resolve
  `(select provider from parsed)` inside their `select ... into v_signals` /
  `into v_items` statement and return the variable — which is the shape this fix
  adopts. Leaving them untouched is deliberate.
- Repository/production drift (pre-existing, NOT resolved here): the committed body
  in `20260704135057_fix_unprotected_http_content_cast.sql` returns no `provider`
  key at all and therefore has no defect. Production's live body has diverged — it
  carries a Gemini fallback, a provider-degradation check and a
  `pipeline_manual_review_queue` path that appear in no migration in this
  repository, and the `provider` key arrived with them. Closing that drift means
  adopting a body this repository has never reviewed; that is a separate decision
  with a separate blast radius and is not taken here.
- Migration file: `20260828022000_fix_counterparty_extraction_cte_scope.sql`. It is a
  targeted patch over `pg_get_functiondef()` (house pattern from
  `20260815234000_daily_brief_lineage_hardening.sql`), not a restated body —
  restating would silently revert the drifted live behaviour. It converges from
  either starting body: it patches the live body, no-ops on the committed body
  (which is already correct), and raises on anything else.
- Grants: unchanged. Current ACL is `postgres=X/postgres` — no `service_role` grant
  and no PUBLIC. `CREATE OR REPLACE` preserves the existing ACL, so the migration
  neither widens nor narrows it. The house `grant execute ... to service_role` line
  used by sibling digest migrations was deliberately **not** copied, because here it
  would be a privilege widening.
- Backward compatibility: the returned JSON keys and their meanings are identical.
  Callers see a successful collect phase where they previously saw an exception.
- Rollback: write a **new forward migration** applying the two replacements in
  reverse (`v_old` and `v_new` swapped). Do **not** edit and re-run the original
  file: once applied its version is recorded in
  `supabase_migrations.schema_migrations`, so it will not re-run, and editing a
  recorded migration breaks its content-hash binding under
  `check-pending-production-migration-decisions`. Reversal is mechanically
  possible because the marker the file guards on,
  `(select provider from parsed)`, survives the patch -- it moves into the
  `select ... into v_inserted, v_collect_provider` statement rather than being
  deleted -- so a reverse patch is not blocked by the guard; verified on a local
  PostgreSQL 16 cluster. No data is written; no object is created or dropped.
- Required tests: verified on a throwaway local PostgreSQL 16 cluster against a
  structurally faithful reproduction — production's failure reproduced
  byte-identically, the migration applied, the same call then returned
  `{"ok": true, "phase": "collect", "provider": "anthropic", "counterparties_touched": 1}`,
  and the previously-rolled-back side effects committed. Replay path and fail-loud
  path also verified. Full results in `EVIDENCE_LOG.md` and the PR body.
- Human approval status: Tyler approved the fix in-session after being shown the
  diagnosis. **Apply to production and merge remain unapproved.**

## 2026-08-28 — counterparty extraction: unreachable degradation alarm + silent success

- Environment: production (`zvxdgdkukjrrwamdpqrg`). **Not applied.** Committed and
  awaiting apply sign-off.
- Tables/columns: none created, altered or dropped. The only effect is the text of
  one function body. One new row *type* may now appear in the existing
  `public.pipeline_manual_review_queue` (`pipeline = 'counterparty_extraction'`),
  which that table already accommodates.
- Defect 1 — **the all-providers-degraded alarm was unreachable.** The fire branch
  of `run_signal_counterparty_extraction()` measures the recent failure rate for
  `anthropic` only, then selects `gemini` unconditionally whenever a gemini key
  exists. `v_provider` is therefore never null while that key is configured, so the
  `all_configured_llm_providers_degraded` insert below it cannot fire — precisely
  the condition it exists to catch. Verified live 2026-08-28: Anthropic returning
  HTTP 400 "credit balance is too low" and Gemini returning HTTP 429 quota
  exceeded, simultaneously, with no queue row and no notification.
- Defect 2 — **the collect phase reported success when it did nothing.** On a
  non-200 the chain yields no rows, nothing is written, the job is still marked
  collected, and the function returns a bare `ok: true`. Before
  `20260828022000` a broken pipeline at least showed red in
  `cron.job_run_details`; afterwards the identical broken pipeline shows green.
- Functions replaced: `public.run_signal_counterparty_extraction()` only. Signature
  unchanged. The collect-phase return gains `llm_status_code` and `degraded`;
  existing keys and their meanings are unchanged.
- Alerting: **no new cron and no new delivery channel.** The fix makes the existing
  `pipeline_manual_review_queue` insert reachable, and the existing daily cron at
  `app/api/cron/pipeline-manual-review-notify` already emails any unnotified row
  regardless of pipeline name (verified: it filters only on `notified_at is null`).
  `INTELLIGENCE_ARCHITECTURE_SPEC.md` Stage G warns against "adding a new always-on
  cron to solve an always-on-cron problem" and leaves the delivery-channel choice
  as an open owner decision; this reuses what is already built and wired.
  `lib/pipeline/manualReviewNotification.ts` gains a `counterparty_extraction`
  label so the alert renders a name rather than the raw key.
- Repository/production drift (pre-existing, NOT resolved here): no committed
  migration gives this function a gemini fallback, a provider-degradation check or
  the `all_configured_llm_providers_degraded` path — verified across all three
  migrations that define it (`20260704133107`, `20260704135057`, `20260828022000`).
  That logic exists only in an uncommitted production rewrite. Closing the drift
  means adopting a body this repository has never reviewed; that remains a separate
  owner decision. The migration therefore patches the production body, emits a
  NOTICE naming the drift on the committed body (which has no provider-selection
  block to correct), and raises on any third body.
- Migration file: `20260828153000_counterparty_extraction_degradation_visibility.sql`.
- Coverage: `tests/sql/counterparty_extraction_degradation_dry_run.sql`, run by
  `.github/workflows/counterparty-extraction-degradation-dry-run.yml` on
  PostgreSQL 17. It builds a production-shaped function from scratch, reproduces
  both defects, applies the migration and asserts both are closed — the only
  automated coverage of the production-only patch path, since a repository-backed
  reset never produces that body.
- Grants: unchanged. ACL is `postgres=X/postgres`; `CREATE OR REPLACE` preserves it.
- Backward compatibility: additive to the returned JSON. A healthy provider is still
  selected exactly as before (asserted).
- Rollback: a NEW forward migration applying both replacements in reverse. Do not
  edit and re-run the original file — its version is recorded once applied and it
  will not re-run, and editing a recorded migration breaks its content-hash binding.
- Required tests: dry run green on PostgreSQL 16 locally (4/4 assertions) plus the
  repository-body no-op and unrecognized-body raise paths; full results in
  `EVIDENCE_LOG.md` and the PR body.
- Human approval status: Tyler approved this scope in-session after being shown the
  diagnosis. **Apply to production and merge remain unapproved.**

## Market Access evidence tranche 2 (2026-09-07)

- Migration: `supabase/migrations/20260907120000_market_access_evidence_tranche_two.sql`.
  Controlling document:
  `docs/control/REGULATORY_MARKET_ACCESS_EVIDENCE_TRANCHE_20260907.md`.
- Scope: 18 rows inserted into `public.regulatory_market_access_evidence`, then
  `api.refresh_verified_market_access_tiers` is called. No DDL. No table other than
  the evidence table is written; `countries.regulatory_tier` (the legacy advisory
  field) is never modified — only `verified_regulatory_tier` and its three
  companion columns, and those only through the refresh function.
- Grants: unchanged. The migration adds no object and alters no ACL.
- Constraint surface exercised: `tier` check, `..._expiry` (`expires_at >
  verified_at`), the `jurisdiction_iso2` FK to `public.countries(iso_alpha2)`, and
  the `..._one_active_direct` partial unique index (at most one active direct
  authority per jurisdiction). All 18 targets confirmed present in
  `public.countries` and unpublished before apply, so no index collision.
- Idempotency: `on conflict (evidence_key) do update`. Re-running the migration is
  safe and was verified.
- Fail-closed behaviour verified, not assumed: an omitted jurisdiction stays
  `NULL`; an expired row neutralises its jurisdiction on the next refresh.
- Known trap, now documented: `verified_at` must be backdated. The resolver
  requires `verified_at <= now()`, so a wall-clock timestamp that is still in the
  future when the migration runs produces a clean apply that publishes nothing.
  This was caught in validation, not in production.
- Rollback: `delete from public.regulatory_market_access_evidence where
  evidence_key like 'hv-mkt-%-20260907';` then re-run the refresh. Returns the 18
  jurisdictions to neutral.
- Sourcing caveat carried forward: no `authority_url` in this tranche was fetched
  and read directly (egress blocked). Spot-check the URLs from an unrestricted
  network before applying to production.
- Human approval status: Tyler set the sourcing bar on 2026-09-07.
  **Apply to production and merge remain unapproved.**

## Market Access evidence tranche 3 (2026-09-07)

- Migration: `supabase/migrations/20260907140000_market_access_evidence_tranche_three.sql`.
  Same controlling document as tranche 2.
- Scope: 29 rows inserted into `public.regulatory_market_access_evidence`, then the
  refresh function is called. No DDL, no grant change, no other table written.
- **First `prohibited` rows on the globe.** No jurisdiction previously carried a
  published `prohibited` tier, so this migration changes what the map renders in a
  visible, user-facing way — a jurisdiction moves from neutral gold to an explicit
  closed-market colour. Treat it as compliance-facing published content.
- Constraint surface: identical to tranche 2. Verified live before commit that all
  29 ISO codes exist in `public.countries` and none already publishes, so neither
  the FK nor `..._one_active_direct` can fail on apply.
- Tranche independence verified: after applying tranche 3 on top of tranche 2, all
  18 tranche-2 rows report `verified_unchanged`.
- Idempotency: `on conflict (evidence_key) do update`, same as tranche 2.
- Rollback: the `hv-mkt-%-20260907` prefix covers tranches 2 and 3 together, so the
  single documented delete plus refresh reverts all 47 rows to neutral.
- Sourcing caveat carried forward: no `authority_url` was fetched and read directly.
- Human approval status: scope directed by Tyler on 2026-09-07 ("All markets
  matter"). **Apply to production and merge remain unapproved.**

## Command overview view stamp (2026-09-16)

- Migration: `supabase/migrations/20260916220000_command_last_viewed_at.sql`.
  Controlling document: `docs/COMMAND_SURFACE_SPEC.md` §4.1.
- Scope: one nullable `timestamptz` column, `command_last_viewed_at`, added to
  `public.user_dashboard_preferences` via `add column if not exists`, plus a
  column comment. No new table, no RLS change, no grant change, no data written,
  no other table touched.
- **No new RLS policy is needed and none was added.** That table's existing
  select/update/insert/delete policies are row-scoped on `auth.uid() = user_id`
  and are column-agnostic, so the new column inherits per-user isolation. The
  policies were last hardened by `20260708214318` and `20260831011430`.
- Data classification: per-user behavioural timestamp (internal). It records
  only when a user opened their own Command overview. It is written by the
  authenticated user's own session through `PATCH /api/dashboard/preferences`,
  which resolves `user_id` from `auth.getUser()` and never from the request body.
- Client cannot set an arbitrary time. The API accepts `true` ("stamp now",
  server clock) or an ISO string, and rejects any timestamp in the future — a
  stamp ahead of `now()` would silently suppress every later delta.
- Nullable with no default, deliberately: NULL means "never viewed" and the UI
  renders first-visit counters rather than a misleading zero delta. Existing
  rows therefore need no backfill.
- Rollback: `alter table public.user_dashboard_preferences drop column if exists
  command_last_viewed_at;`. Blast radius is the Command delta line only; the
  surface falls back to its counters when the column is absent from the payload.
- **Not applied to production.** Per `docs/control/AGENT_OPERATING_FACTS.md` §1,
  merging this migration does not apply it; `supabase-migrate.yml` is
  `workflow_dispatch`-only. Applying to production requires Tyler's explicit
  sign-off under `CLAUDE.md` Rule 3c and is **not** covered by the approval of
  the spec that authorised writing this code.

## Remaining historical control entries

Historical database-control entries below this line are preserved in git history from prior DATABASE_CONTROL commits and in `docs/control/EVIDENCE_LOG.md`. New Decision Intel Stage 0 work is governed by the Stage 0 product boundary section above plus `INTEL_DECISION_OS_RLS_MIGRATION.md`.

## December 2026 audit repair: profile and billing authority

Canonical project: `zvxdgdkukjrrwamdpqrg`. Read-only catalog inspection on
2026-12-14 confirmed that authenticated users could INSERT and UPDATE their own
`user_profiles` rows, including billing tier/customer fields. RLS ownership did
not constrain columns. No customer payloads were read for this verification.

- `20261214204004_protect_profile_entitlements.sql` revokes table and independent
  column write grants from public/anon/authenticated, then grants authenticated
  UPDATE only on existing `full_name`/`company` columns. Signup/service paths
  create profiles. Tier, role, customer mapping, IDs and timestamps are service
  controlled. Existing own-row SELECT and UPDATE RLS remain enforced.
- `20261214204012_atomic_billing_snapshot.sql` creates service-only customer leases
  and fenced snapshot RPCs. Acquire before reading Stripe; exhaust pagination;
  submit the complete authoritative subscription list. Snapshot application
  locks the lease/profile and transactionally updates subscription records and
  aggregate tier. Missing snapshot subscriptions become canceled without
  deleting history. An expired or replaced owner cannot apply a snapshot.
- Auth metadata cache is merged into `auth.users.raw_app_meta_data` in the same
  fenced transaction. The snapshot RPC is SECURITY DEFINER with a fixed search
  path, service-role-only EXECUTE and an explicit `auth.role()` check; no external
  Auth API write can race the transaction. Unrelated metadata is preserved.
  Existing JWTs still require refresh; current-request profile checks are preferred.
- Standalone synthetic PostgreSQL17 tests are in `tests/sql/billing-security-*`.
  They verify privilege denial, safe display edits, competing lease owners,
  snapshot upgrade/downgrade, and expired-owner rejection. They do not establish
  complete Supabase migration replay or production deployment success.

Production execution remains serialized by the release coordinator after review,
merge and isolated rehearsal. Never apply every historical ledger gap blindly:
remote timestamp/name aliases and superseded definitions require individual
reconciliation evidence. Do not mark versions applied unless actual effects and
provenance have been verified.

Rollback: prefer a forward fix. Retain the profile privilege restriction;
restoring prior broad grants reopens a confirmed vulnerability. Before reverting
billing application callers, disable checkout/webhook processing or roll them
back together; retain the lease table and subscription history. Removing the
new functions/table is only safe once no deployed caller depends on them. The
additive subscription columns need not be dropped. No production rollback or
mutation was performed during the audit repair rehearsal.
