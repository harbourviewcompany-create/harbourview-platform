import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.createClient }))
vi.mock('@/lib/supabase/env', () => ({ SUPABASE_DB_SCHEMA: 'api' }))

import { GET } from '@/app/api/admin/intelligence-health/route'

type Row = { id: string; iso: string | null }
type Result = { count: number | null; data: unknown; error: { message: string } | null }
const response = (data: unknown = null, count: number | null = null): Result => ({ data, count, error: null })
const failure = (): Result => ({ data: null, count: null, error: { message: 'private fixture database error' } })

function setup(options: { rows?: Row[]; failedTable?: string; nullCount?: boolean; pageFailure?: boolean; duplicatePage?: boolean; scheduleFailure?: boolean; integrity?: unknown; integrityFailure?: boolean } = {}) {
  const rows = options.rows ?? []
  const offsets: number[] = []
  const from = vi.fn((table: string) => {
    let selected = ''
    let head = false
    let offset = 0
    let end = 0
    const filters: Array<[string, unknown]> = []
    const q = {
      select: (columns: string, params?: { head?: boolean }) => { selected = columns; head = params?.head ?? false; return q },
      eq: (column: string, value: unknown) => { filters.push([column, value]); return q },
      lt: () => q, gt: () => q, gte: () => q, not: () => q, order: () => q, limit: () => q,
      is: (column: string, value: unknown) => { filters.push([column, value]); return q },
      range: (start: number, finish: number) => { offset = start; end = finish; offsets.push(start); return q },
      then: (resolve: (value: Result) => unknown) => {
        if (table === options.failedTable) return Promise.resolve(resolve(failure()))
        if (selected === 'id, iso') {
          if (options.pageFailure && offset > 0) return Promise.resolve(resolve(failure()))
          const slice = options.duplicatePage && offset > 0 ? rows.slice(0, end - offset + 1) : rows.slice(offset, end + 1)
          return Promise.resolve(resolve(response(slice, rows.length)))
        }
        if (selected === 'next_crawl_at, network_status' && options.scheduleFailure) return Promise.resolve(resolve(failure()))
        if (head) {
          const isPendingCapture = filters.some(([column, value]) => column === 'processing_status' && value === 'pending')
          const failedPromoted = filters.some(([column, value]) => column === 'fetch_status' && value === 'extract_failed') && filters.some(([column, value]) => column === 'processing_status' && value === 'promoted')
          const successNullText = filters.some(([column, value]) => column === 'fetch_status' && value === 'success') && filters.some(([column, value]) => column === 'captured_text' && value === null)
          return Promise.resolve(resolve(response(null, options.nullCount && table === 'ia_signals' ? null : isPendingCapture ? 4 : failedPromoted ? 3 : successNullText ? 2 : 0)))
        }
        return Promise.resolve(resolve(response([])))
      },
    }
    return q
  })
  const rpc = vi.fn().mockResolvedValue(response({
    ok: true, status: 'healthy', checked_at: '2026-12-05T00:00:00Z',
    metrics: { newest_promoted_at: null, feed_age_hours: null, last_digest_date: null, digest_age_days: null, unclassified_14d: 0, reviewed_7d: 0, negative_feedback_7d: 0 }, alerts: [],
  }))
  const integrityRpc = vi.fn().mockResolvedValue(options.integrityFailure ? failure() : response(options.integrity === undefined ? {
    checked_at: '2026-12-05T00:00:00Z', status: 'unknown', completed_jobs: 0,
    completed_without_current_row: 0, distinct_artifacts_missing_current_row: 0,
  } : options.integrity))
  const schema = vi.fn((name: string) => {
    expect(name).toBe('api')
    return { rpc: integrityRpc }
  })
  mocks.createClient.mockReturnValue({ from, rpc, schema })
  return { offsets, integrityRpc, schema }
}

const request = (authorized = true) => new Request('https://fixture.invalid/api/admin/intelligence-health', {
  headers: authorized ? { authorization: 'Bearer fixture-secret' } : {},
})

