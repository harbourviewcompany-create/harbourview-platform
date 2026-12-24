import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import test from 'node:test'
import {
  runReplayPreparation,
  planReplayContentPatches,
  planReplayExclusions,
  planReplayLiveVersionShadows,
  planReplayRelocations,
  planReplaySyntheticFoundations,
  planReplayVersionCollisionRenames,
  planReplayZeroStateSkips,
} from '../../scripts/prepare-production-faithful-migration-replay.mjs'

const root = process.cwd()
const decisions = JSON.parse(
  fs.readFileSync(path.join(root, 'supabase/release-controls/pending-production-migration-decisions.json'), 'utf8'),
)
const migrationFiles = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((file) => file.endsWith('.sql'))

const exclusions = planReplayExclusions({ decisions, migrationFiles })
const excludedVersions = new Set(exclusions.map((item) => item.version))
const zeroStateSkips = planReplayZeroStateSkips({ migrationFiles })
const relocations = planReplayRelocations({ migrationFiles })
const syntheticFoundations = planReplaySyntheticFoundations({ migrationFiles })
const contentPatches = planReplayContentPatches({ migrationFiles })

test('replay handles duplicate aliases only while their repository files still exist', () => {
  for (const [aliasVersion, canonicalVersion] of [
    ['20260728000000', '20260728191340'],
    ['20260728010000', '20260728192052'],
    ['20260728020000', '20260729021820'],
  ]) {
    const aliasPresent = migrationFiles.some((file) => file.startsWith(`${aliasVersion}_`))
    const canonicalPresent = migrationFiles.some((file) => file.startsWith(`${canonicalVersion}_`))
    assert.equal(canonicalPresent, true)
    if (aliasPresent) {
      assert.equal(excludedVersions.has(aliasVersion), true)
      const exclusion = exclusions.find((item) => item.version === aliasVersion)
      assert.ok(exclusion.repository_equivalent_versions.includes(canonicalVersion))
    } else {
      assert.equal(excludedVersions.has(aliasVersion), false)
    }
  }
})

test('planner does not exclude an alias when its canonical live-version file is absent', () => {
  const synthetic = {
    repository_only_decisions: [
      {
        version: '20990101000000',
        file: '20990101000000_stand_in.sql',
        reason_code: 'exact_live_name_different_version',
        live_equivalent_versions: ['20990101000001'],
      },
    ],
  }

  assert.deepEqual(
    planReplayExclusions({ decisions: synthetic, migrationFiles: ['20990101000000_stand_in.sql'] }),
    [],
  )
})

test('every exclusion is backed by exact-live-name-different-version control evidence', () => {
  const decisionsByVersion = new Map(
    (decisions.repository_only_decisions ?? []).map((decision) => [decision.version, decision]),
  )

  for (const exclusion of exclusions) {
    const decision = decisionsByVersion.get(exclusion.version)
    assert.equal(decision.reason_code, 'exact_live_name_different_version')
    assert.ok(exclusion.repository_equivalent_versions.length > 0)
    for (const equivalentVersion of exclusion.repository_equivalent_versions) {
      assert.ok(migrationFiles.some((file) => file.startsWith(`${equivalentVersion}_`)))
    }
  }
})

test('zero-state replay skips only evidenced production-only, duplicate, and local-ID files', () => {
  assert.deepEqual(zeroStateSkips, [
    '20260714095121_revert_regulatory_signals_orphaned_constraint_drift.sql',
    '20260714224152_create_intel_eval_set_stage0.sql',
    '20260714225601_expose_intel_eval_set_via_api_schema.sql',
    '20260715085610_fix_stale_api_signals_view_missing_reviewer_columns.sql',
    '20260722182917_enable_hv_quality_pipeline_and_promote_crons.sql',
    '20260923043000_kz_pathway_calendar_format_depth.sql',
    '20260923060000_primary_om_law67_2026_enrichment.sql',
    '20260923063000_primary_me_drug_control_2026.sql',
    '20260923070000_primary_kw_ly_enrichment.sql',
    '20260924073000_primary_sn_drug_code_enrichment.sql',
  ])

  const originalRegulatory = fs.readFileSync(path.join(root, 'supabase/migrations/20260312000000_regulatory_signals_v1.sql'), 'utf8')
  const noOpTwin = fs.readFileSync(path.join(root, 'supabase/migrations/20260714094735_revert_regulatory_signals_orphaned_constraint_drift.sql'), 'utf8')
  const reconstructedRepair = fs.readFileSync(path.join(root, 'supabase/migrations/20260714095121_revert_regulatory_signals_orphaned_constraint_drift.sql'), 'utf8')
  const canonicalEval = fs.readFileSync(path.join(root, 'supabase/migrations/20260714120000_create_intel_eval_set_stage0.sql'), 'utf8')
  const duplicateEval = fs.readFileSync(path.join(root, 'supabase/migrations/20260714224152_create_intel_eval_set_stage0.sql'), 'utf8')
  const canonicalApi = fs.readFileSync(path.join(root, 'supabase/migrations/20260714120100_expose_intel_eval_set_via_api_schema.sql'), 'utf8')
  const widenedApi = fs.readFileSync(path.join(root, 'supabase/migrations/20260714120300_expose_needs_human_in_eval_view.sql'), 'utf8')
  const duplicateApi = fs.readFileSync(path.join(root, 'supabase/migrations/20260714225601_expose_intel_eval_set_via_api_schema.sql'), 'utf8')
  const canonicalSignalsView = fs.readFileSync(path.join(root, 'supabase/migrations/20260715085540_fix_stale_api_signals_view_missing_reviewer_columns.sql'), 'utf8')
  const reconstructedSignalsView = fs.readFileSync(path.join(root, 'supabase/migrations/20260715085610_fix_stale_api_signals_view_missing_reviewer_columns.sql'), 'utf8')

  assert.match(originalRegulatory, /constraint regulatory_signals_slug_not_empty/i)
  assert.match(originalRegulatory, /constraint regulatory_signals_private_summary_not_empty/i)
  assert.match(originalRegulatory, /constraint regulatory_signals_source_url_not_empty/i)
  assert.match(originalRegulatory, /constraint regulatory_signals_publication_gate/i)
  assert.match(noOpTwin, /exact restoration was already applied to production under the\s*-- neighboring version 20260714095121/i)
  assert.match(reconstructedRepair, /Reconstructed from production/i)
  assert.match(reconstructedRepair, /repository-only repair of replay fidelity/i)

  assert.match(canonicalEval, /production-recorded statement for version\s*-- 20260714224152, the duplicate registration of this same migration/i)
  assert.match(canonicalEval, /20260714224152 stays a no-op: by the time replay\s*-- reaches it the table exists/i)
  assert.match(duplicateEval, /Reconstructed from production/i)
  // The DDL must still be present -- this file must never regress to a SELECT 1
  // stub. It is written `if not exists` on purpose: 20260714224152 is the
  // duplicate registration of 20260714120000, and the canonical file states the
  // intent plainly ("20260714224152 stays a no-op: by the time replay reaches it
  // the table exists"). The CI replay realises that by skipping the file, but
  // Supabase Preview does not run the prep script, so the file itself has to be
  // safe to re-execute. Assert the DDL, not the non-idempotent spelling of it.
  assert.match(duplicateEval, /create table (if not exists )?public\.intel_eval_set/i)

  assert.match(canonicalApi, /real work was already applied to production under\s*-- the neighboring version 20260714225601/i)
  assert.match(widenedApi, /drop view if exists api\.intel_eval_labeling/i)
  assert.match(widenedApi, /create view api\.intel_eval_labeling/i)
  assert.match(duplicateApi, /Reconstructed from production/i)
  // `or replace` for the same reason as intel_eval_set above: Supabase Preview
  // executes the REPLAY_ZERO_STATE_SKIPS files that the CI replay skips, against
  // a branch database that already holds the object. Assert the DDL is present,
  // not that it is spelled non-idempotently. Note the assertion on `widenedApi`
  // just above deliberately still pins the bare `create view` -- that is a
  // different, non-skipped file (20260714120300) and is not re-executed.
  assert.match(duplicateApi, /create (or replace )?view api\.intel_eval_labeling/i)

  assert.match(canonicalSignalsView, /real work was already applied to production under the neighboring\s*-- version 20260715085610/i)
  assert.match(canonicalSignalsView, /cannot drop columns from view/i)
  assert.match(reconstructedSignalsView, /Reconstructed from production/i)
  assert.match(reconstructedSignalsView, /create or replace view api\.signals/i)
})

