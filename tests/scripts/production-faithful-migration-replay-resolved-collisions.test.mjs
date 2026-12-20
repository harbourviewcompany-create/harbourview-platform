import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import test from 'node:test'
import {
  planReplayVersionCollisionRenames,
  planReplayZeroStateSkips,
  runReplayPreparation,
} from '../../scripts/prepare-production-faithful-migration-replay.mjs'

const root = process.cwd()
const migrationFiles = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((file) => file.endsWith('.sql'))

const australiaSource = '20260813010000_extend_supply_catalog_equipment_to_australia.sql'
const australiaSibling = '20260813010000_baseline_capture_pipeline_task_queue.sql'
const australiaResolved = '20260813010001_extend_supply_catalog_equipment_to_australia.sql'
const australiaBoundary = '20260813020000_baseline_capture_reporting_and_triggers.sql'

const heatmapSource = '20260820120000_heatmap_conflict_freeze_seed.sql'
const clinicalSibling = '20260820120000_clinical_pilot_local_authorities_au_gb_br.sql'
const heatmapBoundary = '20260820130000_hv_pipeline_optimization.sql'

test('replay preparation resolves every current duplicate migration version', () => {
  assert.equal(migrationFiles.includes(australiaSource), false)
  assert.equal(migrationFiles.includes(australiaResolved), true)
  assert.equal(migrationFiles.includes(clinicalSibling), false)

  const skips = new Set(planReplayZeroStateSkips({ migrationFiles }))
  const renames = planReplayVersionCollisionRenames({ migrationFiles })
  const renameBySource = new Map(renames.map((item) => [item.source, item.destination]))
  const preparedFiles = migrationFiles
    .filter((file) => !skips.has(file))
    .map((file) => renameBySource.get(file) ?? file)

  const byVersion = new Map()
  for (const file of preparedFiles) {
    const version = file.slice(0, 14)
    const files = byVersion.get(version) ?? []
    files.push(file)
    byVersion.set(version, files)
  }

  const unresolved = [...byVersion.entries()].filter(([, files]) => files.length > 1)
  assert.deepEqual(unresolved, [])
  assert.ok(skips.has('20260923060000_primary_om_law67_2026_enrichment.sql'))
  assert.ok(renames.some((item) => item.source === '20260925060000_primary_kg_law69_2024_enrichment.sql'))
})

// Body assertions inherited from the superseded
// 'replay disambiguates independent duplicate-version migrations without
// dropping any body' test in production-faithful-migration-replay.test.mjs.
// That test compared the PLANNED rename list against the raw constant, which
// stopped being true once #1623 resolved both collisions in the repository
// itself, so it was removed. Its point — that resolving the collisions moved
// no SQL and lost no body — is still worth asserting, against the files that
// exist after the resolution.
test('resolving the collisions preserved every migration body', () => {
  const read = (file) => fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')

  // Renamed R100 by #1623 (byte-identical move from ...010000 to ...010001).
  const australia = read(australiaResolved)
  assert.match(australia, /update public\.listings/i)
  assert.match(australia, /repository-only pending/i)

  // The sibling that forced the rename is untouched and still creates both tables.
  const sibling = read(australiaSibling)
  assert.match(sibling, /create table public\.pipeline_tasks/i)
  assert.match(sibling, /create table public\.dead_letter_tasks/i)

  // The heatmap seed kept its version; its colliding partner was withdrawn.
  const heatmap = read(heatmapSource)
  assert.match(heatmap, /create or replace function public\.roll_up_market_access_status/i)
  assert.match(heatmap, /rejected_conflict/i)
})

test('historical duplicate-version replay rules still activate only for the exact old collisions', () => {
  assert.deepEqual(
    planReplayVersionCollisionRenames({
      migrationFiles: [australiaSource, australiaSibling, australiaBoundary],
    }),
    [
      {
        source: australiaSource,
        sibling: australiaSibling,
        destination: '20260813010001_replay_extend_supply_catalog_equipment_to_australia.sql',
        before: australiaBoundary,
      },
    ],
  )

  assert.deepEqual(
    planReplayVersionCollisionRenames({
      migrationFiles: [heatmapSource, clinicalSibling, heatmapBoundary],
    }),
    [
      {
        source: heatmapSource,
        sibling: clinicalSibling,
        destination: '20260820120001_replay_heatmap_conflict_freeze_seed.sql',
        before: heatmapBoundary,
      },
    ],
  )
})

