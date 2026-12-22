import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const mocks = vi.hoisted(() => ({
  createSupabaseServiceClient: vi.fn(),
  searchInteractionFixtures: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServiceClient: mocks.createSupabaseServiceClient,
}))

vi.mock('@/lib/fixtures/clinical/interactions', () => ({
  searchInteractionFixtures: mocks.searchInteractionFixtures,
}))

function makeQuery(result: { data: unknown[] | null; error: { message: string } | null }) {
  const query: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'order', 'limit', 'or']) {
    query[method] = vi.fn(() => query)
  }
  query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject)
  return query
}

const dbRow = {
  id: 'db-valproate-cbd',
  medication_ingredient: 'valproate',
  cannabinoid: 'CBD',
  mechanism: 'DB interaction',
  clinical_significance: 'major',
  evidence_certainty: 'moderate',
  uncertainty: null,
  monitoring_consideration: 'Monitor LFTs',
  primary_source_title: 'DB primary source',
  primary_source_url: 'https://pubmed.ncbi.nlm.nih.gov/28782097/',
  verified_at: '2026-08-18T00:00:00Z',
  review_status: 'published',
  source_locator: 'Table 1 — interaction monitoring',
}

const fixtureRow = {
  id: 'fixture-row',
  medicationIngredient: 'fixture-medication',
  cannabinoid: 'CBD',
  mechanism: 'Fixture interaction',
  clinicalSignificance: 'moderate' as const,
  evidenceCertainty: 'low',
  uncertainty: null,
  monitoringConsideration: 'Fixture monitoring',
  primarySourceTitle: 'Fixture source',
  primarySourceUrl: 'https://pubmed.ncbi.nlm.nih.gov/28782097/',
  verifiedAt: '2026-01-01T00:00:00Z',
}

describe('Clinical interaction DB versus fixture contract', () => {
  let searchClinicalInteractions: typeof import('@/lib/server/clinicalInteractionQuery').searchClinicalInteractions

  beforeAll(async () => {
    ;({ searchClinicalInteractions } = await import('@/lib/server/clinicalInteractionQuery'))
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('HARBOURVIEW_CLINICAL_FIXTURES', '')
    mocks.searchInteractionFixtures.mockReturnValue([fixtureRow])
  })

  afterEach(() => vi.unstubAllEnvs())

  it('uses published database rows when the DB returns data', async () => {
    const query = makeQuery({ data: [dbRow], error: null })
    mocks.createSupabaseServiceClient.mockResolvedValue({ from: vi.fn(() => query) })

    const result = await searchClinicalInteractions({ q: 'valproate', limit: 12 })

    expect(result.state).toBe('loaded')
    expect(result.interactions).toHaveLength(1)
    expect(result.interactions[0]?.id).toBe('db-valproate-cbd')
    expect(result.interactions[0]?.primarySourceUrl).toBe('https://pubmed.ncbi.nlm.nih.gov/28782097/')
    expect(mocks.searchInteractionFixtures).not.toHaveBeenCalled()
  })

  it('uses explicitly labelled fixtures only when the development fixture gate is enabled', async () => {
    vi.stubEnv('NODE_ENV', 'test')
    vi.stubEnv('HARBOURVIEW_CLINICAL_FIXTURES', '1')
    const query = makeQuery({ data: null, error: { message: 'schema unavailable' } })
    mocks.createSupabaseServiceClient.mockResolvedValue({ from: vi.fn(() => query) })

    const result = await searchClinicalInteractions({ q: 'fixture', limit: 12 })

    expect(result.state).toBe('fixture')
    expect(result.interactions[0]?.id).toBe('fixture-row')
    expect(mocks.searchInteractionFixtures).toHaveBeenCalledTimes(1)
  })

  it('preserves a healthy empty production result without substituting fixtures', async () => {
    const query = makeQuery({ data: [], error: null })
    mocks.createSupabaseServiceClient.mockResolvedValue({ from: vi.fn(() => query) })

    const result = await searchClinicalInteractions({ q: 'fixture', limit: 12 })

    expect(result.state).toBe('empty')
    expect(result.interactions).toEqual([])
    expect(mocks.searchInteractionFixtures).not.toHaveBeenCalled()
  })

  it('never serves development fixtures in production, including on database failure', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('HARBOURVIEW_CLINICAL_FIXTURES', '1')
    mocks.createSupabaseServiceClient.mockResolvedValue({ from: vi.fn(() => makeQuery({ data: null, error: { message: 'unavailable' } })) })
    const result = await searchClinicalInteractions({ q: 'fixture' })
    expect(result.state).toBe('error')
    expect(result.interactions).toEqual([])
    expect(mocks.searchInteractionFixtures).not.toHaveBeenCalled()
  })

  it('withholds rows lacking a record-specific source locator', async () => {
    mocks.createSupabaseServiceClient.mockResolvedValue({ from: vi.fn(() => makeQuery({ data: [{ ...dbRow, source_locator: null }], error: null })) })
    const result = await searchClinicalInteractions({ q: 'valproate' })
    expect(result.state).toBe('review-required')
    expect(result.interactions).toEqual([])
    expect(result.rejectedForProvenance).toBe(1)
  })
})
