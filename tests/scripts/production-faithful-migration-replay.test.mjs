import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import test from 'node:test'
import {
  planHV002ReplayCollisions,
  resolveReplayPatchTarget,
  planHV002RecoveredDepthSources,
  planHV002EvidenceRecovery,
  planHV002TuvaluReferenceRepair,
  planHV002AdditionalReferenceRepairs,
  planHV002EvaluatorDependencies,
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

test('replay materializes the missing education policy identities immediately before the recorded ALTER POLICY migration', () => {
  assert.equal(syntheticFoundations.length, 6)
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
    (item) => item.destination === '20260920204959_replay_gemini_embedding_column.sql',
  )
  assert.ok(gemini)
  assert.equal(gemini.before, '20260920205000_optimize_gemini_embedding_queue_scan.sql')
  assert.match(gemini.content, /embedding_gemini_1024 vector\(1024\)/)

  const claudeStaging = syntheticFoundations.find(
    (item) => item.destination === '20260921004055_replay_claude_push_staging.sql',
  )
  assert.ok(claudeStaging)
  assert.equal(claudeStaging.before, '20260921004056_harden_internal_tables_and_rules_repair_rpc.sql')
  assert.match(claudeStaging.content, /create table if not exists public\._claude_push_staging/i)

  const depthTasks = syntheticFoundations.find(
    (item) => item.destination === '20260922104459_replay_jurisdiction_data_depth_tasks.sql',
  )
  assert.ok(depthTasks)
  assert.equal(depthTasks.before, '20260922104500_primary_us_jurisdiction_depth_enrichment.sql')
  assert.match(depthTasks.content, /create table if not exists public\.jurisdiction_data_depth_tasks/i)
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


test('HV-002 replays the three archived depth sources in historical order and rejects tampering', () => {
  const readFile = file => fs.readFileSync(path.join(root, 'supabase/release-controls/recovered-migration-sources', file))
  const entries = planHV002RecoveredDepthSources({ migrationFiles, readFile })
  assert.deepEqual(entries.map(x => x.destination.slice(0,14)), ['20260922101715','20260922101742','20260922101846'])
  assert.match(entries[0].content, /jurisdiction_level/)
  assert.match(entries[0].content, /security_invoker = on/)
  assert.match(entries[1].content, /insert into public.jurisdiction_playbooks_research_queue/)
  assert.match(entries[2].content, /primary key \(jurisdiction_key,dimension_key\)/i)
  assert.match(entries[2].content, /enable row level security/i)
  assert.throws(() => planHV002RecoveredDepthSources({ migrationFiles, readFile: file => Buffer.concat([readFile(file), Buffer.from('tampered')]) }), /hash mismatch/)
  assert.throws(() => planHV002RecoveredDepthSources({ migrationFiles: [...migrationFiles, entries[0].destination], readFile }), /collides/)
  assert.throws(() => planHV002RecoveredDepthSources({ migrationFiles: migrationFiles.filter(f => !f.startsWith('20260922101323_')), readFile }), /dependency missing/)
})


test('HV-002 restores exact 127-row ledger payload only in replay and rejects altered evidence', () => {
  const readCanonical = file => fs.readFileSync(path.join(root, 'supabase/migrations', file))
  const readArchive = file => fs.readFileSync(path.join(root, 'supabase/release-controls/recovered-migration-sources', file))
  const r = planHV002EvidenceRecovery({ migrationFiles, readCanonical, readArchive })
  assert.ok(r)
  assert.equal((r.content.match(/^\s*\('hv-mkt-complete-/gm) ?? []).length, 127)
  assert.match(r.content, /hv-mkt-complete-fo-20260913/)
  assert.match(r.content, /hv-mkt-complete-gl-20260913/)
  assert.match(r.content, /api\.refresh_verified_market_access_tiers/)
  assert.match(r.content, /v_published <> 291/)
  assert.throws(() => planHV002EvidenceRecovery({ migrationFiles, readCanonical: file => Buffer.concat([readCanonical(file),Buffer.from('tampered')]),readArchive }), /placeholder hash mismatch/)
  assert.throws(() => planHV002EvidenceRecovery({ migrationFiles, readCanonical, readArchive: file => Buffer.concat([readArchive(file),Buffer.from('tampered')]) }), /evidence hash mismatch/)
})


test('HV-002 seven recovered depth sources match live fingerprints and stay outside automatic migration discovery', () => {
  const evidence = JSON.parse(fs.readFileSync(path.join(root,'docs/control/evidence/HV002_LIVE_MIGRATION_SOURCE_COMPARISON_20261205.json'),'utf8'))
  const rows = evidence.rows.filter(row => row.unreferenced && row.classification === 'source_not_present_by_hash_or_exact_name')
  assert.equal(rows.length,7)
  for (const row of rows) {
    const archive = row.recovered_archive
    assert.ok(archive)
    assert.equal(archive.status,'exact_live_ledger_source_archived_not_approved_for_replay_or_activation')
    assert.ok(archive.path.startsWith('supabase/release-controls/recovered-migration-sources/'))
    const bytes = fs.readFileSync(path.join(root,archive.path))
    assert.equal(bytes.length,row.body_bytes)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256)
    assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),row.git_blob_sha)
    assert.ok(!migrationFiles.some(file => file.startsWith(row.version+'_')))
  }
})


test('HV-002 Tuvalu pathway uses isolated country identity, rejects altered source and retains FK', () => {
  const readFile = file => fs.readFileSync(path.join(root,'supabase/migrations',file))
  const r = planHV002TuvaluReferenceRepair({migrationFiles,readFile})
  assert.ok(r)
  assert.match(r.content,/select id into strict v_country_id from public\.countries where iso_alpha2='TV'/)
  assert.match(r.content,/values\(v_country_id,'TV',/)
  assert.doesNotMatch(r.content,/39d4e117-d0ae-4669-8f0c-b631afee0ef1/)
  assert.match(r.content,/returning id into pid/)
  assert.throws(()=>planHV002TuvaluReferenceRepair({migrationFiles,readFile:file=>Buffer.concat([readFile(file),Buffer.from('tampered')])}),/migration hash mismatch/)
})


test('HV-002 stable country and pathway lookups preserve historical enrichment and fail closed', () => {
  const readFile = file => fs.readFileSync(path.join(root,'supabase/migrations',file))
  const r = planHV002AdditionalReferenceRepairs({migrationFiles,readFile})
  assert.equal(r.length,2)
  const ca = r.find(x=>x.file.includes('ca_ke')).content
  const nl = r.find(x=>x.file.includes('netherlands')).content
  assert.match(ca,/select id into strict v_country_id from public\.countries where iso_alpha2='CA'/)
  assert.match(ca,/select id into strict v_country_id from public\.countries where iso_alpha2='KE'/)
  assert.doesNotMatch(ca,/a2c3726a-12a5-40c6-a640-65a735c579ac|8ff64be8-1f33-42b5-9ba7-7cdd13c6fe6a/)
  assert.equal((nl.match(/select id from public\.regulatory_pathways where iso_alpha2='NL' and slug='nl-experiment'/g)??[]).length,4)
  assert.match(nl,/missing or ambiguous NL experiment pathway/)
  assert.equal(nl.split('$hv002_nl$').length-1,2)
  assert.match(nl,/do \$hv002_nl\$ begin[\s\S]*end \$hv002_nl\$;/)
  assert.doesNotMatch(nl,/do \$ begin|end \$;/)
  assert.doesNotMatch(nl,/01fdfa6a-1295-4f84-8ade-dbabf9b245be/)
  assert.throws(()=>planHV002AdditionalReferenceRepairs({migrationFiles,readFile:file=>Buffer.concat([readFile(file),Buffer.from('tampered')])}),/historical reference hash mismatch/)
})

test('structured task replay patch preserves literal SQL regex and canonical source', () => {
  const file = '20260922240000_full_depth_structured_backing_models.sql'
  const patch = contentPatches.find(item => item.file === file)
  assert.ok(patch)
  const original = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')
  const at = original.indexOf(patch.anchor)
  assert.ok(at >= 0)
  assert.equal(at, original.lastIndexOf(patch.anchor))
  const corrected = original.slice(0, at) + patch.replacement + original.slice(at + patch.anchor.length)
  assert.ok(corrected.includes("case when c.iso_alpha2 ~ '^[A-Z]{2}$' then 'national' else 'subnational' end"))
  assert.equal(corrected.slice(0, at) + patch.anchor + corrected.slice(at + patch.replacement.length), original)
  assert.ok(!corrected.includes('c.jurisdiction_level,'))
  const fixture = fs.readFileSync(path.join(root, 'tests/recovery/hv002_source_registry_kind.sql'), 'utf8')
  assert.equal(fixture.split(patch.replacement).length - 1, 2)
})

test('HV002 evaluator dependency overlay is hash-pinned, reversible and preserves distinct gate contracts', () => {
  const readFile = file => fs.readFileSync(path.join(root,'supabase/migrations',file))
  const patches = planHV002EvaluatorDependencies({migrationFiles,readFile})
  assert.equal(patches.length,3)
  for (const p of patches) {
    const original = readFile(p.file).toString('utf8')
    const at = original.indexOf(p.anchor)
    assert.ok(at >= 0)
    assert.equal(at,original.lastIndexOf(p.anchor))
    const corrected = original.slice(0,at)+p.replacement+original.slice(at+p.anchor.length)
    assert.equal(corrected.slice(0,at)+p.anchor+corrected.slice(at+p.replacement.length),original)
  }
  assert.match(patches[0].replacement,/enable row level security/)
  assert.match(patches[0].replacement,/ss\.captured_url/)
  assert.match(patches[1].replacement,/ss\.raw_html_hash is null/)
  assert.match(patches[1].replacement,/ss\.fetch_status is distinct from 'success'/)
  assert.match(patches[2].replacement,/v_jurisdiction_market_access_evidence_gate/)
  assert.ok(!patches[2].replacement.includes('public.v_jurisdiction_verified_snapshot_gate'))
  assert.throws(()=>planHV002EvaluatorDependencies({migrationFiles,readFile:file=>Buffer.concat([readFile(file),Buffer.from('tampered')])}),/hash mismatch/)
  assert.throws(()=>planHV002EvaluatorDependencies({migrationFiles:migrationFiles.filter(f=>f!=="20260923131000_authoritative_full_depth_evidence_store.sql"),readFile}),/source missing/)
})


test('HV002 regulator conflict arbiter is a replay-only addition after the verified prefix', () => {
  const files = [
    ['20260923003000_authority_evidence_tranche_001.sql','ceda581934510710c1d9785a33ee0d375fbe50c3'],
    ['20260923010000_authority_evidence_tranche_002.sql','4c74d984acaa936a3c300e7c24ba6fefc5a30ed2'],
    ['20260923013000_authority_evidence_tranche_003.sql','12414ba7a23f56e6ad7891d6d66ce30bbc43739d'],
    ['20260923020000_authority_evidence_tranche_004.sql','ec6920c44fb321a91552cc7a8894232b77ed10f2'],
    ['20260923023000_authority_evidence_tranche_005.sql','90e2801f4575d0876bdd86459b276b981a4f3730'],
  ]
  for (const [file,expected] of files) {
    const bytes = fs.readFileSync(path.join(root,'supabase/migrations',file))
    assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),expected)
    assert.match(bytes.toString('utf8'),/on conflict \(jurisdiction_key,regulator_name\) do update set/)
  }
  const patch = contentPatches.find(p=>p.file===files[0][0])
  assert.ok(patch)
  const original = fs.readFileSync(path.join(root,'supabase/migrations',patch.file),'utf8')
  const at = original.indexOf(patch.anchor)
  assert.ok(at>=0)
  assert.equal(at,original.lastIndexOf(patch.anchor))
  assert.match(patch.replacement,/create unique index jurisdiction_regulators_replay_identity_idx/)
  assert.ok(patch.replacement.endsWith(patch.anchor))
  const corrected=original.slice(0,at)+patch.replacement+original.slice(at+patch.anchor.length)
  assert.equal(corrected.slice(0,at)+patch.anchor+corrected.slice(at+patch.replacement.length),original)
  assert.equal(contentPatches.filter(p=>files.some(([name])=>name===p.file)).length,1)
})


test('HV002 source-bound overlays follow duplicate-version relocations without ambiguity', () => {
  const readFile = file => fs.readFileSync(path.join(root,'supabase/migrations',file))
  const source = '20260923065000_full_depth_tn_to.sql'
  const bytes = readFile(source)
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'80b609c72fa4d1ff048c73e4e7516e726874a825')
  const moves = planHV002ReplayCollisions({migrationFiles,readFile}).renames
  const target = resolveReplayPatchTarget(source,moves)
  assert.equal(target,'20260923065001_replay_full_depth_tn_to.sql')
  assert.equal(resolveReplayPatchTarget('unmoved.sql',moves),'unmoved.sql')
  assert.throws(()=>resolveReplayPatchTarget('a',[{source:'a',destination:'b'},{source:'b',destination:'a'}]),/cycle/)
  assert.throws(()=>resolveReplayPatchTarget('a',[{source:'a',destination:'b'},{source:'a',destination:'c'}]),/ambiguous/)
  const patch = contentPatches.find(p=>p.file===source)
  assert.ok(patch)
  const original = bytes.toString('utf8')
  const at = original.indexOf(patch.anchor)
  assert.ok(at>=0)
  assert.equal(at,original.lastIndexOf(patch.anchor))
  assert.match(patch.replacement,/\('TN','primary-evidence-tn-narcotics-law'\)/)
  assert.match(patch.replacement,/\('TO','primary-evidence-to-illicit-drugs-act'\)/)
  assert.match(patch.replacement,/e\.parent_iso2 is null/)
  assert.doesNotMatch(patch.replacement,/delete from|drop index/i)
  const corrected=original.slice(0,at)+patch.replacement+original.slice(at+patch.anchor.length)
  assert.equal(corrected.slice(0,at)+patch.anchor+corrected.slice(at+patch.replacement.length),original)
})


test('HV002 v2 evaluator transition preserves historical publication predicates and exact matrix assertions', () => {
  const file='20260923065000_full_291x32_depth_control_plane.sql'
  const original=fs.readFileSync(path.join(root,'supabase/migrations',file))
  assert.equal(createHash('sha1').update('blob '+original.length+'\0').update(original).digest('hex'),'7451f04ace90a5ccb2ba4cb6c7fadfabe1f22bf3')
  const source=original.toString('utf8')
  const patch=contentPatches.find(p=>p.file===file&&p.anchor==='-- CI contract marker: snapshotted_evidence_rows')
  assert.ok(patch)
  assert.equal(source.split(patch.anchor).length,2)
  assert.match(patch.replacement,/expected := replace\(original,old_literal,new_literal\)/)
  assert.match(patch.replacement,/governed_before/)
  assert.match(patch.replacement,/rows_count<>9312 or distinct_cells<>9312/)
  assert.match(patch.replacement,/unsafe_unknown<>0/)
  assert.doesNotMatch(patch.replacement,/drop view|delete from|disable row level security/i)
  assert.ok(source.includes('if v_j<>291 or v_m<>9312 then'))
})


test('HV002 Ghana format and citation references preserve the canonical seeded pathway identity', () => {
  const file='20260923070000_primary_gh_format_calendar_enrichment.sql'
  const bytes=fs.readFileSync(path.join(root,'supabase/migrations',file))
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'df467feb5d6db3078bfefbd80ada6b0acc09d0cb')
  const seed=fs.readFileSync(path.join(root,'supabase/migrations/20260702033716_seed_pathway_stubs_long_tail.sql'))
  assert.equal(createHash('sha1').update('blob '+seed.length+'\0').update(seed).digest('hex'),'88c10d562354d46e4b21cbfa540ff63e60c196cb')
  assert.match(seed.toString(),/\('GH','gh-hemp',/)
  const p=contentPatches.find(x=>x.file===file)
  assert.ok(p)
  assert.equal(bytes.toString().split(p.anchor).length,2)
  assert.equal((p.anchor.match(/5796e807-c701-4c51-80a5-fdaf74a60ddb/g)||[]).length,4)
  assert.doesNotMatch(p.replacement,/5796e807-c701-4c51-80a5-fdaf74a60ddb/)
  assert.equal((p.replacement.match(/p.slug='gh-hemp' and p.iso_alpha2='GH' and c.iso_alpha2='GH'/g)||[]).length,5)
  assert.match(p.replacement,/insert into public.regulatory_citations/)
  assert.match(p.replacement,/update public.pathway_format_rules/)
})

test('HV002 adjudication tranche preserves scoped direct authority and canonical source', () => {
  const file='20260923073000_authoritative_market_access_adjudication_tranche_20260923.sql'
  const bytes=fs.readFileSync(path.join(root,'supabase/migrations',file))
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'24f4759c52b2f4173c77aa36d51cd8791f292e9b')
  const patch=contentPatches.find(p=>p.file===file)
  assert.ok(patch)
  const original=bytes.toString('utf8')
  assert.equal(original.split(patch.anchor).length,2)
  const corrected=original.replace(patch.anchor,()=>patch.replacement)
  assert.equal(corrected.replace(patch.replacement,()=>patch.anchor),original)
  for(const iso of ['PR','BA','LA','BE','LC'])assert.ok(patch.replacement.includes("('"+iso+"','primary-evidence-"+iso.toLowerCase()+"-20260923')"))
  assert.match(patch.replacement,/e\.parent_iso2 is null/)
  assert.match(patch.replacement,/e\.active is distinct from true/)
  assert.doesNotMatch(patch.replacement,/delete from|drop index|disable row level security/i)
  assert.equal((corrected.match(/select \* from api\.refresh_verified_market_access_tiers/g)||[]).length,5)
})


