import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ error: null as { code: string; message: string } | null }))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServiceClient: async () => ({
    schema: () => ({ from: () => ({ select: () => ({ order: async () => ({ data: [], error: state.error }) }) }) }),
  }),
}))

import { CannabisExportSchemaUnavailableError, loadCannabisExportWorkspace } from '@/lib/intelligence/cannabisExportWorkspace'

describe('export workspace schema availability', () => {
  beforeEach(() => { state.error = null })

  it.each([
    { code: '42P01', message: 'relation public.cannabis_export_accounts does not exist' },
    { code: 'PGRST205', message: "Could not find the table 'public.cannabis_export_accounts' in the schema cache" },
  ])('classifies $code as schema unavailable', async error => {
    state.error = error
    await expect(loadCannabisExportWorkspace()).rejects.toBeInstanceOf(CannabisExportSchemaUnavailableError)
  })

  it('preserves other database failures instead of calling them missing schema', async () => {
    state.error = { code: '42501', message: 'permission denied' }
    await expect(loadCannabisExportWorkspace()).rejects.not.toBeInstanceOf(CannabisExportSchemaUnavailableError)
  })
})
