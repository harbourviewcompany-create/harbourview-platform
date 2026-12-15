import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ budget: vi.fn() }))
vi.mock('@/lib/network/sourceSearchBudget', () => ({ consumeSourceSearchBudget: mocks.budget }))
import { POST } from '@/app/api/ai/source-search/route'
const request = (query: string) => new Request('https://example.invalid/api/ai/source-search', {
  method: 'POST', body: JSON.stringify({ query }),
})
beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'fixture')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.invalid')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'fixture')
  mocks.budget.mockReset()
  vi.stubGlobal('fetch', vi.fn())
})
describe('source search paid request budget', () => {
  it('validates before budget and provider calls', async () => {
    expect((await POST(request(''))).status).toBe(400)
    expect(mocks.budget).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })
  it('fails closed when the shared limiter is unavailable', async () => {
    mocks.budget.mockRejectedValue(new Error('unavailable'))
    expect((await POST(request('budget unavailable'))).status).toBe(503)
    expect(fetch).not.toHaveBeenCalled()
  })
  it('rejects exhausted global/client budgets with retry guidance', async () => {
    mocks.budget.mockResolvedValue({ allowed: false, retryAfterSeconds: 35 })
    const response = await POST(request('over budget'))
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('35')
    expect(fetch).not.toHaveBeenCalled()
  })
  it('does not turn provider failures into successful empty search results', async () => {
    mocks.budget.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 })
    vi.mocked(fetch).mockResolvedValue(new Response('{}', { status: 503 }))
    expect((await POST(request('provider failure'))).status).toBe(502)
  })
  it('spends once for a cache miss and preserves the results DTO on cache hits', async () => {
    mocks.budget.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 })
    const results = [{ source_id: 'fixture', name: 'Authority', category: 'regulator', markets: ['CA'], reliability: 'primary', similarity: 0.9 }]
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ data: [{ embedding: Array(1536).fill(0) }] })).mockResolvedValueOnce(Response.json(results))
    const first = await POST(request('cache budget regression'))
    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ results })
    const second = await POST(request('CACHE BUDGET REGRESSION'))
    expect(await second.json()).toEqual({ results, cached: true })
    expect(mocks.budget).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('rejects oversized bodies without budget use', async () => {
    expect((await POST(request('x'.repeat(5000)))).status).toBe(400)
    expect(mocks.budget).not.toHaveBeenCalled()
  })
})
