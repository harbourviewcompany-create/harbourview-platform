# Production audit migration reconciliation — 2026-12-14
Canonical project: `zvxdgdkukjrrwamdpqrg`. Read-only live ledger snapshot:1,099 rows. Audit scope:129 unapplied repository versions. No production history was changed.
## Findings and control effect
22 alternate-version source matches are verified:8 byte-exact newline-joined statement MD5 matches and14 PostgreSQL18 lexical matches.22 mappings are added to the existing content-bound equivalence manifest. The22nd is a duplicate repository artifact:20260924130001 and20260924130500 share Git blob `67dbc24528c40f68f4793938cbc6c4258a61be4c` and live version20260924123109. The validator now permits multiple repository artifacts for one live execution only when their pinned Git blob and history-placeholder state match; differing content/state and duplicate repository versions remain rejected. Both artifacts are recognized without fabricating another execution.
The6 differing sources and101 unmatched sources are NOT baselined or marked applied. Their gates remain blocking.
## Comparison method
Raw comparison is MD5 of exact UTF-8 repository file against newline-joined ledger statements. Lexical comparison uses libpg-query PostgreSQL18 scanner, removes only comments/whitespace, preserves quoted string constants, and recursively scans dollar-quoted routine bodies. Keyword case normalization is permitted. No changed data literals are treated equivalent. Source identity does not establish that a later migration has not superseded the resulting live state.
## Per-version status
| Repository artifact | Live version | Status |
|---|---|---|
| 20260919190000_optimize_talent_candidate_rls_and_function_search_path.sql | 20260920023351 | byte-exact alternate |
| 20260920063000_add_missing_digest_foreign_key_indexes.sql | 20260920102919 | byte-exact alternate |
| 20260920064000_optimize_signals_search_and_reviewed_feed.sql | 20260920103012 | byte-exact alternate |
| 20260920065000_optimize_source_registry_and_entity_job_queues.sql | 20260920103108 | byte-exact alternate |
| 20260920190000_optimize_source_snapshot_and_import_lookup.sql | 20260920110321 | lexically equivalent alternate |
| 20260920193000_optimize_pipeline_pending_work_indexes.sql | 20260920111137 | lexically equivalent alternate |
| 20260920195000_optimize_source_failure_quarantine_lookup.sql | 20260920114307 | lexically equivalent alternate |
| 20260920200000_optimize_import_promotion_queue.sql | 20260920115632 | lexically equivalent alternate |
| 20260920201000_optimize_digest_alert_and_snapshot_queue_indexes.sql | 20260920121528 | lexically equivalent alternate |
| 20260920202000_optimize_signal_promotion_and_digest_candidate_scans.sql | 20260920125853 | lexically equivalent alternate |
| 20260920203000_optimize_dedup_pending_target_scan.sql | 20260920131840 | lexically equivalent alternate |
| 20260920204000_optimize_entity_label_lookup.sql | 20260920132048 | lexically equivalent alternate |
| 20260920205000_optimize_gemini_embedding_queue_scan.sql | 20260920133006 | lexically equivalent alternate |
| 20260920210000_recover_orphaned_gemini_embedding_jobs.sql | 20260920140938 | lexically equivalent alternate |
| 20260920212000_harden_gemini_embedding_quota_and_concurrency.sql | 20260920142018 | DIFFERENT source — forward reconciliation required |
| 20260920213000_fix_pipeline_alert_false_positives.sql | 20260920155245 | lexically equivalent alternate |
| 20260920214000_exclude_reviewed_reference_rows_from_classification_alert.sql | 20260920155419 | lexically equivalent alternate |
| 20260920220000_add_zero_cost_rules_analysis_queue.sql | 20260920165305 | DIFFERENT source — forward reconciliation required |
| 20260920223000_harden_zero_cost_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260920223500_refine_deadline_extraction.sql |  | PENDING — rehearse dependencies and data effects |
| 20260920224000_clean_deadline_rule_metadata.sql |  | PENDING — rehearse dependencies and data effects |
| 20260920224500_repair_limited_rules_analysis.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922104500_primary_us_jurisdiction_depth_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922104700_primary_vanuatu_nauru_sources.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922104900_primary_wyoming_wisconsin_greenland_sources.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922105500_verified_pathway_calendar_layer.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922110000_jurisdiction_dimension_coverage.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922112000_depth_primary_reconciliation_fo_gl_territories.sql | 20260922110533 | DIFFERENT source — forward reconciliation required |
| 20260922113000_jurisdiction_depth_integrity_view.sql | 20260922110659 | byte-exact alternate |
| 20260922120000_primary_tv_va_source_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922120500_reconcile_tv_va_depth_integrity.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922121000_primary_ca_ke_regulatory_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922121500_reconcile_ca_ke_depth_coverage.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922122000_reconcile_va_source_registry_coverage.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922122500_add_va_blocked_evidence_task.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922123500_record_kp_primary_source_block.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922124000_primary_cg_law30_2025_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922164500_primary_netherlands_closed_chain_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922165000_primary_netherlands_format_rules.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922190000_primary_gt_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922190500_primary_gy_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922191500_primary_ki_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922192000_primary_gh_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922220000_primary_us_va_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922230000_full_depth_intelligence_contract.sql | 20260924112808 | byte-exact alternate |
| 20260922233000_full_depth_dimension_state_matrix.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922234500_full_depth_dimension_source_registry.sql |  | PENDING — rehearse dependencies and data effects |
| 20260922240000_full_depth_structured_backing_models.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923001000_full_depth_dynamic_evaluator.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923003000_authority_evidence_tranche_001.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923010000_authority_evidence_tranche_002.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923013000_authority_evidence_tranche_003.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923020000_authority_evidence_tranche_004.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923023000_authority_evidence_tranche_005.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923030000_evidence_architecture_hardening_001.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923033000_evidence_snapshot_gate_002.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923034000_evidence_architecture_hardening_003.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923040000_evidence_architecture_hardening_004.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923040500_primary_kz_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923041000_evidence_architecture_hardening_005.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923042000_evidence_architecture_hardening_006.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923043000_evidence_architecture_hardening_007.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923043001_kz_pathway_calendar_format_depth.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923044500_lt_primary_regulatory_depth.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923051000_mu_primary_medicinal_cannabis_depth.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923052500_md_primary_hemp_depth.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923060000_primary_om_law67_2026_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923060001_primary_om_law67_2026_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923061000_primary_lv_law_2026_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923062000_primary_qa_law9_1987_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923063000_optimize_source_snapshot_capture_v2.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923063001_primary_me_drug_control_2026.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923063500_primary_qa_calendar_effective_date.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923064000_full_depth_ne_pw_sb_st.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923064500_kp_source_registry_discovery.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923065000_full_depth_tn_to.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923070000_primary_kw_ly_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923070001_primary_kw_ly_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923072000_primary_mc_cannabis_control_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923073000_authoritative_market_access_adjudication_tranche_20260923.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923074500_authoritative_market_access_adjudication_tranche_2_20260923.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923080000_authoritative_market_access_adjudication_tranche_3_20260923.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923081500_reconcile_adjudicated_evidence_into_291x32_matrix.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923083000_primary_om_law67_2026_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923100000_primary_evidence_batch_ph_ps_py_qa_rw_sa_sc.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923101500_primary_evidence_batch_sg_za.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923103000_primary_evidence_batch_sg_za_citations.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923110000_primary_evidence_batch_th_jp_nz.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923113000_primary_evidence_batch_au_ma_ls.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923120000_signal_engine_autonomy_foundations.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923124500_primary_evidence_batch_br_co.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923130000_authoritative_full_depth_capture_queue.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923131000_authoritative_full_depth_evidence_store.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923131500_primary_pathway_depth_br_co.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923134500_primary_pathway_depth_ar_jm.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923140000_signal_autonomy_columns_and_decision_log.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923143000_harden_primary_evidence_br_co_ar_jm.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923150000_primary_evidence_batch_pe_uy.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923153000_primary_evidence_batch_cl_ec.sql |  | PENDING — rehearse dependencies and data effects |
| 20260923160000_source_yield_metrics.sql |  | PENDING — rehearse dependencies and data effects |
| 20260924073000_depth_evidence_integrity_layer.sql |  | PENDING — rehearse dependencies and data effects |
| 20260924073001_primary_sn_drug_code_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260924083000_primary_sg_mda_2026_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260924130000_backfill_291x32_matrix_state.sql | 20260924113211 | DIFFERENT source — forward reconciliation required |
| 20260924130001_full_depth_v2_capture_control_plane.sql | 20260924123109 | byte-exact alternate |
| 20260924133000_reconcile_291x32_coverage_states.sql | 20260924113301 | byte-exact alternate |
| 20260924140000_safe_291x32_contract_reconciliation.sql | 20260924122558 | DIFFERENT source — forward reconciliation required |
| 20260924152000_regulatory_tier_evidence_reconciliation.sql |  | PENDING — rehearse dependencies and data effects |
| 20260924162000_regulator_evidence_depth_backfill.sql |  | PENDING — rehearse dependencies and data effects |
| 20260924170000_structured_dimension_adjudication_engine_v2.sql |  | PENDING — rehearse dependencies and data effects |
| 20260924170100_structured_adjudication_engine_rls.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925060000_harden_full_depth_dimension_contract_rls.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925070000_fix_structured_adjudication_gate_insert.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925071000_fix_structured_adjudication_registered_source_url.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925072000_fix_structured_adjudication_tier_source_binding.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925081500_primary_vu_hemp_medical_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925090000_primary_ml_law83_14_enrichment.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925115700_structured_adjudication_pipeline_table_rls.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925120500_bind_angola_primary_legal_source.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925130000_progressive_depth_cycle_v1.sql | 20260925170555 | DIFFERENT source — forward reconciliation required |
| 20260925180000_hv_promote_signals_title_gate_reconcile.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925190000_progressive_depth_cycle_batch_tuning.sql | 20260925183217 | lexically equivalent alternate |
| 20260925200000_publish_heatmap_au_de_subnational.sql | 20260925145633 | lexically equivalent alternate |
| 20260925210000_publish_heatmap_national_tranche2.sql |  | PENDING — rehearse dependencies and data effects |
| 20260925220000_rehydrate_heatmap_us_ca_au_de.sql |  | PENDING — rehearse dependencies and data effects |
| 20260926032000_repair_fo_gl_regulatory_evidence_fk.sql |  | PENDING — rehearse dependencies and data effects |
| 20260926230000_expose_legacy_tier_fields_on_api_countries.sql |  | PENDING — rehearse dependencies and data effects |
| 20260929084500_expand_client_error_boundaries.sql |  | PENDING — rehearse dependencies and data effects |
| 20261011152500_cannabis_export_workspace.sql |  | PENDING — rehearse dependencies and data effects |

