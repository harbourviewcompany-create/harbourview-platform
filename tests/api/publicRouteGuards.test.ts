import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/admin-auth', () => ({
  getAdminAuthCheck: vi.fn(async () => ({ ok: false, reason: 'missing_access_token' })),
}))
const queryFullGraph = vi.fn()
vi.mock('@/lib/intelligence/graphQueries', () => ({
  queryFullGraph,
  queryEntityNeighborhood: vi.fn(),
  queryByLabel: vi.fn(),
  queryByType: vi.fn(),
  queryByMarket: vi.fn(),
}))

describe('GET /api/intelligence/graph', () => {
  it('rejects anonymous callers without reading the graph', async () => {
    const { GET } = await import('@/app/api/intelligence/graph/route')
    const response = await GET(new NextRequest('http://localhost/api/intelligence/graph'))
    expect(response.status).toBe(401)
    expect(queryFullGraph).not.toHaveBeenCalled()
  })
})

const { rateLimit, createRecord, persistRecord, persistEvent } = vi.hoisted(() => ({
  rateLimit: vi.fn(),
  createRecord: vi.fn(),
  persistRecord: vi.fn(),
  persistEvent: vi.fn(),
}))
vi.mock('@/lib/network/rateLimit', () => ({
  enforceRateLimit: rateLimit,
  getClientIp: () => '192.0.2.1',
}))
vi.mock('@/lib/introduction-routing/geneticsExecution', () => ({
  createGeneticsRoutingRecord: createRecord,
}))
vi.mock('@/lib/introduction-routing/geneticsStorage', () => ({
  persistGeneticsRoutingRecord: persistRecord,
  persistGeneticsRoutingEvent: persistEvent,
}))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})

describe('public write route guards', () => {
  it.each([
    ['/api/corridors/submit', () => import('@/app/api/corridors/submit/route')],
    ['/api/genetics-routing/requests', () => import('@/app/api/genetics-routing/requests/route')],
    ['/api/orientation-feedback', () => import('@/app/api/orientation-feedback/route')],
  ] as const)('rejects rate-limited requests to %s before reading the body', async (path, load) => {
    rateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 42 })
    const { POST } = await load()
    const req = new NextRequest('http://localhost' + path, { method: 'POST', body: '{}' })
    const readBody = vi.spyOn(req, 'json')
    const response = await POST(req)
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('42')
    expect(await response.json()).toEqual({ error: 'rate_limited' })
    expect(readBody).not.toHaveBeenCalled()
    expect(rateLimit).toHaveBeenCalledWith({ route: path, ip: '192.0.2.1', limit: 5, windowMs: 60_000 })
  })

  it('returns 503 rather than acknowledging an unstored genetics request', async () => {
    rateLimit.mockResolvedValue({ allowed: true })
    createRecord.mockReturnValue({ id: 'synthetic-request' })
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '')
    const { POST } = await import('@/app/api/genetics-routing/requests/route')
    const response = await POST(new NextRequest('http://localhost/api/genetics-routing/requests', {
      method: 'POST', body: '{}',
    }))
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ success: false, error: 'service_unavailable' })
    expect(persistRecord).not.toHaveBeenCalled()
    expect(persistEvent).not.toHaveBeenCalled()
  })
})
