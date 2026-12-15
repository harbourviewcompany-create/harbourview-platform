import { beforeEach, expect, it, vi } from 'vitest'
vi.mock('@/lib/auth/adminApiAuth', () => ({ requireAdminApiAuth: vi.fn(async () => null) }))
import { POST } from '@/app/api/stripe/setup/route'
import { NextRequest } from 'next/server'
beforeEach(() => vi.restoreAllMocks())
it('reports rejected Vercel writes and does not deploy partially configured billing', async () => {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(String(url))
    if (String(url).includes('api.vercel.com')) return Response.json({ error: { message: 'denied' } }, { status: 403 })
    return Response.json({ id: 'resource', secret: 'whsec_test' })
  }))
  const response = await POST(new NextRequest('https://example.test/api/stripe/setup', { method: 'POST', body: JSON.stringify({ stripeKey: 'sk_test_example', vercelToken: 'test' }) }))
  expect(response.status).toBe(502)
  expect((await response.json()).ok).toBe(false)
  expect(calls.some(url => url.includes('/deployments'))).toBe(false)
})
it('saves configuration without bypassing controlled deployment gates', async () => {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
    calls.push(String(url))
    if (String(url).includes('api.vercel.com') && !options?.method) return Response.json({ envs: [] })
    return Response.json({ id: 'resource', secret: 'whsec_test' })
  }))
  const response = await POST(new NextRequest('https://example.test/api/stripe/setup', { method: 'POST', body: JSON.stringify({ stripeKey: 'sk_test_example', vercelToken: 'test' }) }))
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ ok: true, errors: null, deploymentRequired: true, action: expect.stringContaining('controlled production release workflow') })
  expect(calls.some(url => url.includes('/deployments'))).toBe(false)
})