test('zero-state replay skips the redundant Kazakhstan 43000 copy only because 43001 is byte-equivalent', () => {
  const duplicate = '20260923043000_kz_pathway_calendar_format_depth.sql'
  const canonical = '20260923043001_kz_pathway_calendar_format_depth.sql'
  const duplicateSql = fs.readFileSync(path.join(root, 'supabase/migrations', duplicate), 'utf8')
  const canonicalSql = fs.readFileSync(path.join(root, 'supabase/migrations', canonical), 'utf8')

  assert.equal(duplicateSql, canonicalSql)
  assert.ok(planReplayZeroStateSkips({ migrationFiles }).includes(duplicate))
})

test('zero-state replay skips later-timestamp twins only when the retained successor is byte-equivalent', () => {
  for (const [duplicate, canonical] of [
    ['20260923043000_kz_pathway_calendar_format_depth.sql', '20260923043001_kz_pathway_calendar_format_depth.sql'],
    ['20260923060000_primary_om_law67_2026_enrichment.sql', '20260923060001_primary_om_law67_2026_enrichment.sql'],
    ['20260923063000_primary_me_drug_control_2026.sql', '20260923063001_primary_me_drug_control_2026.sql'],
    ['20260923070000_primary_kw_ly_enrichment.sql', '20260923070001_primary_kw_ly_enrichment.sql'],
    ['20260924073000_primary_sn_drug_code_enrichment.sql', '20260924073001_primary_sn_drug_code_enrichment.sql'],
  ]) {
    const duplicateSql = fs.readFileSync(path.join(root, 'supabase/migrations', duplicate), 'utf8')
    const canonicalSql = fs.readFileSync(path.join(root, 'supabase/migrations', canonical), 'utf8')
    assert.equal(duplicateSql, canonicalSql, `${duplicate} must remain byte-equivalent to ${canonical}`)
    assert.ok(zeroStateSkips.includes(duplicate))
  }
})

test('zero-state skips are suppressed when their exact historical files are absent', () => {
  assert.deepEqual(planReplayZeroStateSkips({ migrationFiles: [] }), [])
  assert.deepEqual(
    planReplayZeroStateSkips({ migrationFiles: ['20260715085610_fix_stale_api_signals_view_missing_reviewer_columns.sql'] }),
    ['20260715085610_fix_stale_api_signals_view_missing_reviewer_columns.sql'],
  )
})

test('zero-state skips the production-local cron IDs only when the by-name successor remains', () => {
  const hardcoded = '20260722182917_enable_hv_quality_pipeline_and_promote_crons.sql'
  const byName = '20260722185015_resolve_quality_crons_by_name.sql'
  const planned = planReplayZeroStateSkips({ migrationFiles })

  assert.ok(planned.includes(hardcoded))

  const hardcodedSql = fs.readFileSync(path.join(root, 'supabase/migrations', hardcoded), 'utf8')
  const byNameSql = fs.readFileSync(path.join(root, 'supabase/migrations', byName), 'utf8')
  assert.match(hardcodedSql, /cron\.alter_job\(47, active => true\)/i)
  assert.match(hardcodedSql, /cron\.alter_job\(48, active => true\)/i)
  assert.match(byNameSql, /where jobname = 'hv-quality-pipeline'/i)
  assert.match(byNameSql, /where jobname = 'hv-quality-promote'/i)
  assert.match(byNameSql, /cron\.alter_job\(v_pipeline_id, active => true\)/i)
  assert.match(byNameSql, /cron\.alter_job\(v_promote_id, active => true\)/i)
})

test('replay relocates only evidenced reconstruction files before their first dependencies', () => {
  assert.deepEqual(relocations, [
    {
      source: '20260701230000_corridor_intelligence_tables_stub.sql',
      destination: '20260701180750_replay_corridor_intelligence_tables_stub.sql',
      before: '20260701180751_remote_applied_repair.sql',
    },
    {
      source: '20260730220050_reconcile_listings_production_columns.sql',
      destination: '20260730211140_replay_reconcile_listings_production_columns.sql',
      before: '20260730211147_create_supply_catalog_public_view.sql',
    },
    {
      source: '20260819100621_clinical_evidence_spine_reconcile.sql',
      destination: '20260818212759_replay_clinical_evidence_spine_reconcile.sql',
      before: '20260818212800_clinical_prescriber_governance_preflight.sql',
    },
    {
      source: '20260821120000_talent_job_board.sql',
      destination: '20260820235959_replay_talent_job_board.sql',
      before: '20260821000000_performance_advisor_fixes.sql',
    },
  ])

  // 20260821000000 ALTERs four talent_* policies; every talent table and policy
  // it names is created by 20260821120000, which sorts later. The relocated file
  // depends on nothing but auth.users and its own tables, so moving it is safe.
  const talentSource = fs.readFileSync(path.join(root, 'supabase/migrations/20260821120000_talent_job_board.sql'), 'utf8')
  assert.match(talentSource, /create table if not exists public\.talent_alerts/i)
  assert.match(talentSource, /create table if not exists public\.talent_opportunities/i)
  const advisorSource = fs.readFileSync(path.join(root, 'supabase/migrations/20260821000000_performance_advisor_fixes.sql'), 'utf8')
  assert.match(advisorSource, /ALTER POLICY talent_alerts_own ON public\.talent_alerts/i)

  const corridorSource = fs.readFileSync(path.join(root, 'supabase/migrations/20260701230000_corridor_intelligence_tables_stub.sql'), 'utf8')
  assert.match(corridorSource, /reconstructed from the live production catalog for zero-state migration replay/i)
  assert.match(corridorSource, /repository-only replay-fidelity repair and is not a production migration/i)

  const listingsSource = fs.readFileSync(path.join(root, 'supabase/migrations/20260730220050_reconcile_listings_production_columns.sql'), 'utf8')
  assert.match(listingsSource, /shape was established entirely outside recorded history/i)
  assert.match(listingsSource, /below is taken from the live catalog \(pg_attribute \/ pg_get_expr\), not\s*-- inferred/i)

  const clinicalSource = fs.readFileSync(
    path.join(root, 'supabase/migrations/20260819100621_clinical_evidence_spine_reconcile.sql'),
    'utf8',
  )
  const clinicalPreflight = fs.readFileSync(
    path.join(root, 'supabase/migrations/20260818212800_clinical_prescriber_governance_preflight.sql'),
    'utf8',
  )
  assert.match(clinicalSource, /production-shape reconciliation/i)
  assert.match(clinicalSource, /create table if not exists public\.clinical_evidence_snapshots/i)
  assert.match(clinicalSource, /create table if not exists public\.clinical_grade_assessments/i)
  assert.match(clinicalPreflight, /represented by 20260819100621_clinical_evidence_spine_reconcile\.sql/i)
  assert.match(clinicalPreflight, /clinical prescriber os governance preflight failed/i)
})