const canonicalDepthFile = '20260922101715_drop_view_if_exists_public_v_jurisdiction_data_d.sql'
const archiveDepthFile = '20260922101715_jurisdiction_data_depth_subnational_source_alignment_v2.sql'
const replayDepthFile = '20260922101715_replay_jurisdiction_data_depth_subnational_source_alignment_v2.sql'

function withReplayWorkspace(t) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-replay-'))
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }))
  for (const dir of ['migrations', 'release-controls']) {
    fs.cpSync(path.join(root, 'supabase', dir), path.join(workspace, 'supabase', dir), { recursive: true })
  }
  return workspace
}

test('actual replay preparation keeps one ledger entry for the already-restored historical depth migration', (t) => {
  const workspace = withReplayWorkspace(t)
  const directory = path.join(workspace, 'supabase/migrations')
  const canonical = path.join(directory, canonicalDepthFile)
  const original = fs.readFileSync(canonical)
  const plan = runReplayPreparation({ repositoryRoot: workspace, apply: true })
  const files = fs.readdirSync(directory).filter(file => file.endsWith('.sql'))
  const versions = files.map(file => file.slice(0, 14))
  assert.equal(new Set(versions).size, versions.length)
  assert.deepEqual(files.filter(file => file.startsWith('20260922101715_')), [canonicalDepthFile])
  assert.deepEqual(fs.readFileSync(canonical), original)
  assert.ok(!plan.syntheticFoundations.some(item => item.destination === replayDepthFile))
})

test('the same pinned historical migration is still materialized on a branch lacking the canonical copy', (t) => {
  const workspace = withReplayWorkspace(t)
  const directory = path.join(workspace, 'supabase/migrations')
  fs.unlinkSync(path.join(directory, canonicalDepthFile))
  const archive = fs.readFileSync(path.join(workspace, 'supabase/release-controls/recovered-migration-sources', archiveDepthFile))
  runReplayPreparation({ repositoryRoot: workspace, apply: true })
  assert.deepEqual(fs.readFileSync(path.join(directory, replayDepthFile)), archive)
})

test('a changed canonical depth migration fails closed before the workspace is modified', (t) => {
  const workspace = withReplayWorkspace(t)
  const directory = path.join(workspace, 'supabase/migrations')
  const file = path.join(directory, canonicalDepthFile)
  fs.appendFileSync(file, '\nselect 123;\n')
  const before = fs.readdirSync(directory)
  assert.throws(() => runReplayPreparation({ repositoryRoot: workspace, apply: true }), /depth migration.*hash mismatch/i)
  assert.deepEqual(fs.readdirSync(directory), before)
})

test('an unreviewed version collision fails in both dry-run and apply before modifications', (t) => {
  const workspace = withReplayWorkspace(t)
  const directory = path.join(workspace, 'supabase/migrations')
  fs.writeFileSync(path.join(directory, '20260922101715_unreviewed.sql'), 'select 1;')
  const before = fs.readdirSync(directory)
  for (const apply of [false, true]) {
    assert.throws(() => runReplayPreparation({ repositoryRoot: workspace, apply }), /Unresolved replay version collision/)
    assert.deepEqual(fs.readdirSync(directory), before)
  }
})

test('a modified archive is rejected even while a canonical copy exists', (t) => {
  const workspace = withReplayWorkspace(t)
  const directory = path.join(workspace, 'supabase/migrations')
  const archive = path.join(workspace, 'supabase/release-controls/recovered-migration-sources', archiveDepthFile)
  fs.appendFileSync(archive, '\nselect 123;\n')
  const before = fs.readdirSync(directory)
  assert.throws(() => runReplayPreparation({ repositoryRoot: workspace, apply: true }), /depth migration archive hash mismatch/i)
  assert.deepEqual(fs.readdirSync(directory), before)
})

test('canonical and archival SQL bodies match byte-for-byte after their four provenance header lines', () => {
  const canonical = fs.readFileSync(path.join(root, 'supabase/migrations', canonicalDepthFile), 'utf8')
  const archived = fs.readFileSync(path.join(root, 'supabase/release-controls/recovered-migration-sources', archiveDepthFile), 'utf8')
  assert.equal(canonical.split('\n').slice(4).join('\n'), archived.split('\n').slice(4).join('\n'))
})
