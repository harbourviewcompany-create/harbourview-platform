import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { resolveReleaseAssertions, validatePacketOutput, compareEliteFeedback } from '../../scripts/production-release-assertions.mjs'

const projectRef = 'zvxdgdkukjrrwamdpqrg'
const elite = 'supabase/release-controls/elite-digest-production-activation.json'
const globe = 'supabase/release-controls/globe-client-error-observability-production-activation.json'
const digest = 'a'.repeat(64)
const elitePacket = (stage, count = '17', hash = digest) =>
  `diagnostic evidence\nHV_ELITE_FEEDBACK_FINGERPRINT=${count}:${hash}\nHV_ELITE_PACKET_GO=${stage}\n`

function fixture(t, controlFile) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-packet-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const dir of ['supabase/release-controls', 'tests/sql']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true })
  }
  const control = JSON.parse(fs.readFileSync(controlFile, 'utf8'))
  fs.writeFileSync(path.join(root, controlFile), JSON.stringify(control))
  for (const key of ['preflight_sql', 'postflight_sql']) {
    if (control[key]) fs.copyFileSync(control[key], path.join(root, control[key]))
  }
  return { root, control, write: () => fs.writeFileSync(path.join(root, controlFile), JSON.stringify(control)) }
}

test('both supported production controls resolve exact, mandatory, content-bound packet pairs', () => {
  const e = resolveReleaseAssertions({ controlFile: elite, projectRef })
  const g = resolveReleaseAssertions({ controlFile: globe, projectRef })
  assert.equal(e.protocol, 'elite-feedback-v1')
  assert.equal(g.protocol, 'zero-rows-v1')
  assert.match(e.preflight_sql, /elite_digest_production_preflight_read_only.sql$/)
  assert.match(e.postflight_sql, /elite_digest_production_postflight_read_only.sql$/)
  assert.equal(g.preflight_sql, 'tests/sql/globe_client_error_observability_preflight_read_only.sql')
})

test('absent, changed or cross-release packet declarations fail closed', t => {
  const f = fixture(t, elite)
  const original = { ...f.control }
  const resolve = () => resolveReleaseAssertions({ repositoryRoot: f.root, controlFile: elite, projectRef })
  assert.doesNotThrow(resolve)
  for (const [field, value] of [['preflight_sql', undefined], ['postflight_sql', undefined], ['preflight_sql', '../private.sql'], ['postflight_sql', 'tests/sql/globe_client_error_observability_postflight_read_only.sql'], ['assertion_protocol', 'zero-rows-v1'], ['production_project_ref', 'other-project'], ['preflight_sql_git_blob_sha', '0'.repeat(40)]]) {
    Object.assign(f.control, original)
    if (value === undefined) delete f.control[field]
    else f.control[field] = value
    f.write()
    assert.throws(resolve, /release|packet|project|hash/i)
  }
  Object.assign(f.control, original)
  f.write()
  fs.appendFileSync(path.join(f.root, original.preflight_sql), '\nselect 1;\n')
  assert.throws(resolve, /hash mismatch/i)
})

test('unknown release or project and traversal paths are rejected', () => {
  assert.throws(() => resolveReleaseAssertions({ controlFile: elite, projectRef: 'wrong' }), /project/i)
  assert.throws(() => resolveReleaseAssertions({ controlFile: 'supabase/release-controls/../x.json', projectRef }), /release/i)
})

test('Elite evidence must have a unique successful terminal receipt and one valid fingerprint', () => {
  for (const stage of ['preflight', 'postflight']) {
    assert.deepEqual(validatePacketOutput('elite-feedback-v1', stage, elitePacket(stage)), { count: '17', digest })
    for (const invalid of ['', 'diagnostics only\n', elitePacket(stage).replace('HV_ELITE_PACKET_GO=', 'WRONG='), elitePacket(stage) + 'HV_ELITE_PACKET_GO=' + stage + '\n', elitePacket(stage).replace(digest, 'nope'), elitePacket(stage) + 'HV_ELITE_FEEDBACK_FINGERPRINT=17:' + digest, elitePacket(stage) + 'unexpected\n', elitePacket(stage === 'preflight' ? 'postflight' : 'preflight')]) {
      assert.throws(() => validatePacketOutput('elite-feedback-v1', stage, invalid), /receipt|fingerprint|packet/i)
    }
  }
})

test('Globe zero-row protocol rejects any failure output and does not accept Elite receipts', () => {
  for (const stage of ['preflight', 'postflight']) {
    assert.equal(validatePacketOutput('zero-rows-v1', stage, ''), null)
    assert.throws(() => validatePacketOutput('zero-rows-v1', stage, 'missing_boundary_constraint\n'), /failure rows/i)
    assert.throws(() => validatePacketOutput('zero-rows-v1', stage, elitePacket(stage)), /failure rows/i)
  }
})

test('feedback preservation requires exact count and digest after both packet gates pass', () => {
  assert.doesNotThrow(() => compareEliteFeedback(elitePacket('preflight'), elitePacket('postflight')))
  assert.throws(() => compareEliteFeedback(elitePacket('preflight'), elitePacket('postflight', '18')), /feedback.*changed/i)
  assert.throws(() => compareEliteFeedback(elitePacket('preflight'), elitePacket('postflight', '17', 'b'.repeat(64))), /feedback.*changed/i)
  assert.throws(() => compareEliteFeedback(elitePacket('preflight'), 'diagnostic evidence\n'), /receipt|fingerprint/i)
})

test('workflow-facing CLI resolves both paths and fails nonzero on corrupt or changed receipts', t => {
  const f = fixture(t, elite)
  const script = fileURLToPath(new URL('../../scripts/production-release-assertions.mjs', import.meta.url))
  const run = (action, ...args) => spawnSync(process.execPath, [script, action, elite, projectRef, ...args], { cwd: f.root, encoding: 'utf8' })
  const output = path.join(f.root, 'outputs')
  const before = path.join(f.root, 'before.txt')
  const after = path.join(f.root, 'after.txt')
  assert.equal(run('resolve', output).status, 0)
  assert.match(fs.readFileSync(output, 'utf8'), /preflight_sql=tests\/sql\/elite_digest_production_preflight_read_only.sql/)
  fs.writeFileSync(before, elitePacket('preflight'))
  fs.writeFileSync(after, elitePacket('postflight'))
  assert.equal(run('preflight', before).status, 0)
  assert.equal(run('postflight', before, after).status, 0)
  fs.writeFileSync(after, elitePacket('postflight', '17', 'b'.repeat(64)))
  assert.equal(run('postflight', before, after).status, 1)
  fs.writeFileSync(before, 'incomplete SQL report\n')
  assert.equal(run('preflight', before).status, 1)
  delete f.control.postflight_sql
  f.write()
  assert.equal(run('resolve', output).status, 1)
})

test('even matching packet bytes are not accepted through a symbolic link', t => {
  const f = fixture(t, globe)
  const packet = path.join(f.root, f.control.preflight_sql)
  fs.renameSync(packet, packet + '.real')
  fs.symlinkSync(packet + '.real', packet)
  assert.throws(() => resolveReleaseAssertions({ repositoryRoot: f.root, controlFile: globe, projectRef }), /ordinary in-repository file/)
})