test('replay excludes local files that shadow a production live-version equivalence', () => {
  const live = '20260807181844'
  const canonical = '20260807000900_revoke_data_api_execute_on_secret_accessors.sql'
  const shadow = '20260807181844_revoke_data_api_execute_on_secret_accessors.sql'
  assert.deepEqual(
    planReplayLiveVersionShadows({
      decisions: {
        equivalences: [
          {
            live_version: live,
            repository_version: '20260807000900',
            file: canonical,
          },
        ],
      },
      migrationFiles: [canonical, shadow],
    }),
    [
      {
        version: live,
        file: shadow,
        canonical_file: canonical,
        canonical_version: '20260807000900',
        reason_code: 'live_version_shadow_of_canonical_equivalence',
      },
    ],
  )
})

test('replay live-version shadow detection fails closed when the canonical file or exact shadow is absent', () => {
  const decisions = {
    equivalences: [
      {
        live_version: '20260807181844',
        repository_version: '20260807000900',
        file: '20260807000900_revoke_data_api_execute_on_secret_accessors.sql',
      },
    ],
  }
  assert.deepEqual(
    planReplayLiveVersionShadows({
      decisions,
      migrationFiles: ['20260807000900_revoke_data_api_execute_on_secret_accessors.sql'],
    }),
    [],
  )
  assert.deepEqual(
    planReplayLiveVersionShadows({
      decisions,
      migrationFiles: ['20260807181844_revoke_data_api_execute_on_secret_accessors.sql'],
    }),
    [],
  )
})

test('replay relocation is suppressed unless source, destination boundary and ordering evidence are all present', () => {
  assert.deepEqual(
    planReplayRelocations({
      migrationFiles: [
        '20260730220050_reconcile_listings_production_columns.sql',
        '20260730211140_replay_reconcile_listings_production_columns.sql',
        '20260730211147_create_supply_catalog_public_view.sql',
      ],
    }),
    [],
  )
  assert.deepEqual(planReplayRelocations({ migrationFiles: ['20260730220050_reconcile_listings_production_columns.sql'] }), [])
  assert.deepEqual(
    planReplayRelocations({
      migrationFiles: [
        '20260701230000_corridor_intelligence_tables_stub.sql',
        '20260701180750_replay_corridor_intelligence_tables_stub.sql',
        '20260701180751_remote_applied_repair.sql',
      ],
    }),
    [],
  )
})

test('duplicate-version replay rename fails closed unless the exact two-file collision and boundary remain', () => {
  const source = '20260813010000_extend_supply_catalog_equipment_to_australia.sql'
  const sibling = '20260813010000_baseline_capture_pipeline_task_queue.sql'
  const boundary = '20260813020000_baseline_capture_reporting_and_triggers.sql'

  assert.deepEqual(planReplayVersionCollisionRenames({ migrationFiles: [] }), [])
  assert.deepEqual(planReplayVersionCollisionRenames({ migrationFiles: [source, sibling] }), [])
  assert.equal(
    planReplayVersionCollisionRenames({ migrationFiles: [source, sibling, boundary] }).length,
    1,
  )
  assert.deepEqual(
    planReplayVersionCollisionRenames({
      migrationFiles: [
        source,
        sibling,
        boundary,
        '20260813010000_unexpected_third_collision.sql',
      ],
    }),
    [],
  )
})

test('replay resolves every remaining distinct duplicate-version group in timestamp order', () => {
  const planned = planReplayVersionCollisionRenames({ migrationFiles })

  for (const expected of [
    ['20260923064000_reconcile_snapshot_depth_automatically.sql', '20260923064001_replay_reconcile_snapshot_depth_automatically.sql'],
    ['20260923065000_full_depth_tn_to.sql', '20260923065001_replay_full_depth_tn_to.sql'],
    ['20260924150000_publish_heatmap_us_states_and_priority_nationals.sql', '20260924150001_replay_publish_heatmap_us_states_and_priority_nationals.sql'],
    ['20260925060000_harden_full_depth_dimension_contract_rls.sql', '20260925060001_replay_harden_full_depth_dimension_contract_rls.sql'],
    ['20260925060000_primary_kg_law69_2024_enrichment.sql', '20260925060002_replay_primary_kg_law69_2024_enrichment.sql'],
  ]) {
    const [source, destination] = expected
    const rename = planned.find((item) => item.source === source)
    assert.ok(rename, `missing replay rename for ${source}`)
    assert.equal(rename.destination, destination)
    assert.equal(migrationFiles.includes(destination), false)
  }

  const triple = planned.filter((item) => item.source.startsWith('20260925060000_'))
  assert.equal(triple.length, 2)
  for (const item of triple) {
    assert.deepEqual(item.collisionGroup, [
      '20260925060000_dimension_specific_adjudication_engine.sql',
      '20260925060000_harden_full_depth_dimension_contract_rls.sql',
      '20260925060000_primary_kg_law69_2024_enrichment.sql',
    ])
  }
})

