import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ session: vi.fn(), fetch: vi.fn() }))
vi.mock('@/lib/auth/adminGuard', () => ({ getAdminReviewSession: mocks.session }))
vi.mock('@/lib/supabase/env', () => ({
  getSupabasePublicClientKey: () => 'fixture-public-key',
  resolveLockedSupabaseUrl: () => 'https://fixture.invalid',
  SUPABASE_DB_SCHEMA: 'api',
}))
import { POST } from '@/app/api/admin/snapshot-review/route'

const id = '20000000-0000-4000-8000-000000000020'
const decision = { action: 'decide', stagingId: id, expectedHash: 'a'.repeat(64),
  decision: 'accept_internal', reason: 'Reviewed the original evidence.' }
const request = (body: unknown = decision, origin = 'https://fixture.invalid') =>
  new NextRequest('https://fixture.invalid/api/admin/snapshot-review', {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })

describe('governed snapshot review API', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('fetch', mocks.fetch)
    mocks.session.mockResolvedValue({ ok: true, accessToken: 'fixture-user-jwt',
      auth: { user: { id }, roles: ['admin'] } })
    mocks.fetch.mockResolvedValue(Response.json({ status: 'recorded' }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('denies cross-origin requests before authentication or database access', async () => {
    expect((await POST(request(decision, 'https://other.invalid'))).status).toBe(403)
    expect(mocks.session).not.toHaveBeenCalled()
    expect(mocks.fetch).not.toHaveBeenCalled()
  })
  it('requires an authenticated admin', async () => {
    mocks.session.mockResolvedValueOnce({ ok: false, reason: 'missing_access_token' })
    expect((await POST(request())).status).toBe(401)
    mocks.session.mockResolvedValueOnce({ ok: true, accessToken: 'operator', auth: { roles: ['operator'] } })
    expect((await POST(request())).status).toBe(403)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })
  it.each([{ decision: 'publish' }, { reason: 'short' }, { expectedHash: 'wrong' }, { stagingId: 'not-uuid' }])(
    'rejects invalid input %j', async (change) => {
      expect((await POST(request({ ...decision, ...change }))).status).toBe(400)
      expect(mocks.fetch).not.toHaveBeenCalled()
    })
  it('forwards only the user JWT and allowlisted decision arguments', async () => {
    const res = await POST(request({ ...decision, reviewer_id: 'spoofed', workspace_id: 'spoofed', fn: 'arbitrary_rpc' }))
    expect(res.status).toBe(200)
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    const [url, options] = mocks.fetch.mock.calls[0]
    expect(url).toBe('https://fixture.invalid/rest/v1/rpc/hv_decide_snapshot_review')
    expect(options.headers.Authorization).toBe('Bearer fixture-user-jwt')
    expect(options.headers.apikey).toBe('fixture-public-key')
    expect(options.headers['Content-Profile']).toBe('api')
    expect(JSON.parse(options.body)).toEqual({ p_staging_id: id, p_expected_hash: decision.expectedHash,
      p_decision: 'accept_internal', p_reason: decision.reason })
  })
  it('reads the existing receipt through a fixed RPC', async () => {
    expect((await POST(request({ action: 'get', stagingId: id }))).status).toBe(200)
    expect(mocks.fetch.mock.calls[0][0]).toContain('/rpc/hv_get_snapshot_review_decision')
  })
  it('fails closed on revoked database authority and hides provider errors', async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ code: '42501', message: 'private detail' }, { status: 403 }))
    const res = await POST(request())
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'review_authority_required' })
  })
  it('forwards bounded accepted-evidence search using the same user identity', async () => {
    const res = await POST(request({ action: 'search_accepted', query: 'licensing', after: id, limit: 10,
      workspace_id: 'spoofed', actor: 'spoofed' }))
    expect(res.status).toBe(200)
    const [url, options] = mocks.fetch.mock.calls[0]
    expect(url).toBe('https://fixture.invalid/rest/v1/rpc/hv_search_accepted_snapshot_evidence')
    expect(options.headers.Authorization).toBe('Bearer fixture-user-jwt')
    expect(JSON.parse(options.body)).toEqual({ p_query: 'licensing', p_after: id, p_limit: 10 })
  })
  it.each([{ limit: 21 }, { limit: 0 }, { limit: 1.5 }, { after: 'bad' }, { query: 'a'.repeat(201) }])(
    'rejects invalid accepted evidence search %j', async (change) => {
      expect((await POST(request({ action: 'search_accepted', query: '', limit: 10, ...change }))).status).toBe(400)
      expect(mocks.fetch).not.toHaveBeenCalled()
    })
  it('reports conflict rather than silently overwriting a decision', async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ code: '55000' }, { status: 400 }))
    expect((await POST(request())).status).toBe(409)
  })
})