## Differing sources: compatible forward-repair requirements
- `20260920212000`: Source largely formatting but JSON header literal formatting differs. Compare jsonb semantics; DO NOT call byte-exact. Both contain advisory lock and quota controls.
- `20260920220000`: Material difference: live hv_rules_analysis default500 vs repository50, max1000 vs50, different cleaning and summary logic. Repository replay would downgrade live throughput/behavior; later harden_zero_cost_enrichment also supersedes.
- `20260922112000`: Primary FO/GL evidence changes largely formatting; later coverage update and dependent view must be compared before claiming equivalence. Refreshes verified_at/expires_at when replayed.
- `20260924130000`: Material difference: repo helper disables RLS and inserts matrix; live relabels contract versions then updates states. Both superseded by later safe reconciliation. Must not replay old source as ledger repair.
- `20260924140000`: Mostly formatting/comments but full PLpgSQL assertion token comparison remains nonexact; source reference has data deletes for obsolete dimension and dedup matrix insertion. Verify row counts and exact32-dimension291-jurisdiction invariant.
- `20260925130000`: Inspect live progressive cycle vs repository before activation; this changes scheduler/control behavior and may be superseded by batch tuning.

For20260920212000 compare JSONB literal semantics and current quota functions; preserve current advisory lock/quota controls in a forward repair, not raw replay. For20260922112000 preserve FO/GL existing evidence and verify final coverage state without refreshing verification timestamps merely for parity. For20260924140000 preserve the exact32-dimension invariant and existing v2 rows; rehearse obsolete-dimension removal and snapshot rollback. For20260925130000 live source omits the repository refresh_depth_freshness_v2 definition; validate/add that definition only after evidence-store dependencies exist, and preserve later batch tuning rather than replacing the running cycle wholesale.
## Live schema coverage
Catalog-only inspection of146 referenced names confirms all10 cannabis export tables, autonomy_policies, signal_decision_events, source_yield_metrics and substantial jurisdiction evidence architecture are absent. A few regex references are SQL aliases and are not reported as missing schema defects. Schema absence is real; reconciling aliases alone cannot establish production readiness.
## Isolated verification
All129 files parse with PostgreSQL18 libpg-query. This is syntax validation, not runtime/dependency proof.
Canonical20261011152500 cannabis-export workspace applied twice successfully to local PostgreSQL17 in an empty database using existing synthetic Supabase roles:10tables RLS enabled,0browser-role table grants,10service-role CRUD grants. A synthetic service-role insert/select succeeded then rolled back. No production data copied. This independently rehearsed schema-only migration can be reviewed for activation after merge.
Other107 historical migrations have not passed a schema-equivalent full Supabase rehearsal. Existing local database contains only synthetic billing/profile fixtures; it lacks production vector/pg_net/pg_cron/schema dependencies. Supabase branching returned PaymentRequired and no paid infrastructure was created.
## Required next evidence
Rehearse outstanding migrations against a sanctioned schema-equivalent isolated database with network jobs inert; inspect affected-row counts, preserve current verified-source decisions, validate rollback, then apply only reviewed merged artifacts in dependency order. Never rewrite ledger rows to fabricate execution. Refresh live manifest/advisors and role authorization tests after actual activation.
