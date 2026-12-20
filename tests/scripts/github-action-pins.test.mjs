import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const verifier = fileURLToPath(new URL('../../scripts/verify-github-action-pins.mjs', import.meta.url))
const approvedCheckout = '3d3c42e5aac5ba805825da76410c181273ba90b1'
const approvedSetupNode = '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce'
const retiredSetupNode = '820762786026740c76f36085b0efc47a31fe5020'

function verifyFixture(t, setupPin, checkoutPin = approvedCheckout) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-action-pin-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q'], { cwd: root })
  // Build the reference at runtime so the repository-wide inventory does not
  // mistake intentional rejected test fixtures for actual workflow references.
  const ref = (action, pin) => ['actions', action].join('/') + '@' + pin
  fs.writeFileSync(path.join(root, 'workflow.yml'), [
    'steps:',
    '  - uses: ' + ref('checkout', checkoutPin),
    '  - uses: ' + ref('setup-node', setupPin),
  ].join('\n'))
  execFileSync('git', ['add', 'workflow.yml'], { cwd: root })
  return spawnSync(process.execPath, [verifier], { cwd: root, encoding: 'utf8' })
}

test('the reviewed immutable v7.2.0 setup-node action passes', t => {
  const result = verifyFixture(t, approvedSetupNode)
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /GO: every tracked/)
})

test('the superseded, even though immutable, setup-node pin is rejected', t => {
  const result = verifyFixture(t, retiredSetupNode)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /1 unapproved/)
})

test('mutable action references and unrelated commit SHAs fail closed', t => {
  for (const [setup, checkout] of [['v7', approvedCheckout], ['a'.repeat(40), approvedCheckout], [approvedSetupNode, 'main']]) {
    const result = verifyFixture(t, setup, checkout)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /1 unapproved/)
  }
})
