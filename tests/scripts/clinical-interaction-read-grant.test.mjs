import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { assertPublishedInteractionRead } from '../../scripts/clinical-corpus-interaction-contract.mjs'

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const draft = 'supabase/migrations_pending_review/clinical_interaction_service_role_read.sql'
const regression = 'tests/sql/clinical_interaction_service_role_read_regression.sql'
const workflow = read('.github/workflows/clinical-corpus-depth-release-verify.yml')

test('pending Clinical correction contains exactly one explicit read-only ACL grant', () => {
  const sql = read(draft).replace(/--[^\n]*/g, '').trim().replace(/\s+/g, ' ')
  assert.equal(sql, 'grant select on table public.clinical_medication_interactions to service_role;')
})

test('the production activation workflow does not consume the pending grant', () => {
  assert.ok(!read('.github/workflows/supabase-migrate.yml').includes(draft))
})

test('the isolated replay runs the actual draft after local reset and before REST proof', () => {
  const reset = workflow.indexOf('supabase db reset --local --no-seed')
  const guard = workflow.indexOf('Clinical ACL rehearsal requires the isolated local Supabase database')
  const native = workflow.indexOf('-f ' + regression)
  const grant = workflow.indexOf('-f ' + draft)
  const rest = workflow.indexOf('run: node scripts/clinical-corpus-depth-release-verify.mjs')
  assert.ok(reset >= 0 && reset < guard && guard < native && native < grant && grant < rest)
  assert.match(workflow, /url\.port !== "54322"/)
  assert.match(workflow, /url\.search \|\| url\.hash/)
  assert.ok(!workflow.includes('supabase db push'))
})

test('native negative control tests direct and invoker access, RLS, ACL equivalence and rollback', () => {
  const sql = read(regression)
  assert.match(sql, /revoke select on table public\.clinical_medication_interactions from service_role/)
  assert.match(sql, /security_invoker = true/)
  assert.equal((sql.match(/exception when insufficient_privilege/g) || []).length, 2)
  assert.equal(sql.split('\\ir ../../' + draft).length - 1, 2)
  assert.match(sql, /unexpected role privilege change/)
  assert.match(sql, /grant changed Clinical interaction records/)
  for (const role of ['anon', 'authenticated', 'service_role']) {
    assert.match(sql, new RegExp('set local role ' + role + ';'))
  }
  assert.match(sql, /rollback;\s*\\echo HV_CLINICAL_INTERACTION_ROLE_REGRESSION_PASS/)
})

const publishedA = { id: 'a', review_status: 'published' }
const publishedB = { id: 'b', review_status: 'published' }
const staged = { id: 'c', review_status: 'under-review' }
const retired = { id: 'd', review_status: 'retired' }
const corpus = [publishedA, publishedB, staged, retired]

test('REST equivalence permits the exact published set in any order', () => {
  assert.doesNotThrow(() => assertPublishedInteractionRead(corpus, [publishedB, publishedA]))
})

for (const [label, rows] of [
  ['omission', [publishedA]],
  ['duplicate', [publishedA, publishedA]],
  ['staged row substitution', [publishedA, staged]],
  ['retired row substitution', [publishedA, retired]],
  ['unexpected row identity', [publishedA, { id: 'x', review_status: 'published' }]],
  ['incorrect state', [publishedA, { ...publishedB, review_status: 'under-review' }]],
]) {
  test('REST equivalence rejects ' + label, () => {
    assert.throws(() => assertPublishedInteractionRead(corpus, rows), /differs from the published corpus/)
  })
}
