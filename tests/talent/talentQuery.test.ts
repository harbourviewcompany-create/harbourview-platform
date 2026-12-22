import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient }))
import { getTalentOpportunity, listTalentOpportunities } from '@/lib/server/talentQuery'

function client(result: { data: unknown; count?: number | null; error: unknown }) {
  const query: Record<string, ReturnType<typeof vi.fn>> = {}
  for (const name of ['from','select','eq','order','or','gte','range','maybeSingle']) query[name] = vi.fn(() => query)
  query.then = vi.fn((resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve))
  createClient.mockResolvedValue({ from: query.from })
  return query
}
beforeEach(() => vi.clearAllMocks())
describe('talent query publication and paging contract', () => {
  it('always requests published rows with exact count and stable priority ordering', async () => {
    const q = client({ data: [], count: 0, error: null })
    expect(await listTalentOpportunities()).toEqual({ items: [], total: 0, hasMore: false })
    expect(q.from).toHaveBeenCalledWith('talent_opportunities')
    expect(q.select).toHaveBeenCalledWith('*', { count: 'exact' })
    expect(q.eq).toHaveBeenCalledWith('status','published')
    expect(q.order.mock.calls).toEqual([['is_featured',{ ascending: false }],['published_at',{ ascending: false }]])
    expect(q.range).toHaveBeenCalledWith(0,19)
  })
  it('applies jurisdiction, role, location and salary filters and caps page size', async () => {
    const q = client({ data: [], count: 200, error: null })
    const result = await listTalentOpportunities({ jurisdiction: 'DE', roleFamily: 'cultivation_genetics', locationType: 'remote', minSalary: 50000, limit: 100, offset: 10 })
    expect(q.or).toHaveBeenCalledWith('primary_jurisdiction.eq.DE,jurisdictions.cs.{DE}')
    expect(q.eq).toHaveBeenCalledWith('role_family','cultivation_genetics')
    expect(q.eq).toHaveBeenCalledWith('location_type','remote')
    expect(q.gte).toHaveBeenCalledWith('salary_max',50000)
    expect(q.range).toHaveBeenCalledWith(10,59)
    expect(result.total).toBe(200); expect(result.hasMore).toBe(true)
  })
  it('maps denormalized company fields without requiring an organizations join', async () => {
    client({ data: [{ id: 'job', organization_id: null, jurisdictions: null, company_name: 'Fixture Company', company_location: 'Berlin' }], count: 1, error: null })
    const result = await listTalentOpportunities()
    expect(result.items[0]).toMatchObject({ id: 'job', organization_id: '', jurisdictions: [], organization_name: 'Fixture Company', organization_location: 'Berlin' })
    expect(result.hasMore).toBe(false)
  })
  it('detail is publication filtered and missing rows return null', async () => {
    const q = client({ data: null, error: null })
    expect(await getTalentOpportunity('missing')).toBeNull()
    expect(q.eq.mock.calls).toEqual([['id','missing'],['status','published']])
    expect(q.maybeSingle).toHaveBeenCalledOnce()
  })
  it('propagates database failure instead of pretending the collection is empty', async () => {
    const error = new Error('fixture unavailable'); client({ data: null, error })
    const log = vi.spyOn(console,'error').mockImplementation(() => undefined)
    try { await expect(listTalentOpportunities()).rejects.toBe(error) } finally { log.mockRestore() }
  })
})