test('replay materializes the missing education policy identities immediately before the recorded ALTER POLICY migration', () => {
  assert.equal(syntheticFoundations.length, 12)
  const foundation = syntheticFoundations.find(
    (item) => item.destination === '20260719083305_replay_education_policy_identities.sql',
  )
  assert.ok(foundation)
  assert.equal(foundation.destination, '20260719083305_replay_education_policy_identities.sql')
  assert.equal(foundation.before, '20260719083306_enforce_clinical_signoff_gate_in_rls.sql')
  assert.match(foundation.content, /policyname = 'education_modules_public_select'/i)
  assert.match(foundation.content, /create policy "education_modules_public_select"/i)
  assert.match(foundation.content, /policyname = 'public read sections of published modules'/i)

  const gemini = syntheticFoundations.find(
    (item) => item.destination === '20260920133005_replay_gemini_embedding_column.sql',
  )
  assert.ok(gemini)
  assert.equal(gemini.before, '20260920133006_create_index_if_not_exists_idx_signals_pending_g.sql')
  assert.match(gemini.content, /embedding_gemini_1024 vector\(1024\)/)

  const claudeStaging = syntheticFoundations.find(
    (item) => item.destination === '20260921004055_replay_claude_push_staging.sql',
  )
  assert.ok(claudeStaging)
  assert.equal(claudeStaging.before, '20260921004056_harden_internal_tables_and_rules_repair_rpc.sql')
  assert.match(claudeStaging.content, /create table if not exists public\._claude_push_staging/i)

  const recoveredSubnationalAlignment = syntheticFoundations.find(
    (item) =>
      item.destination ===
      '20260922101715_replay_jurisdiction_data_depth_subnational_source_alignment_v2.sql',
  )
  assert.ok(recoveredSubnationalAlignment)
  assert.equal(
    recoveredSubnationalAlignment.before,
    '20260922110000_jurisdiction_dimension_coverage.sql',
  )
  assert.equal(
    recoveredSubnationalAlignment.sourceArtifact,
    'supabase/release-controls/recovered-migration-sources/20260922101715_jurisdiction_data_depth_subnational_source_alignment_v2.sql',
  )
  const recoveredSubnationalSql = fs.readFileSync(
    path.join(root, recoveredSubnationalAlignment.sourceArtifact),
    'utf8',
  )
  assert.match(recoveredSubnationalSql, /Production migration version: 20260922101715/i)
  assert.match(recoveredSubnationalSql, /as jurisdiction_level/i)
  assert.match(recoveredSubnationalSql, /create view public\.v_jurisdiction_data_depth/i)

  const depthTasks = syntheticFoundations.find(
    (item) => item.destination === '20260922104459_replay_jurisdiction_data_depth_tasks.sql',
  )
  assert.ok(depthTasks)
  assert.equal(depthTasks.before, '20260922104500_primary_us_jurisdiction_depth_enrichment.sql')
  assert.match(depthTasks.content, /create table if not exists public\.jurisdiction_data_depth_tasks/i)

  const depthEvidence = syntheticFoundations.find(
    (item) => item.destination === '20260923000959_replay_jurisdiction_data_depth_evidence.sql',
  )
  assert.ok(depthEvidence)
  assert.equal(depthEvidence.before, '20260923001000_full_depth_dynamic_evaluator.sql')
  assert.match(depthEvidence.content, /create table if not exists public\.jurisdiction_data_depth_evidence/i)
  assert.match(depthEvidence.content, /references public\.source_snapshots\(id\)/i)
  assert.match(depthEvidence.content, /create or replace view public\.v_jurisdiction_verified_snapshot_gate/i)
  assert.match(depthEvidence.content, /ss\.captured_url/i)
  assert.match(depthEvidence.content, /qualifying_snapshot/i)

  const foGlEvidence = syntheticFoundations.find(
    (item) => item.destination === '20260922111959_replay_fo_gl_market_access_evidence.sql',
  )
  assert.ok(foGlEvidence)
  assert.equal(foGlEvidence.before, '20260922112000_depth_primary_reconciliation_fo_gl_territories.sql')
  assert.match(foGlEvidence.content, /hv-mkt-complete-fo-20260913/)
  assert.match(foGlEvidence.content, /hv-mkt-complete-gl-20260913/)
  assert.match(foGlEvidence.content, /on conflict \(evidence_key\) do nothing/i)

  const gtEvidence = syntheticFoundations.find(
    (item) => item.destination === '20260922189959_replay_gt_market_access_evidence.sql',
  )
  assert.ok(gtEvidence)
  assert.equal(gtEvidence.before, '20260922190000_primary_gt_enrichment.sql')
  assert.match(gtEvidence.content, /hv-mkt-complete-gt-20260913/)
  assert.match(gtEvidence.content, /on conflict \(evidence_key\) do nothing/i)


  const regulatorConflictKey = syntheticFoundations.find(
    (item) => item.destination === '20260923002959_replay_jurisdiction_regulators_conflict_key.sql',
  )
  assert.ok(regulatorConflictKey)
  assert.equal(regulatorConflictKey.before, '20260923003000_authority_evidence_tranche_001.sql')
  assert.match(regulatorConflictKey.content, /create unique index if not exists jurisdiction_regulators_jurisdiction_name_uq/i)
  assert.match(regulatorConflictKey.content, /jurisdiction_key, regulator_name/i)


  const regulatorRuleDimension = syntheticFoundations.find(
    (item) => item.destination === '20260923002958_replay_regulatory_rule_dimensions.sql',
  )
  assert.ok(regulatorRuleDimension)
  assert.equal(regulatorRuleDimension.before, '20260923003000_authority_evidence_tranche_001.sql')
  assert.match(regulatorRuleDimension.content, /drop constraint if exists jurisdiction_regulatory_rules_rule_dimension_check/i)
  assert.match(regulatorRuleDimension.content, /'regulator'/i)
  assert.match(regulatorRuleDimension.content, /'calendar'/i)
  assert.match(foundation.content, /create policy "public read sections of published modules"/i)
  assert.equal((foundation.content.match(/using \(false\)/gi) ?? []).length, 2)

  const productionAlter = fs.readFileSync(
    path.join(root, 'supabase/migrations/20260719083306_enforce_clinical_signoff_gate_in_rls.sql'),
    'utf8',
  )
  assert.match(productionAlter, /Reconstructed from production/i)
  assert.match(productionAlter, /alter policy "education_modules_public_select" on public\.education_modules/i)
  assert.match(productionAlter, /alter policy "public read sections of published modules" on public\.education_module_sections/i)
  assert.match(productionAlter, /requires_clinical_signoff = false or reviewed_by is not null/i)
})

test('replay restores pg_trgm only in the temporary workspace before similarity() is called', () => {
  const foundation = syntheticFoundations.find(
    (item) => item.destination === '20260719140825_replay_pg_trgm_extension.sql',
  )
  assert.ok(foundation)
  assert.equal(
    foundation.before,
    '20260719140826_stage4_dedup_near_duplicate_signals.sql',
  )
  assert.deepEqual(foundation.required, [
    '20260719140826_stage4_dedup_near_duplicate_signals.sql',
  ])
  assert.match(foundation.content, /temporary production-faithful replay workspace/i)
  assert.match(foundation.content, /create extension if not exists pg_trgm with schema extensions/i)

  const dedup = fs.readFileSync(
    path.join(root, 'supabase/migrations/20260719140826_stage4_dedup_near_duplicate_signals.sql'),
    'utf8',
  )
  assert.match(dedup, /similarity\(left\(a\.headline,80\), left\(b\.headline,80\)\)/i)
})

test('pg_trgm replay foundation fails closed when its boundary is absent or already materialized', () => {
  const boundary = '20260719140826_stage4_dedup_near_duplicate_signals.sql'
  const destination = '20260719140825_replay_pg_trgm_extension.sql'

  assert.equal(
    planReplaySyntheticFoundations({ migrationFiles: [] }).some(
      (item) => item.destination === destination,
    ),
    false,
  )
  assert.equal(
    planReplaySyntheticFoundations({ migrationFiles: [boundary] }).some(
      (item) => item.destination === destination,
    ),
    true,
  )
  assert.equal(
    planReplaySyntheticFoundations({ migrationFiles: [boundary, destination] }).some(
      (item) => item.destination === destination,
    ),
    false,
  )
})

test('synthetic education policy foundation fails closed when its boundary or prerequisite is absent', () => {
  const boundary = '20260719083306_enforce_clinical_signoff_gate_in_rls.sql'
  const prerequisite = '20260719083250_add_clinical_signoff_gate_to_education_modules.sql'
  const destination = '20260719083305_replay_education_policy_identities.sql'

  assert.deepEqual(planReplaySyntheticFoundations({ migrationFiles: [] }), [])
  assert.deepEqual(planReplaySyntheticFoundations({ migrationFiles: [boundary] }), [])
  assert.deepEqual(planReplaySyntheticFoundations({ migrationFiles: [prerequisite] }), [])
  assert.deepEqual(planReplaySyntheticFoundations({ migrationFiles: [prerequisite, boundary, destination] }), [])
  assert.equal(planReplaySyntheticFoundations({ migrationFiles: [prerequisite, boundary] }).length, 1)
})

