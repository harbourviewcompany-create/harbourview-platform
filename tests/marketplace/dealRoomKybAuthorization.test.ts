import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
  assertPartiesKybVerified: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({
  getAuthenticatedUser: mocks.getAuthenticatedUser,
  createSupabaseServiceClient: mocks.createSupabaseServiceClient,
}))
vi.mock('@/lib/marketplace/kybDealRoomGate', () => ({
  assertPartiesKybVerified: mocks.assertPartiesKybVerified,
}))

import { POST } from '@/app/api/marketplace/deal-rooms/create/route'

const request = (body: unknown) => new NextRequest('https://fixture.invalid/api/marketplace/deal-rooms/create', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

describe('participant deal-room KYB boundary', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.getAuthenticatedUser.mockResolvedValue({ id: 'fixture-buyer' })
  })

  it('requires authentication before accepting any create request', async () => {
    mocks.getAuthenticatedUser.mockResolvedValue(null)
    expect((await POST(request({ kyb_override: true }))).status).toBe(401)
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled()
  })

  it.each([true, 'true', 'false', 1, null, {}])('rejects caller-supplied override %j before privileged database access', async (kyb_override) => {
    const response = await POST(request({ kyb_override, kyb_override_reason: 'fixture reason' }))
    expect(response.status).toBe(403)
    expect((await response.json()).code).toBe('KYB_OVERRIDE_FORBIDDEN')
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled()
    expect(mocks.assertPartiesKybVerified).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON shapes before privileged access', async () => {
    expect((await POST(request(null))).status).toBe(400)
    expect((await POST(request([]))).status).toBe(400)
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled()
  })

  it('does not create a room when the normal participant fails KYB', async () => {
    const db = { from: vi.fn() }
    mocks.createSupabaseServiceClient.mockResolvedValue(db)
    mocks.assertPartiesKybVerified.mockResolvedValue({ ok: false, code: 'kyb_required', message: 'Verification required', missing: [{ role: 'buyer', userId: 'fixture-buyer' }] })
    const response = await POST(request({ kyb_override: false }))
    expect(response.status).toBe(403)
    expect((await response.json()).code).toBe('kyb_required')
    expect(mocks.assertPartiesKybVerified).toHaveBeenCalledWith(db, [
      { userId: 'fixture-buyer', role: 'buyer' },
      { userId: null, role: 'listing_owner' },
    ])
    expect(db.from).not.toHaveBeenCalled()
  })

  it('preserves normal room creation when KYB passes', async () => {
    const single = vi.fn().mockResolvedValue({ data: { id: 'fixture-room' }, error: null })
    const insert = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ single }) })
    const db = { from: vi.fn().mockReturnValue({ insert }) }
    mocks.createSupabaseServiceClient.mockResolvedValue(db)
    mocks.assertPartiesKybVerified.mockResolvedValue({ ok: true, checked: 1, verified: 1 })
    const response = await POST(request({ listingTitle: 'Fixture' }))
    expect(response.status).toBe(200)
    expect((await response.json()).roomId).toBe('fixture-room')
    expect(insert).toHaveBeenCalledTimes(1)
  })
})
