import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
const m = vi.hoisted(() => ({ reconcile: vi.fn(), pending: vi.fn(), subscriptions: vi.fn(), events: new Set<string>(), marked: vi.fn(), event: { id: 'evt-1', type: 'customer.subscription.updated', data: { object: { id: 'sub-1', customer: 'cus-1', status: 'active' } } } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'u@example.test' } } }) } }) }))
vi.mock('@/lib/stripe/server', () => ({ stripe: { subscriptions: { list: m.subscriptions }, webhooks: { constructEvent: () => m.event } }, PRICES: { intel_monthly: 'price-intel' }, getOrCreateStripeCustomer: async () => 'cus-1' }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: () => ({ select: () => ({ eq: (_: string, id: string) => ({ maybeSingle: async () => ({ data: m.events.has(id) ? { id } : null, error: null }) }) }), insert: async (event: { id: string }) => { m.events.add(event.id); m.marked(); return { error: null } } }) }) }))
vi.mock('@/lib/stripe/consistency', () => ({ billingDatabase: () => ({}), withBillingLease: async (_db: unknown, _customer: string, run: (owner: string) => Promise<unknown>) => run('owner'), reconcileSubscriptions: m.reconcile, pendingCheckout: m.pending, renewBillingLease: vi.fn(), BillingBusyError: class extends Error {} }))
import { POST as checkout } from '@/app/api/stripe/checkout/route'
import { POST as webhook } from '@/app/api/stripe/webhook/route'
beforeEach(() => { vi.clearAllMocks(); m.events.clear(); process.env.STRIPE_WEBHOOK_SECRET = 'test'; process.env.NEXT_PUBLIC_SUPABASE_URL='https://db.example.test'; process.env.SUPABASE_SERVICE_ROLE_KEY='test' })
it('returns reused checkout URL', async () => {
  m.subscriptions.mockReturnValue({ async *[Symbol.asyncIterator]() {} })
  m.pending.mockResolvedValue({ url: 'https://checkout.example.test/existing' })
  const response = await checkout(new NextRequest('https://app.test/api/stripe/checkout', { method: 'POST', body: JSON.stringify({ priceKey: 'intel_monthly' }) }))
  expect(await response.json()).toEqual({ url: 'https://checkout.example.test/existing' })
})
it('rejects an active subscription before creating checkout', async () => {
  m.subscriptions.mockReturnValue({ async *[Symbol.asyncIterator]() { yield { status: 'active' } } })
  const response = await checkout(new NextRequest('https://app.test/api/stripe/checkout', { method: 'POST', body: JSON.stringify({ priceKey: 'intel_monthly' }) }))
  expect(response.status).toBe(409)
  expect(m.pending).not.toHaveBeenCalled()
})
it('reconciles current customer state for delayed events and acknowledges duplicates without repeating work', async () => {
  const req = () => new NextRequest('https://app.test/api/stripe/webhook', { method: 'POST', body: '{}', headers: { 'stripe-signature': 'test' } })
  expect((await webhook(req())).status).toBe(200)
  expect(m.reconcile).toHaveBeenCalledWith(expect.anything(), 'cus-1', 'owner')
  expect(await (await webhook(req())).json()).toEqual({ received: true, deduped: true })
  expect(m.reconcile).toHaveBeenCalledTimes(1)
  expect(m.marked).toHaveBeenCalledTimes(1)
})