test('canonical migration hardens extant tables while guarding absent production-local staging relations', () => {
  const file = '20260723183914_lock_down_21_anon_exposed_public_tables.sql'
  assert.equal(contentPatches.find((item) => item.file === file), undefined)
  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.ok(original.includes("IF to_regclass(format('public.%I', t)) IS NOT NULL THEN"))
  assert.match(original, /alter table public\.%I enable row level security/i)
  assert.match(original, /revoke all on public\.%I from anon, authenticated/i)
})

test('replay normalizes the historical security policy regex only in the temporary workspace', () => {
  const file = '20260916100000_security_boundary_hardening.sql'
  const patch = contentPatches.find(
    (item) => item.file === file && item.replacement.includes("auth\\.uid\\(\\)"),
  )
  assert.ok(patch)
  assert.equal(patch.replacement.includes("auth\\\\.uid"), false)
  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes(patch.replacement), false)
})

test('replay reconciles the historical Legal Data Hunter network-status enum only in the temporary workspace', () => {
  const file = '20260918000156_add_legal_data_hunter_mcp_bridge_source.sql'
  const patch = contentPatches.find((item) => item.file === file)
  assert.ok(patch)
  assert.equal(patch.anchor, "   'mcp_bridge', 'legal_database', array['regulatory'], false, false, 'not_applicable',")
  assert.equal(patch.replacement, "   'mcp_bridge', 'legal_database', array['regulatory'], false, false, 'quarantined',")
  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes(patch.replacement), false)
})

test('canonical heatmap migration evaluates source_registry content_type using its reconstructed text-array type', () => {
  const file = '20260816120000_auto_heatmap_from_signals.sql'
  assert.equal(contentPatches.find((item) => item.file === file), undefined)
  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.match(original, /coalesce\(s\.content_type, '\{\}'::text\[\]\)/i)
  assert.ok(original.includes("&& array['regulatory','legislation','official_notice']::text[]"))
})

test('replay reconciles the legacy and Prescriber OS clinical contracts additively', () => {
  const file = '20260818213000_clinical_prescriber_os_reconciliation.sql'
  const patch = contentPatches.find((item) => item.file === file)
  assert.ok(patch)

  const legacy = fs.readFileSync(
    path.join(root, 'supabase/migrations/20260816150000_clinical_evidence_operating_system.sql'),
    'utf8',
  )
  const prescriber = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.match(legacy, /No claim rows are inferred or seeded by this migration/i)
  assert.match(legacy, /claim_key text not null/i)
  assert.match(legacy, /statement text not null/i)
  assert.match(prescriber, /create table if not exists public\.clinical_evidence_claims/i)
  assert.match(prescriber, /concept_id uuid references public\.clinical_concepts/i)
  assert.match(prescriber, /status text not null default 'review-required'/i)
  assert.equal(prescriber.includes(patch.anchor), true)
  assert.match(patch.replacement, /alter table public\.clinical_concepts/i)
  assert.match(patch.replacement, /review_status = 'published' then 'active' else 'retired'/i)
  assert.match(patch.replacement, /alter table public\.clinical_concept_aliases/i)
  assert.match(patch.replacement, /add column if not exists claim_text text not null/i)
  assert.match(patch.replacement, /add column if not exists primary_source_url text not null/i)
  assert.match(patch.replacement, /alter column claim_key drop not null/i)
  assert.match(patch.replacement, /alter column source_locator set not null/i)
})

test('replay uses the canonical globally-unique pathway slug for Lithuania conflict handling', () => {
  const file = '20260923044500_lt_primary_regulatory_depth.sql'
  const patch = contentPatches.find((item) => item.file === file)
  assert.ok(patch)
  assert.equal(patch.anchor, 'on conflict (country_id, slug) do update set')
  assert.equal(patch.replacement, 'on conflict (slug) do update set')

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes(patch.replacement), false)

  const schema = fs.readFileSync(
    path.join(root, 'supabase/migrations/20260702033107_regulatory_product_format_matrix.sql'),
    'utf8',
  )
  assert.match(schema, /create table public\.regulatory_pathways[\s\S]*slug text not null unique/i)
})

