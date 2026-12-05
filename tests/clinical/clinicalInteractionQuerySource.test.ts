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
  source_locator: 'Table 2',
  verified_at: '2026-08-18T00:00:00Z',
  review_status: 'published',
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
  primarySourceUrl: 'https://example.invalid/fixture',
  verifiedAt: '2026-01-01T00:00:00Z',
}

describe('Clinical interaction DB versus fixture contract', () => {
  let searchClinicalInteractions: typeof import('@/lib/server/clinicalInteractionQuery').searchClinicalInteractions

  beforeAll(async () => {
    ;({ searchClinicalInteractions } = await import('@/lib/server/clinicalInteractionQuery'))
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('HARBOURVIEW_CLINICAL_FIXTURES', '1')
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

  it('labels explicitly enabled development fixtures when the database query returns an error', async () => {
    const query = makeQuery({ data: null, error: { message: 'schema unavailable' } })
    mocks.createSupabaseServiceClient.mockResolvedValue({ from: vi.fn(() => query) })

    const result = await searchClinicalInteractions({ q: 'fixture', limit: 12 })

    expect(result.state).toBe('fixture')
    expect(result.interactions[0]?.id).toBe('fixture-row')
    expect(mocks.searchInteractionFixtures).toHaveBeenCalledTimes(1)
  })

  it('labels explicitly enabled development fixtures when the database has no matching rows', async () => {
    const query = makeQuery({ data: [], error: null })
    mocks.createSupabaseServiceClient.mockResolvedValue({ from: vi.fn(() => query) })

    const result = await searchClinicalInteractions({ q: 'fixture', limit: 12 })

    expect(result.state).toBe('fixture')
    expect(result.interactions[0]?.id).toBe('fixture-row')
    expect(mocks.searchInteractionFixtures).toHaveBeenCalledTimes(1)
  })
  it('rejects published rows lacking a source locator without substituting fixtures', async () => {
    const query = makeQuery({ data: [{ ...dbRow, source_locator: null }], error: null })
    mocks.createSupabaseServiceClient.mockResolvedValue({ from: vi.fn(() => query) })
    const result = await searchClinicalInteractions({ q: 'valproate' })
    expect(result.state).toBe('review-required')
    expect(result.interactions).toEqual([])
    expect(result.rejectedForProvenance).toBe(1)
    expect(mocks.searchInteractionFixtures).not.toHaveBeenCalled()
  })

  it('never substitutes fixtures in production even when fixture mode is requested', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    for (const entry of [
      { data: null, error: { message: 'schema unavailable' }, expected: 'error' },
      { data: [], error: null, expected: 'empty' },
    ] as const) {
      const query = makeQuery({ data: entry.data, error: entry.error })
      mocks.createSupabaseServiceClient.mockResolvedValue({ from: vi.fn(() => query) })
      const result = await searchClinicalInteractions({ q: 'fixture' })
      expect(result.state).toBe(entry.expected)
      expect(result.interactions).toEqual([])
    }
    expect(mocks.searchInteractionFixtures).not.toHaveBeenCalled()
  })

  it('requires explicit fixture opt-in outside production', async () => {
    vi.stubEnv('HARBOURVIEW_CLINICAL_FIXTURES', '0')
    const query = makeQuery({ data: [], error: null })
    mocks.createSupabaseServiceClient.mockResolvedValue({ from: vi.fn(() => query) })
    const result = await searchClinicalInteractions({ q: 'fixture' })
    expect(result.state).toBe('empty')
    expect(result.interactions).toEqual([])
    expect(mocks.searchInteractionFixtures).not.toHaveBeenCalled()
  })
})
