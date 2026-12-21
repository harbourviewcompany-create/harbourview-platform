#!/usr/bin/env node

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadReleaseControl } from './migration-ledger-manifest.mjs'

const productionProject = 'zvxdgdkukjrrwamdpqrg'
const controls = new Map([
  ['supabase/release-controls/elite-digest-production-activation.json', {
    release: 'elite-digest-production-activation',
    protocol: 'elite-feedback-v1',
    preflight_sql: 'tests/sql/elite_digest_production_preflight_read_only.sql',
    postflight_sql: 'tests/sql/elite_digest_production_postflight_read_only.sql',
  }],
  ['supabase/release-controls/globe-client-error-observability-production-activation.json', {
    release: 'globe-client-error-observability-production-activation',
    protocol: 'zero-rows-v1',
    preflight_sql: 'tests/sql/globe_client_error_observability_preflight_read_only.sql',
    postflight_sql: 'tests/sql/globe_client_error_observability_postflight_read_only.sql',
  }],
])

function gitBlobSha(bytes) {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
}

// A production activation may never silently omit, substitute or switch the
// semantics of either reviewed assertion packet. Both are resolved before any
// remote access, and resolved again immediately before protected activation.
export function resolveReleaseAssertions({ repositoryRoot = process.cwd(), controlFile, projectRef }) {
  const expected = controls.get(controlFile)
  if (!expected) throw new Error('Unreviewed production release control path')
  if (projectRef !== productionProject) throw new Error('Production project identity mismatch')
  const root = fs.realpathSync(repositoryRoot)
  const readBoundFile = relative => {
    const absolute = path.join(root, relative)
    if (!fs.lstatSync(absolute).isFile() || fs.realpathSync(absolute) !== absolute) {
      throw new Error('Release control or packet is not an ordinary in-repository file')
    }
    return absolute
  }
  const control = loadReleaseControl(readBoundFile(controlFile))
  if (control.version !== 1 || control.release !== expected.release ||
      control.production_project_ref !== projectRef ||
      control.assertion_protocol !== expected.protocol) {
    throw new Error('Release control identity, project or assertion protocol mismatch')
  }
  for (const key of ['preflight_sql', 'postflight_sql']) {
    if (control[key] !== expected[key]) throw new Error('Missing or unreviewed release assertion packet: ' + key)
    const bytes = fs.readFileSync(readBoundFile(control[key]))
    if (gitBlobSha(bytes) !== control[key + '_git_blob_sha']) {
      throw new Error('Release assertion packet hash mismatch: ' + key)
    }
  }
  return { protocol: expected.protocol, preflight_sql: expected.preflight_sql, postflight_sql: expected.postflight_sql }
}

export function validatePacketOutput(protocol, stage, output) {
  if (!['preflight', 'postflight'].includes(stage) || typeof output !== 'string') {
    throw new Error('Invalid assertion packet stage or output')
  }
  if (protocol === 'zero-rows-v1') {
    if (output !== '') throw new Error('Release assertion packet returned failure rows')
    return null
  }
  if (protocol !== 'elite-feedback-v1') throw new Error('Unknown assertion packet protocol')

  const lines = output.split(/\r?\n/).filter(line => line !== '')
  const success = lines.filter(line => line.startsWith('HV_ELITE_PACKET_GO='))
  if (success.length !== 1 || success[0] !== `HV_ELITE_PACKET_GO=${stage}` ||
      lines.at(-1) !== success[0]) {
    throw new Error('Missing, invalid, duplicate or nonterminal Elite Digest success receipt')
  }
  const fingerprints = lines.filter(line => line.startsWith('HV_ELITE_FEEDBACK_FINGERPRINT='))
  const match = fingerprints.length === 1 &&
    /^HV_ELITE_FEEDBACK_FINGERPRINT=(0|[1-9]\d*):([0-9a-f]{64})$/.exec(fingerprints[0])
  if (!match) throw new Error('Missing, invalid or duplicate Elite Digest feedback fingerprint')
  return { count: match[1], digest: match[2] }
}

export function compareEliteFeedback(preflight, postflight) {
  const before = validatePacketOutput('elite-feedback-v1', 'preflight', preflight)
  const after = validatePacketOutput('elite-feedback-v1', 'postflight', postflight)
  if (before.count !== after.count || before.digest !== after.digest) {
    throw new Error('Elite Digest feedback count or content fingerprint changed; HOLD')
  }
}

function main([action, controlFile, projectRef, ...args]) {
  const resolved = resolveReleaseAssertions({ controlFile, projectRef })
  if (action === 'resolve' && args.length === 1) {
    const output = Object.entries(resolved).map(([key, value]) => `${key}=${value}\n`).join('')
    fs.appendFileSync(args[0], output)
  } else if (action === 'preflight' && args.length === 1) {
    validatePacketOutput(resolved.protocol, 'preflight', fs.readFileSync(args[0], 'utf8'))
  } else if (action === 'postflight' && args.length === 2) {
    const before = fs.readFileSync(args[0], 'utf8')
    const after = fs.readFileSync(args[1], 'utf8')
    if (resolved.protocol === 'elite-feedback-v1') compareEliteFeedback(before, after)
    else {
      validatePacketOutput(resolved.protocol, 'preflight', before)
      validatePacketOutput(resolved.protocol, 'postflight', after)
    }
  } else throw new Error('Invalid production assertion command or arguments')
  console.log('Reviewed release assertion ' + action + ' contract verified.')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { main(process.argv.slice(2)) } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