test('replay yields the one-active-direct slot before authoritative tranche 3 replacement evidence', () => {
  const file = '20260923080000_authoritative_market_access_adjudication_tranche_3_20260923.sql'
  const patch = contentPatches.find((item) =>
    item.file === file && item.replacement.includes("jurisdiction_iso2 in ('GH','ZM','VU')"),
  )
  assert.ok(patch)
  assert.match(patch.replacement, /set active=false, expires_at=least\(expires_at, now\(\)\)/i)
  assert.match(patch.replacement, /primary-evidence-gh-20260923/)
  assert.match(patch.replacement, /primary-evidence-zm-20260923/)
  assert.match(patch.replacement, /primary-evidence-vu-20260923/)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes("jurisdiction_iso2 in ('GH','ZM','VU')"), false)
})
test('replay replaces every production-local Ghana pathway UUID with the canonical gh-hemp pathway', () => {
  const file = '20260923070000_primary_gh_format_calendar_enrichment.sql'
  const patch = contentPatches.find((item) => item.file === file && item.replaceAll)
  assert.ok(patch)
  assert.equal(patch.anchor, "'5796e807-c701-4c51-80a5-fdaf74a60ddb'")
  assert.equal(patch.replacement, "(select id from public.regulatory_pathways where slug='gh-hemp' limit 1)")

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  const occurrences = original.split(patch.anchor).length - 1
  assert.ok(occurrences >= 4)
  assert.match(
    fs.readFileSync(path.join(root, 'supabase/migrations/20260702033716_seed_pathway_stubs_long_tail.sql'), 'utf8'),
    /\('GH','gh-hemp'/,
  )
})

test('replay advances the inherited full-depth contract defaults from v1 to v2 before matrix seeding', () => {
  const file = '20260923065000_full_291x32_depth_control_plane.sql'
  const patches = contentPatches.filter((item) => item.file === file)
  assert.equal(patches.length, 4)

  const v1Dimensions = fs.readFileSync(
    path.join(root, 'supabase/migrations/20260922230000_full_depth_intelligence_contract.sql'),
    'utf8',
  )
  const v1State = fs.readFileSync(
    path.join(root, 'supabase/migrations/20260922233000_full_depth_dimension_state_matrix.sql'),
    'utf8',
  )
  assert.match(v1Dimensions, /contract_version text not null default '2026-09-22\.v1'/i)
  assert.match(v1State, /contract_version text not null default '2026-09-22\.v1'/i)

  const dimensionsPatch = patches.find((item) =>
    item.replacement.includes('alter table public.jurisdiction_data_depth_dimensions'),
  )
  const statePatch = patches.find((item) =>
    item.replacement.includes('alter table public.jurisdiction_data_depth_dimension_state'),
  )
  assert.ok(dimensionsPatch)
  assert.ok(statePatch)
  const analystDimensionPatch = patches.find((item) =>
    item.anchor.includes("('jurisdiction_intelligence'"),
  )
  const inheritedMappingPatch = patches.find((item) =>
    item.anchor.includes("when 'country_intel' then 'jurisdiction_intelligence'"),
  )
  assert.ok(analystDimensionPatch)
  assert.ok(inheritedMappingPatch)
  assert.equal(analystDimensionPatch.replacement, '')
  assert.equal(inheritedMappingPatch.replacement, '')
  assert.match(dimensionsPatch.replacement, /set default '2026-09-23\.v2'/i)
  assert.match(statePatch.replacement, /set default '2026-09-23\.v2'/i)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  for (const patch of patches) {
    assert.equal(original.includes(patch.anchor), true)
    if (patch.replacement) assert.equal(original.includes(patch.replacement), false)
  }
})
test('production-local relation guard is suppressed when the exact migration is absent', () => {
  assert.deepEqual(planReplayContentPatches({ migrationFiles: [] }), [])
})

test('replay reconstructs the Colombia briefing that no repository migration seeds', () => {
  const foundation = syntheticFoundations.find(
    (item) => item.destination === '20260830135959_replay_colombia_country_briefing.sql',
  )
  assert.ok(foundation)
  assert.equal(foundation.before, '20260830140000_full_regulatory_tier_coverage.sql')

  // The coverage migration asserts CO's stored tier equals the tier derived from
  // its briefing text, so a replay with no CO briefing derives null and fails.
  const coverage = fs.readFileSync(
    path.join(root, 'supabase/migrations/20260830140000_full_regulatory_tier_coverage.sql'),
    'utf8',
  )
  assert.match(coverage, /Canonical evidence regression for LS\/MA\/CO\/KE/i)

  // No repository migration INSERTs a CO briefing; the americas seeds skip it and
  // 20260623100137 only UPDATEs a row it assumes exists.
  const americasSeeds = [
    '20260621233459_seed_briefings_americas_a.sql',
    '20260621233543_seed_briefings_americas_b.sql',
    '20260621233640_seed_briefings_americas_c.sql',
    '20260621233743_seed_briefings_americas_d.sql',
  ]
  for (const seed of americasSeeds) {
    const body = fs.readFileSync(path.join(root, 'supabase/migrations', seed), 'utf8')
    assert.equal(/,'CO',/.test(body), false, `${seed} unexpectedly seeds a CO briefing`)
  }

  assert.match(foundation.content, /insert into public\.cc_jurisdiction_briefings/i)
  assert.match(foundation.content, /\$hvco\$CO\$hvco\$/)
  assert.match(foundation.content, /where not exists/i)
  assert.match(foundation.content, /never a production migration or a migration-ledger entry/i)
})

test('replay corrects the hardening 007 evaluator view name without changing production history', () => {
  const file = '20260923043000_evidence_architecture_hardening_007.sql'
  const patch = contentPatches.find((item) => item.file === file)
  assert.ok(patch)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes(patch.replacement), false)
  assert.equal(patch.anchor, 'with x as (select * from public.jurisdiction_data_depth_evaluator)')
  assert.equal(patch.replacement, 'with x as (select * from public.v_jurisdiction_data_depth_evaluator)')
})

test('replay preserves the structured snapshot gate when legacy market evidence changes view shape', () => {
  const file = '20260923034000_evidence_architecture_hardening_003.sql'
  const patches = contentPatches.filter((item) => item.file === file)
  assert.equal(patches.length, 4)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  for (const patch of patches) {
    assert.equal(original.includes(patch.anchor), true)
    assert.equal(original.includes(patch.replacement), false)
  }

  assert.ok(patches.some((patch) => patch.replacement.includes('v_jurisdiction_legacy_market_snapshot_gate')))
  assert.ok(patches.some((patch) => patch.anchor.includes('grant select on public.v_jurisdiction_verified_snapshot_gate')))
  assert.ok(patches.some((patch) => patch.anchor.includes('where g.evidence_key=e.evidence_key and g.qualifying')))
})

test('replay normalizes malformed provenance constraint drops without changing production history', () => {
  const file = '20260923030000_evidence_architecture_hardening_001.sql'
  const patch = contentPatches.find((item) => item.file === file)
  assert.ok(patch)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes(patch.replacement), false)
  assert.match(patch.anchor, /execute 'drop constraint if exists jurisdiction_regulatory_rules_verified_provenance_ck/i)
  assert.match(patch.replacement, /alter table public\.jurisdiction_regulatory_rules\s+drop constraint if exists jurisdiction_regulatory_rules_verified_provenance_ck/i)
  assert.match(patch.replacement, /alter table public\.jurisdiction_opportunities\s+drop constraint if exists jurisdiction_opportunities_verified_provenance_ck/i)
})

test('replay corrects the historical function privilege probe without changing production migration semantics', () => {
  const file = '20260916100000_security_boundary_hardening.sql'
  const patch = contentPatches.find((item) => item.file === file && item.anchor.includes('has_function_privilege'))
  assert.ok(patch)
  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes(patch.replacement), false)
  assert.equal(patch.anchor, "and has_function_privilege(p.oid,'public','execute')")
  assert.equal(patch.replacement, "and has_function_privilege('public', p.oid, 'execute')")
})

test('replay guards production-only relations and routines instead of failing on them', () => {
  const guarded = [
    ['20260822000000_service_role_policy_scoping.sql', /to_regclass\('job_search\.opportunities'\) is not null/i],
    ['20260822000000_service_role_policy_scoping.sql', /to_regclass\('public\.country_intel_backup_20260630'\) is not null/i],
    ['20260901022725_pin_search_path_on_mutable_functions.sql', /to_regprocedure\('public\.hv_gemini_embed_backfill_tick\(integer\)'\) is not null/i],
    ['20260901022725_pin_search_path_on_mutable_functions.sql', /to_regprocedure\('public\.hv_local_classify_gate\(vector\)'\) is not null/i],
    ['20260902021703_fix_search_path_regression_missing_extensions_schema.sql', /to_regprocedure\('public\.hv_gemini_embed_backfill_tick\(integer\)'\) is not null/i],
    ['20260902021703_fix_search_path_regression_missing_extensions_schema.sql', /to_regprocedure\('public\.hv_local_classify_gate\(vector\)'\) is not null/i],
    ['20260902021818_fix_search_path_quoting_regression.sql', /to_regprocedure\('public\.hv_gemini_embed_backfill_tick\(integer\)'\) is not null/i],
    ['20260902021818_fix_search_path_quoting_regression.sql', /to_regprocedure\('public\.hv_local_classify_gate\(vector\)'\) is not null/i],
  ]

  for (const [file, guard] of guarded) {
    const patch = contentPatches.find((item) => item.file === file && guard.test(item.replacement))
    assert.ok(patch, `no guarding patch for ${file} matching ${guard}`)
    const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
    assert.equal(original.includes(patch.anchor), true)
    assert.equal(original.includes(patch.replacement), false)
  }
})

