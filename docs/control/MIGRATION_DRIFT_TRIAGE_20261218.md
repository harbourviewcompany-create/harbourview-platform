# Migration drift triage — 2026-12-18

Read-only comparison of the live `supabase_migrations.schema_migrations` ledger (1,099 rows, newest 20260925233603) against `supabase/migrations` on `main` (1,333 versions) after #2238 merged. **No production data or ledger row was changed.** Method: statement-content md5/length comparison, repo-name ↔ live-name matching, and read-only existence checks of created objects in `pg_class` / `pg_proc` / `pg_trigger` / `information_schema.columns`.

The drift gate flagged **233** committed-but-unapplied versions; **104** were already baselined. Of the **129** new ones:

| Outcome | Count |
|---|---|
| Recorded as content-verified equivalences in this PR | 14 |
| Byte-identical but not recordable (version shared by 2 repo files, or already mapped to another repo version) | 2 |
| Live row has the repo version in its name, content differs | 17 |
| Same slug applied live under another version, content differs | 13 |
| No live counterpart found | 83 (of which 4 are newer than the live ledger's last row) |

Gate after this PR (run locally with the workflow's exact arguments): committed_not_applied 233 → 219, equivalence_mismatches 0. **The gate stays red** until the remaining 115 are applied, withdrawn, or equivalence-attested.

## Added equivalences (repo version → live version)

- `20260919190000` → `20260920023351`  optimize_talent_candidate_rls_and_function_search_path
- `20260920063000` → `20260920102919`  add_missing_digest_foreign_key_indexes
- `20260920064000` → `20260920103012`  optimize_signals_search_and_reviewed_feed
- `20260920065000` → `20260920103108`  optimize_source_registry_and_entity_job_queues
- `20260920193000` → `20260920111137`  optimize_pipeline_pending_work_indexes
- `20260920195000` → `20260920114307`  optimize_source_failure_quarantine_lookup
- `20260920200000` → `20260920115632`  optimize_import_promotion_queue
- `20260920203000` → `20260920131840`  optimize_dedup_pending_target_scan
- `20260920204000` → `20260920132048`  optimize_entity_label_lookup
- `20260922113000` → `20260922110659`  jurisdiction_depth_integrity_view
- `20260922230000` → `20260924112808`  full_depth_intelligence_contract
- `20260924133000` → `20260924113301`  reconcile_291x32_coverage_states
- `20260925190000` → `20260925183217`  progressive_depth_cycle_batch_tuning
- `20260925200000` → `20260925145633`  publish_heatmap_au_de_subnational

## DDL objects verified present in production (applied under another version; content not byte-identical)

Not recordable as equivalences (content differs), but the objects they create exist:

- `20260920190000` optimize_source_snapshot_and_import_lookup — 3/3 objects present
- `20260920201000` optimize_digest_alert_and_snapshot_queue_indexes — 3/3 objects present
- `20260920202000` optimize_signal_promotion_and_digest_candidate_scans — 2/2 objects present
- `20260920205000` optimize_gemini_embedding_queue_scan — 1/1 objects present
- `20260920210000` recover_orphaned_gemini_embedding_jobs — 1/1 objects present
- `20260920212000` harden_gemini_embedding_quota_and_concurrency — 2/2 objects present
- `20260920220000` add_zero_cost_rules_analysis_queue — 1/1 objects present
- `20260920223000` harden_zero_cost_enrichment — 2/2 objects present
- `20260920223500` refine_deadline_extraction — 1/1 objects present
- `20260920224500` repair_limited_rules_analysis — 1/1 objects present
- `20260922110000` jurisdiction_dimension_coverage — 4/4 objects present
- `20260923064000` reconcile_snapshot_depth_automatically — 2/2 objects present
- `20260924170000` structured_dimension_adjudication_engine_v2 — 6/6 objects present
- `20260925070000` fix_structured_adjudication_gate_insert — 1/1 objects present
- `20260925071000` fix_structured_adjudication_registered_source_url — 1/1 objects present
- `20260925072000` fix_structured_adjudication_tier_source_binding — 1/1 objects present
- `20260925130000` progressive_depth_cycle_v1 — 2/2 objects present
- `20260925180000` hv_promote_signals_title_gate_reconcile — 3/3 objects present

## DDL objects absent or only partly present in production

These are the migrations the gate is protecting against. Where application code on `main` references an object, that dependency is listed.

- `20260922233000` full_depth_dimension_state_matrix — 3/6 present — **used by** supabase/functions/full-depth-authority-capture (jurisdiction_data_depth_dimension_state)
- `20260922234500` full_depth_dimension_source_registry — 0/2 present
- `20260922240000` full_depth_structured_backing_models — 0/8 present — **used by** supabase/functions/full-depth-authority-capture (jurisdiction_regulatory_rules)
- `20260923001000` full_depth_dynamic_evaluator — 1/3 present
- `20260923030000` evidence_architecture_hardening_001 — 0/8 present
- `20260923033000` evidence_snapshot_gate_002 — 0/4 present
- `20260923034000` evidence_architecture_hardening_003 — 1/7 present
- `20260923040000` evidence_architecture_hardening_004 — 0/2 present
- `20260923041000` evidence_architecture_hardening_005 — 0/1 present
- `20260923042000` evidence_architecture_hardening_006 — 1/8 present
- `20260923043000` evidence_architecture_hardening_007 — 0/4 present
- `20260923120000` signal_engine_autonomy_foundations — 0/6 present — **used by** app/api/admin/intelligence-health/route.ts (autonomy_policies, signal_decision_events)
- `20260923130000` authoritative_full_depth_capture_queue — 2/5 present — **used by** supabase/functions/full-depth-authority-capture (jurisdiction_data_depth_capture_jobs)
- `20260923131000` authoritative_full_depth_evidence_store — 1/4 present — **used by** supabase/functions/full-depth-authority-capture (jurisdiction_data_depth_evidence)
- `20260923140000` signal_autonomy_columns_and_decision_log — 0/3 present — **used by** lib/signals/autonomyEvaluate.ts (signals.autonomy_level)
- `20260923160000` source_yield_metrics — 0/3 present — **used by** app/api/admin/intelligence-health/route.ts (source_yield_metrics)
- `20260924130000` backfill_291x32_matrix_state — 0/1 present
- `20261011152500` cannabis_export_workspace — 0/8 present — **used by** lib/intelligence/cannabisExportWorkspace.ts (Export OS; degrades to 503)

## Newer than the live ledger (certainly unapplied by ledger)

- `20260926032000` repair_fo_gl_regulatory_evidence_fk
- `20260926230000` expose_legacy_tier_fields_on_api_countries
- `20260929084500` expand_client_error_boundaries
- `20261011152500` cannabis_export_workspace

## Repository defect: versions shared by more than one file

`supabase migration` keys on the version, so a shared version is ambiguous and can cause one file to be skipped. Nine versions are affected: 20260923043000, 20260923060000, 20260923063000, 20260923064000, 20260923065000, 20260923070000, 20260924073000, 20260924150000, 20260925060000.

## Not verifiable from the ledger

76 remaining versions create no DDL objects (data enrichment/seed) so their effect cannot be checked by object existence; they need a content-level review or a decision to apply.
