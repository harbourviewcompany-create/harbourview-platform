import { describe, expect, it, vi } from 'vitest'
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
