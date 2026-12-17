// Isolated replay diagnostics: never print raw PostgreSQL errors, DETAIL, HINT,
// context, SQL text, row values, URLs or credentials. Only fixed error classes
// and bounded SQL identifiers corroborated by the prepared migration text.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const header = /^psql:\/tmp\/hv-replay-step\.sql:(\d{1,7}): (?:ERROR|FATAL):\s+([0-9A-Z]{5}):?\s*(.*)$/
const identifier = /^[a-z_][a-z0-9_]{0,62}(?:\.[a-z_][a-z0-9_]{0,62})?$/
const patterns = [
  ['P0001', /^Expected at least 55 provenance-backed regulator jurisdictions, found (\d{1,6})$/, 'regulator_evidence_coverage_shortfall'],
  ['P0001', /^Expected 32 canonical depth dimensions, found (\d{1,6})$/, 'regulator_dimension_contract_mismatch'],
  ['P0001', /^Found (\d{1,6}) regulator evidence rows without complete source provenance$/, 'regulator_evidence_provenance_failure'],
  ['23505', /^duplicate key value violates unique constraint "[^"]+"$/, 'unique_violation'],
  ['23503', /^(?:insert or update on table|update or delete on table) "([^"]+)" violates foreign key constraint "[^"]+"(?: on table "[^"]+")?$/, 'foreign_key_violation'],
  ['23514', /^new row for relation "([^"]+)" violates check constraint "[^"]+"$/, 'check_constraint_violation'],
  ['42P10', /^there is no unique or exclusion constraint matching the ON CONFLICT specification$/, 'missing_conflict_arbiter'],
  ['42P01', /^relation "([^"]+)" does not exist$/, 'missing_relation'],
  ['42P01', /^missing FROM-clause entry for table "([^"]+)"$/, 'missing_from_scope'],
  ['42P01', /^invalid reference to FROM-clause entry for table "([^"]+)"$/, 'invalid_from_scope'],
  ['42703', /^column "([^"]+)" does not exist$/, 'missing_column'],
  ['42703', /^column ([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?) does not exist$/, 'missing_column'],
  ['42P16', /^cannot drop columns from view$/, 'view_column_transition'],
]

function corroborated(name, sql) {
  if (!identifier.test(name)) return false
  return name.split('.').every(part => new RegExp('(?:^|[^a-zA-Z0-9_])' + part + '(?:$|[^a-zA-Z0-9_])').test(sql))
}

function diagnose(log, sql) {
  const results = []
  for (const line of log.split(/\r?\n/)) {
    const match = header.exec(line)
    if (!match) continue
    const [, lineNo, state, message] = match
    const result = { line: Number(lineNo), sqlstate: state, kind: 'unclassified' }
    for (const [code, pattern, kind] of patterns) {
      if (code !== state) continue
      const detail = pattern.exec(message)
      if (!detail) continue
      result.kind = kind
      if (code==='P0001' && kind.startsWith('regulator_')) {
        // Numeric-only outputs are permitted solely when the fixed exception
        // text and original assertion are corroborated by the prepared source.
        const requiredText={
          regulator_evidence_coverage_shortfall:'Expected at least 55 provenance-backed regulator jurisdictions, found %',
          regulator_dimension_contract_mismatch:'Expected 32 canonical depth dimensions, found %',
          regulator_evidence_provenance_failure:'Found % regulator evidence rows without complete source provenance',
        }[kind]
        if(sql.includes(requiredText)) result.observedCount=Number(detail[1])
        else result.kind='unclassified'
      } else if (detail[1] && corroborated(detail[1], sql)) result.identifier = detail[1]
      break
    }
    results.push(result)
  }
  return results
}

function selfTest() {
  const sql = 'select c.display_name from public.countries c join public.jurisdiction_data_depth_evidence e on true;'
  const prefix = 'psql:/tmp/hv-replay-step.sql:263: ERROR:  '
  assert.deepEqual(diagnose(prefix + '42P01:  relation "public.jurisdiction_data_depth_evidence" does not exist', sql),
    [{ line: 263, sqlstate: '42P01', kind: 'missing_relation', identifier: 'public.jurisdiction_data_depth_evidence' }])
  assert.deepEqual(diagnose(prefix + '42703:  column c.display_name does not exist', sql),
    [{ line: 263, sqlstate: '42703', kind: 'missing_column', identifier: 'c.display_name' }])
  assert.deepEqual(diagnose(prefix + '42P01:  missing FROM-clause entry for table "c"', sql),
    [{ line: 263, sqlstate: '42P01', kind: 'missing_from_scope', identifier: 'c' }])
  assert.deepEqual(diagnose(prefix + '23514:  new row for relation "countries" violates check constraint "internal_constraint"', sql),
    [{ line: 263, sqlstate: '23514', kind: 'check_constraint_violation', identifier: 'countries' }])
  assert.deepEqual(diagnose(prefix + '42P10:  there is no unique or exclusion constraint matching the ON CONFLICT specification', sql),
    [{ line: 263, sqlstate: '42P10', kind: 'missing_conflict_arbiter' }])
  assert.deepEqual(diagnose(prefix + '23503:  insert or update on table "countries" violates foreign key constraint "private_constraint"', sql),
    [{ line: 263, sqlstate: '23503', kind: 'foreign_key_violation', identifier: 'countries' }])
  assert.deepEqual(diagnose(prefix + '23505:  duplicate key value violates unique constraint "private_constraint"', sql),
    [{ line: 263, sqlstate: '23505', kind: 'unique_violation' }])
  assert.deepEqual(diagnose(prefix+'P0001:  Expected at least 55 provenance-backed regulator jurisdictions, found 0',"raise exception 'Expected at least 55 provenance-backed regulator jurisdictions, found %', v_regulator;"),
    [{line:263,sqlstate:'P0001',kind:'regulator_evidence_coverage_shortfall',observedCount:0}])
  assert.deepEqual(diagnose(prefix+'P0001:  Expected at least 55 provenance-backed regulator jurisdictions, found 42',sql),
    [{line:263,sqlstate:'P0001',kind:'unclassified'}])
  const unsafe = [
    prefix + '42P01:  relation "private_unreferenced_token" does not exist',
    prefix + '42P01:  relation "https://private.invalid/password" does not exist',
    prefix + '23514:  arbitrary secret or failing row',
    'DETAIL:  private row content',
    'CONTEXT:  raw SQL secret',
  ].join('\n')
  const result = JSON.stringify(diagnose(unsafe, sql))
  for (const word of ['private_unreferenced_token', 'private.invalid', 'password', 'secret', 'row content']) assert.ok(!result.includes(word))
  assert.equal(diagnose('NOTICE: unexpected output', sql).length, 0)
  console.log('REPLAY_FAILURE_DIAGNOSTICS_SELF_TEST=PASS')
}

if (process.argv[2] === '--self-test') {
  selfTest()
} else {
  const [logPath, sqlPath] = process.argv.slice(2)
  if (!logPath || !sqlPath) throw new Error('Expected isolated log and prepared SQL paths')
  const sql = readFileSync(sqlPath)
  const log = readFileSync(logPath, 'utf8')
  const diagnostics = diagnose(log, sql.toString('utf8'))
  console.log('REPLAY_PREPARED_SQL_SHA256=' + createHash('sha256').update(sql).digest('hex'))
  if (!diagnostics.length) console.log('REPLAY_FAILURE_DIAGNOSTIC=unavailable')
  for (const item of diagnostics) console.log('REPLAY_FAILURE_DIAGNOSTIC=' + JSON.stringify(item))
}