test('replay reconciles every non-canonical territory row, not just the original six', () => {
  const file = '20260822134600_reconcile_legacy_heatmap_territory_rows.sql'
  const patch = contentPatches.find((item) => item.file === file)
  assert.ok(patch)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)

  // The shipped file only recognises a 297-row/6-legacy-row replay. Repository
  // history now produces 309 rows, and its exact (iso, iso3, slug) tuple match
  // finds five of six because 20260609000000 seeds VI as 'us-virgin-islands'.
  assert.match(original, /v_total = 297 and v_legacy = 6/)
  assert.match(original, /'united-states-virgin-islands'/)
  const seed = fs.readFileSync(path.join(root, 'supabase/migrations/20260609000000_seed_countries_all_191_v1.sql'), 'utf8')
  assert.match(seed, /'us-virgin-islands'/)

  assert.match(patch.replacement, /v_replay_only constant text\[\]/i)
  for (const iso of ['AS', 'AW', 'AX', 'CW', 'GG', 'GI', 'GS', 'GU', 'HM', 'IM', 'JE', 'MO', 'MP', 'NC', 'PF', 'SX', 'TF', 'VI']) {
    assert.match(patch.replacement, new RegExp(`'${iso}'`))
  }
  // Production's canonical shape stays a strict no-op.
  assert.match(patch.replacement, /if v_total = 291 then/i)
})

test('replay replaces production-local pathway country UUIDs with canonical ISO lookups', () => {
  const cases = [
    ['20260922120000_primary_tv_va_source_enrichment.sql', '39d4e117-d0ae-4669-8f0c-b631afee0ef1', 'TV'],
    ['20260922121000_primary_ca_ke_regulatory_enrichment.sql', 'a2c3726a-12a5-40c6-a640-65a735c579ac', 'CA'],
    ['20260922121000_primary_ca_ke_regulatory_enrichment.sql', '8ff64be8-1f33-42b5-9ba7-7cdd13c6fe6a', 'KE'],
    ['20260923061000_primary_lv_law_2026_enrichment.sql', 'a4e3067f-de8f-40a8-9633-24271c893c51', 'LV'],
    ['20260923072000_primary_mc_cannabis_control_enrichment.sql', '1a237176-7a4f-43ba-9d94-ea63b9ad3382', 'MC'],
    ['20260925081500_primary_vu_hemp_medical_enrichment.sql', '58526c26-b97d-410d-aa39-3e1a3b6e66b0', 'VU'],
    ['20260925090000_primary_ml_law83_14_enrichment.sql', 'ee9ec5dd-845e-41ae-b088-98a84f667a74', 'ML'],
  ]

  for (const [file, uuid, iso2] of cases) {
    const patch = contentPatches.find((item) => item.file === file && item.anchor.includes(uuid))
    assert.ok(patch, `missing replay patch for ${file} / ${iso2}`)
    assert.match(patch.replacement, new RegExp(`select id from public\\.countries where iso_alpha2='${iso2}' limit 1`, 'i'))
    const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
    assert.equal(original.includes(patch.anchor), true)
    assert.equal(original.includes(patch.replacement), false)
  }
})

test('replay reconciles the full-depth state matrix with the zero-state catalog shape', () => {
  const file = '20260922233000_full_depth_dimension_state_matrix.sql'
  const patches = contentPatches.filter((item) => item.file === file)
  assert.equal(patches.length, 4)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  for (const patch of patches) {
    assert.equal(original.includes(patch.anchor), true)
    assert.equal(original.includes(patch.replacement), false)
  }

  const joinPatch = patches.find((item) =>
    /join public\.v_jurisdiction_data_depth v\s+on v\.jurisdiction_key = s\.jurisdiction_key/i.test(item.anchor),
  )
  assert.ok(joinPatch)
  assert.match(joinPatch.replacement, /public\.jurisdiction_data_depth_dimensions d,\s+public\.v_jurisdiction_data_depth v/i)
  assert.match(joinPatch.replacement, /where v\.jurisdiction_key = s\.jurisdiction_key\s+and d\.dimension_key = s\.dimension_key/i)

  const contractPatch = patches.find((item) => item.replacement.includes('end as evidence_state'))
  assert.ok(contractPatch)
  assert.match(
    contractPatch.replacement,
    /d\.requires_primary_source,\s+s\.status,\s+case[\s\S]*end as evidence_state,\s+s\.contract_version,\s+s\.applicability/i,
  )

  const summaryPatch = patches.find((item) => item.replacement.includes('unknown_applicability_dimensions'))
  assert.ok(summaryPatch)
  assert.match(
    summaryPatch.replacement,
    /unmeasured_dimensions,[\s\S]*contract_depth_pct,[\s\S]*regulatory_publication_ready,[\s\S]*unknown_applicability_dimensions,[\s\S]*not_applicable_dimensions/i,
  )
})

test('replay classifies country-only structured-depth tasks as national', () => {
  const file = '20260922240000_full_depth_structured_backing_models.sql'
  const patch = contentPatches.find((item) =>
    item.file === file && item.replacement.includes("'national'"),
  )
  assert.ok(patch, 'missing country-level task replay patch')
  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes(patch.replacement), false)
})

test('replay normalizes partial implementation rows to valid source kinds', () => {
  const file = '20260922234500_full_depth_dimension_source_registry.sql'
  const patches = contentPatches.filter((item) => item.file === file)
  assert.equal(patches.length, 4)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  for (const patch of patches) {
    assert.equal(original.includes(patch.anchor), true)
    assert.equal(original.includes(patch.replacement), false)
  }

  const normalizedKinds = new Set(patches.map((patch) => {
    const match = patch.replacement.match(/'2026-09-22\.v1','([^']+)'/)
    return match?.[1]
  }))
  assert.deepEqual([...normalizedKinds].sort(), ['derived', 'table'])
})

test('replay restores the source relation for the initial full-depth integrity view', () => {
  const file = '20260922233000_full_depth_dimension_state_matrix.sql'
  const patch = contentPatches.find((item) =>
    item.file === file && item.replacement.includes('from public.v_jurisdiction_data_depth_contract;'),
  )
  assert.ok(patch, 'missing initial integrity-view replay patch')
  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes(patch.replacement), false)
})

test('replay preserves the full-depth summary view column contract in later evaluator migrations', () => {
  for (const file of [
    '20260923001000_full_depth_dynamic_evaluator.sql',
    '20260923034000_evidence_architecture_hardening_003.sql',
  ]) {
    const patch = contentPatches.find((item) =>
      item.file === file && item.replacement.includes('regulatory_publication_ready'),
    )
    assert.ok(patch, `missing summary-view replay patch for ${file}`)

    const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
    assert.equal(original.includes(patch.anchor), true)
    assert.equal(original.includes(patch.replacement), false)

    const normalized = patch.replacement.replace(/\s+/g, ' ')
    assert.match(
      normalized,
      /unmeasured_dimensions.*contract_depth_pct.*regulatory_publication_ready.*unknown_applicability_dimensions.*not_applicable_dimensions/i,
    )
  }
})

test('replay projects dimension labels required by the dynamic evaluator output', () => {
  const file = '20260923001000_full_depth_dynamic_evaluator.sql'
  const patch = contentPatches.find((item) =>
    item.file === file && item.replacement.includes("d.display_name, d.layer"),
  )
  assert.ok(patch)
  assert.match(patch.replacement, /d\.display_name, d\.layer/)
  assert.match(patch.replacement, /required_for_regulatory_publication/)
})