test('HV002 adjudication tranche 2 preserves exact historical source and scoped authority transition', () => {
  const file='20260923074500_authoritative_market_access_adjudication_tranche_2_20260923.sql'
  const bytes=fs.readFileSync(path.join(root,'supabase/migrations',file))
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'ec71b573270c0493109d268135c633b44a8b1281')
  const patch=contentPatches.find(p=>p.file===file)
  assert.ok(patch)
  const original=bytes.toString('utf8')
  assert.equal(original.split(patch.anchor).length,2)
  const corrected=original.replace(patch.anchor,()=>patch.replacement)
  assert.equal(corrected.replace(patch.replacement,()=>patch.anchor),original)
  for(const iso of ['AE','PK','BT'])assert.ok(patch.replacement.includes("('"+iso+"','primary-evidence-"+iso.toLowerCase()+"-20260923')"))
  assert.match(patch.replacement,/e\.active is distinct from true/)
  assert.match(patch.replacement,/e\.parent_iso2 is null/)
  assert.doesNotMatch(patch.replacement,/delete from|drop index|disable row level security/i)
  assert.equal((corrected.match(/select \* from api\.refresh_verified_market_access_tiers/g)||[]).length,3)
})


test('HV002 adjudication tranche 3 pins source and preserves the scoped direct authority transition', () => {
  const file='20260923080000_authoritative_market_access_adjudication_tranche_3_20260923.sql'
  const bytes=fs.readFileSync(path.join(root,'supabase/migrations',file))
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'4559c38527b85c9e34280a065ec798f53b4a885c')
  const patch=contentPatches.find(p=>p.file===file)
  assert.ok(patch)
  const original=bytes.toString('utf8')
  assert.equal(original.split(patch.anchor).length,2)
  const corrected=original.replace(patch.anchor,()=>patch.replacement)
  assert.equal(corrected.replace(patch.replacement,()=>patch.anchor),original)
  for(const iso of ['GH','ZM','VU'])assert.ok(patch.replacement.includes("('"+iso+"','primary-evidence-"+iso.toLowerCase()+"-20260923')"))
  assert.match(patch.replacement,/e\.active is distinct from true/)
  assert.match(patch.replacement,/e\.parent_iso2 is null/)
  assert.doesNotMatch(patch.replacement,/delete from|drop index|disable row level security/i)
  assert.equal((corrected.match(/select \* from api\.refresh_verified_market_access_tiers/g)||[]).length,3)
})

test('Globe replay pins the projection and limits anonymous access to seven signal columns', async () => {
  const {planGlobeSignalAccess} = await import('../../scripts/prepare-production-faithful-migration-replay.mjs')
  const {readFileSync} = await import('node:fs')
  const file = '20260926230000_expose_legacy_tier_fields_on_api_countries.sql'
  const raw = readFileSync(new URL('../../supabase/migrations/'+file,import.meta.url))
  const plan = bytes => planGlobeSignalAccess({migrationFiles:[file],readFile:()=>bytes})
  assert.throws(()=>plan(Buffer.concat([raw,Buffer.from(' ')])),/source mismatch/)
  const [patch] = plan(raw)
  assert.equal(raw.toString().split(patch.anchor).length,2)
  assert.match(patch.replacement,/grant select \(id,headline,score,cat,country,country_iso2,created_at\) on api\.signals to anon;/)
  assert.match(patch.replacement,/relrowsecurity/)
  assert.match(patch.replacement,/security_invoker/)
  assert.doesNotMatch(patch.replacement,/grant select on api\.signals/i)
})