describe('intelligence health measurement integrity', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('CRON_SECRET', 'fixture-secret')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'fixture-only')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('requires authorization before database access', async () => {
    expect((await GET(request(false))).status).toBe(401)
    expect(mocks.createClient).not.toHaveBeenCalled()
  })
  it('preserves measured zeroes and separately exposes capture backlog', async () => {
    setup()
    const res = await GET(request())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.sources.total).toBe(0)
    expect(body.sources.jurisdictions_covered).toBe(0)
    expect(body.snapshot_backlog.pending_capture_processing).toBe(4)
    expect(body.snapshot_backlog.pending_extraction).toBe(0)
  })
  it('reports capture inactivity and conflicting states without claiming evidence validity', async () => {
    setup()
    const res = await GET(request())
    expect(res.status).toBe(200)
    expect((await res.json()).snapshot_quality).toEqual({
      captures_30d: 0, capture_activity: 'no_captures_30d',
      extraction_failed_and_promoted: 3, success_with_null_text: 2,
    })
  })
  it('does not report database errors as successful zero metrics', async () => {
    setup({ failedTable: 'ia_signals' })
    const res = await GET(request())
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.failed_metrics).toContain('signals_7d')
    expect(JSON.stringify(body)).not.toContain('private fixture database error')
  })
  it('rejects absent exact counts', async () => {
    setup({ nullCount: true })
    expect((await GET(request())).status).toBe(503)
  })
  const rows: Row[] = Array.from({ length: 1201 }, (_, i) => ({ id: String(i), iso: i < 1000 ? 'CA' : 'DE' }))
  it('counts jurisdictions beyond the first thousand records', async () => {
    const { offsets } = setup({ rows })
    const res = await GET(request())
    expect(res.status).toBe(200)
    expect((await res.json()).sources.jurisdictions_covered).toBe(2)
    expect(offsets).toEqual([0, 500, 1000])
  })
  it.each([{ pageFailure: true }, { duplicatePage: true }])('rejects incomplete coverage %j', async (options) => {
    setup({ rows, ...options })
    const res = await GET(request())
    expect(res.status).toBe(503)
    expect((await res.json()).error).toBe('source_coverage_unavailable')
  })
  it('reports actual missing embedding rows without leaking private data', async () => {
    const { integrityRpc } = setup({ integrity: { checked_at: '2026-12-05T00:00:00Z', status: 'critical',
      completed_jobs: 5, completed_without_current_row: 3, distinct_artifacts_missing_current_row: 2, private_field: 'must-not-leak' } })
    const res = await GET(request())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.embedding_integrity).toMatchObject({ status: 'critical', completed_jobs: 5, completed_without_current_row: 3, distinct_artifacts_missing_current_row: 2 })
    expect(JSON.stringify(body)).not.toContain('must-not-leak')
    expect(integrityRpc).toHaveBeenCalledWith('hv_artifact_embedding_integrity_v2')
  })
  it.each([null, {}, { checked_at: 'invalid', status: 'critical', completed_jobs: 5, completed_without_current_row: 3, distinct_artifacts_missing_current_row: 2 },
    { checked_at: '2026-12-05T00:00:00Z', status: 'healthy', completed_jobs: 5, completed_without_current_row: 3, distinct_artifacts_missing_current_row: 2 },
    { checked_at: '2026-12-05T00:00:00Z', status: 'critical', completed_jobs: 1, completed_without_current_row: 2, distinct_artifacts_missing_current_row: 1 }])('rejects invalid embedding observations %j', async (integrity) => {
    setup({ integrity })
    const res = await GET(request())
    expect(res.status).toBe(503)
    expect((await res.json()).error).toBe('embedding_integrity_unavailable')
  })
  it('returns unknown when embedding measurement fails', async () => {
    setup({ integrityFailure: true })
    const res = await GET(request())
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ ok: false, status: 'unknown', error: 'embedding_integrity_unavailable' })
  })
  it('rejects unavailable schedule data', async () => {
    setup({ scheduleFailure: true })
    expect((await GET(request())).status).toBe(503)
  })
})