test('replay exposes captured_url on the verified snapshot gate before dynamic evaluator consumers', () => {
  const file = '20260923033000_evidence_snapshot_gate_002.sql'
  const patch = contentPatches.find((item) => item.file === file)
  assert.ok(patch)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes(patch.replacement), false)
  assert.match(patch.replacement, /ss\.captured_url/)
  assert.match(patch.replacement, /registered_source_url/)
})

test('replay attaches Netherlands rule citations before crossing the verified trigger', () => {
  const file = '20260922165000_primary_netherlands_format_rules.sql'
  const patches = contentPatches.filter((item) => item.file === file)
  assert.equal(patches.length, 7)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  for (const patch of patches) {
    assert.equal(original.includes(patch.anchor), true)
    assert.equal(original.includes(patch.replacement), false)
  }

  assert.equal(
    patches.filter((patch) => patch.replacement.includes("'needs_review',null,'2025-04-07'")).length,
    2,
  )
  assert.equal(
    patches.filter((patch) => patch.replacement.includes("select id from public.regulatory_pathways where slug='nl-experiment' limit 1")).length,
    4,
  )
  const provenancePatch = patches.find((patch) =>
    patch.replacement.includes('Controlled Cannabis Supply Chain Experiment — product rules'),
  )
  assert.ok(provenancePatch)
  assert.match(provenancePatch.replacement, /insert into public\.regulatory_citations/i)
  assert.match(provenancePatch.replacement, /source_type,citation_url/i)
  assert.match(provenancePatch.replacement, /update public\.pathway_format_rules r/i)
  assert.match(provenancePatch.replacement, /verification='verified'/i)
})

test('replay records the DPRK evidence block idempotently when the task was seeded earlier', () => {
  const file = '20260922123500_record_kp_primary_source_block.sql'
  const patch = contentPatches.find((item) => item.file === file)
  assert.ok(patch)
  assert.match(patch.anchor, /status='blocked'/i)
  assert.match(patch.replacement, /on conflict \(jurisdiction_key,dimension_key\) do update/i)
  assert.match(patch.replacement, /status='blocked'/i)
  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.equal(original.includes(patch.replacement), false)
})

test('replay compares market_access_status as text so either column shape works', () => {
  const file = '20260901021633_document_medical_only_reclassification_via_rpc.sql'
  const patch = contentPatches.find((item) => item.file === file)
  assert.ok(patch)

  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  assert.equal(original.includes(patch.anchor), true)
  assert.match(patch.anchor, /WHERE market_access_status IS DISTINCT FROM \(CASE regulatory_tier/)
  assert.match(patch.replacement, /WHERE market_access_status::text IS DISTINCT FROM \(CASE regulatory_tier/)
  // The SET clause keeps its enum cast; only the predicate changes.
  assert.match(original, /END::market_access_status\nWHERE/)
})


test('Gemini replay foundation precedes the earliest recovered index and is unique', () => {
  const dependency = '20260617191632_signals_embedding_1024.sql'
  const firstIndex = '20260920133006_create_index_if_not_exists_idx_signals_pending_g.sql'
  const laterIndex = '20260920205000_optimize_gemini_embedding_queue_scan.sql'
  const destination = '20260920133005_replay_gemini_embedding_column.sql'
  const plans = (migrationFiles) => planReplaySyntheticFoundations({ migrationFiles })
    .filter((item) => item.destination.includes('gemini_embedding_column'))
  const [foundation] = plans([dependency, firstIndex, laterIndex])
  assert.equal(plans([dependency, firstIndex, laterIndex]).length, 1)
  assert.equal(foundation.destination, destination)
  assert.equal(foundation.before, firstIndex)
  assert.ok(destination < firstIndex)
  assert.match(foundation.content, /add column if not exists embedding_gemini_1024 vector\(1024\)/)
  assert.equal(plans([dependency, firstIndex]).length, 1)
  assert.equal(plans([dependency, laterIndex]).length, 1)
  assert.equal(plans([dependency, laterIndex])[0].before, laterIndex)
  assert.equal(plans([dependency]).length, 0)
  assert.equal(plans([firstIndex, laterIndex]).length, 0)
  assert.equal(plans([dependency, firstIndex, destination]).length, 0)
})

test('canonical subnational migration suppresses only equivalent archived replay SQL', () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-replay-subnational-'))
  try {
    const migrations = path.join(temporary, 'supabase/migrations')
    const controls = path.join(temporary, 'supabase/release-controls')
    const archive = path.join(controls, 'recovered-migration-sources')
    fs.mkdirSync(migrations, { recursive: true })
    fs.mkdirSync(archive, { recursive: true })
    for (const name of ['pending-production-migration-decisions.json', 'migration-live-version-equivalences.json']) {
      fs.writeFileSync(path.join(controls, name), '{}')
    }
    const canonical = path.join(migrations, '20260922101715_drop_view_if_exists_public_v_jurisdiction_data_d.sql')
    const recovered = path.join(archive, '20260922101715_jurisdiction_data_depth_subnational_source_alignment_v2.sql')
    for (const name of ['20260922101323_jurisdiction_data_depth_v1.sql', '20260922110000_jurisdiction_dimension_coverage.sql']) {
      fs.writeFileSync(path.join(migrations, name), 'select 1;')
    }
    const plans = () => runReplayPreparation({ repositoryRoot: temporary }).syntheticFoundations
      .filter((item) => item.sourceArtifact?.includes('20260922101715'))
    fs.writeFileSync(recovered, '-- archival header\n\nselect 1;\n')
    assert.equal(plans().length, 1)
    fs.writeFileSync(canonical, '-- canonical header\n\nselect 1;\n')
    assert.equal(plans().length, 0)
    fs.writeFileSync(canonical, 'select 2;')
    assert.throws(plans, /differs from recovered production SQL/)
    fs.unlinkSync(recovered)
    assert.throws(plans, /ENOENT/)
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true })
  }
})

test('unresolved migration versions fail before staging mutates files', () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-replay-collision-'))
  try {
    const migrations = path.join(temporary, 'supabase/migrations')
    const controls = path.join(temporary, 'supabase/release-controls')
    fs.mkdirSync(migrations, { recursive: true })
    fs.mkdirSync(controls, { recursive: true })
    for (const name of ['pending-production-migration-decisions.json', 'migration-live-version-equivalences.json']) {
      fs.writeFileSync(path.join(controls, name), '{}')
    }
    const first = '20990101000000_first.sql'
    const second = '20990101000000_second.sql'
    fs.writeFileSync(path.join(migrations, first), 'select 1;')
    fs.writeFileSync(path.join(migrations, second), 'select 2;')
    for (const apply of [false, true]) {
      assert.throws(() => runReplayPreparation({ repositoryRoot: temporary, apply }),
        /Unresolved replay migration version 20990101000000/)
      assert.deepEqual(fs.readdirSync(migrations).sort(), [first, second])
      assert.equal(fs.readFileSync(path.join(migrations, first), 'utf8'), 'select 1;')
      assert.equal(fs.readFileSync(path.join(migrations, second), 'utf8'), 'select 2;')
    }
    fs.renameSync(path.join(migrations, second), path.join(migrations, '20990101000001_second.sql'))
    assert.doesNotThrow(() => runReplayPreparation({ repositoryRoot: temporary, apply: false }))
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true })
  }
})
