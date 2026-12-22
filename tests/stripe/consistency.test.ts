import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ list: vi.fn(), sessions: vi.fn(), create: vi.fn() }))
vi.mock('@/lib/stripe/server', () => ({ stripe: { subscriptions: { list: mocks.list }, checkout: { sessions: { list: mocks.sessions, create: mocks.create } } }, tierFromPriceId: (id: string) => id === 'price-intel' ? 'intel' : null }))
import { reconcileSubscriptions, pendingCheckout, withBillingLease, renewBillingLease, type BillingDatabase } from '@/lib/stripe/consistency'
const iterable = (items: unknown[]) => ({ async *[Symbol.asyncIterator]() { yield* items } })
beforeEach(() => vi.clearAllMocks())
it('uses authoritative canceled state instead of stale active event state and never writes auth metadata', async () => {
  mocks.list.mockReturnValue(iterable([{ id: 'sub-1', status: 'canceled', items: { data: [{ price: { id: 'price-intel' } }] }, cancel_at_period_end: false }]))
  const rpc = vi.fn(async (name: string) => ({ data: name === 'billing_renew_operation' ? true : { tier: 'free' }, error: null }))
  await reconcileSubscriptions({ rpc } as unknown as BillingDatabase, 'cus-1', 'owner')
  expect(rpc).toHaveBeenCalledWith('billing_apply_subscription_snapshot', expect.objectContaining({ p_subscriptions: [expect.objectContaining({ id: 'sub-1', status: 'canceled' })] }))
})
it('does not write a partial snapshot when pagination fails', async () => {
  mocks.list.mockReturnValue({ async *[Symbol.asyncIterator]() { yield { status: 'canceled', items: { data: [{ price: { id: 'price-intel' } }] } }; throw new Error('page failed') } })
  const rpc = vi.fn()
  await expect(reconcileSubscriptions({ rpc } as unknown as BillingDatabase, 'cus-1', 'owner')).rejects.toThrow('page failed')
  expect(rpc).not.toHaveBeenCalled()
})
it('reuses pending checkout without a second payment session', async () => {
  mocks.sessions.mockReturnValue(iterable([{ id: 'cs-1', mode: 'subscription', status: 'open', url: 'https://checkout.stripe.test/existing', metadata: { harbourview_price_id: 'price-intel' } }]))
  expect((await pendingCheckout('cus-1', 'price-intel', {})).id).toBe('cs-1')
  expect(mocks.create).not.toHaveBeenCalled()
})
it('uses the same idempotency key across retried creates', async () => {
  mocks.sessions.mockImplementation(() => iterable([]))
  mocks.create.mockResolvedValue({ id: 'cs-1' })
  await pendingCheckout('cus-1', 'price-intel', {})
  await pendingCheckout('cus-1', 'price-intel', {})
  expect(mocks.create.mock.calls[0][1]).toEqual(mocks.create.mock.calls[1][1])
})
it('denies concurrent lease holders before any Stripe work', async () => {
  const run = vi.fn()
  const rpc = vi.fn(async () => ({ data: false, error: null }))
  await expect(withBillingLease({ rpc } as unknown as BillingDatabase, 'cus-1', run)).rejects.toThrow('already in progress')
  expect(run).not.toHaveBeenCalled()
})
it('releases the lease after provider failure', async () => {
  const rpc = vi.fn(async () => ({ data: true, error: null }))
  await expect(withBillingLease({ rpc } as unknown as BillingDatabase, 'cus-1', async () => { throw new Error('provider unavailable') })).rejects.toThrow('provider unavailable')
  expect(rpc.mock.calls.length).toBe(2)
})

it('does not create external checkout after losing the lease', async () => {
  mocks.sessions.mockReturnValue(iterable([]))
  const rpc = vi.fn(async () => ({ data: false, error: null }))
  await expect(pendingCheckout('cus-1', 'price-intel', {}, () => renewBillingLease({ rpc } as unknown as BillingDatabase, 'cus-1', 'expired-owner'))).rejects.toThrow('expired')
  expect(mocks.create).not.toHaveBeenCalled()
})

it('repairs an unmapped legacy customer only from current Stripe subscription metadata', async () => {
  const user = '11111111-1111-4111-8111-111111111111'
  mocks.list.mockReturnValue(iterable([{ id: 'sub-legacy', status: 'active', metadata: { supabase_user_id: user }, items: { data: [{ price: { id: 'price-intel' } }] } }]))
  const rpc = vi.fn(async () => ({ data: true, error: null }))
  await reconcileSubscriptions({ rpc } as unknown as BillingDatabase, 'cus-legacy', 'owner')
  expect(rpc).toHaveBeenNthCalledWith(1, 'billing_renew_operation', expect.anything())
  expect(rpc).toHaveBeenNthCalledWith(2, 'billing_repair_customer_mapping', { p_customer_id: 'cus-legacy', p_owner: 'owner', p_user_id: user })
  expect(rpc).toHaveBeenNthCalledWith(3, 'billing_apply_subscription_snapshot', expect.anything())
})
it('does not apply a snapshot if guarded customer mapping repair fails', async () => {
  mocks.list.mockReturnValue(iterable([{ id: 'sub-legacy', status: 'active', metadata: { supabase_user_id: '11111111-1111-4111-8111-111111111111' }, items: { data: [{ price: { id: 'price-intel' } }] } }]))
  const rpc = vi.fn(async (name: string) => ({ data: true, error: name === 'billing_repair_customer_mapping' ? new Error('Customer mapping conflict') : null }))
  await expect(reconcileSubscriptions({ rpc } as unknown as BillingDatabase, 'cus-legacy', 'owner')).rejects.toThrow('mapping conflict')
  expect(rpc.mock.calls.some(([name]) => name === 'billing_apply_subscription_snapshot')).toBe(false)
})

it('preserves a trusted historical active price after current price configuration rotates', async () => {
  mocks.list.mockReturnValue(iterable([{ id: 'sub-old', status: 'active', items: { data: [{ price: { id: 'price-old' } }] } }]))
  const rpc = vi.fn(async () => ({ data: true, error: null }))
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { tier: 'intel', price_id: 'price-old' }, error: null }) }
  await reconcileSubscriptions({ rpc, from: () => query } as unknown as BillingDatabase, 'cus-1', 'owner')
  expect(rpc).toHaveBeenCalledWith('billing_apply_subscription_snapshot', expect.objectContaining({ p_subscriptions: [expect.objectContaining({ id: 'sub-old', tier: 'intel', status: 'active' })] }))
})
it('preserves stored entitlements when an active price has no trusted historical mapping', async () => {
  mocks.list.mockReturnValue(iterable([{ id: 'sub-unknown', status: 'active', items: { data: [{ price: { id: 'price-unknown' } }] } }]))
  const rpc = vi.fn()
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null, error: null }) }
  await expect(reconcileSubscriptions({ rpc, from: () => query } as unknown as BillingDatabase, 'cus-1', 'owner')).rejects.toThrow('price is unrecognized')
  expect(rpc).not.toHaveBeenCalled()
})
it('includes definitively canceled unknown prices so cancellation still removes access', async () => {
  mocks.list.mockReturnValue(iterable([{ id: 'sub-old', status: 'canceled', items: { data: [{ price: { id: 'price-old' } }] } }]))
  const rpc = vi.fn(async () => ({ data: true, error: null }))
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null, error: null }) }
  await reconcileSubscriptions({ rpc, from: () => query } as unknown as BillingDatabase, 'cus-1', 'owner')
  expect(rpc).toHaveBeenCalledWith('billing_apply_subscription_snapshot', expect.objectContaining({ p_subscriptions: [expect.objectContaining({ id: 'sub-old', tier: 'free', status: 'canceled' })] }))
})

it('retains a historical plan through active, past_due and recovered active states', async () => {
  let savedTier = 'operator'
  let currentStatus = 'active'
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { tier: savedTier, price_id: 'price-old' }, error: null }) }
  const rpc = vi.fn(async (name: string, params: { p_subscriptions?: { tier: string; status: string }[] }) => {
    if (name === 'billing_apply_subscription_snapshot') savedTier = params.p_subscriptions![0].tier
    return { data: true, error: null }
  })
  const db = { rpc, from: () => query } as unknown as BillingDatabase
  for (currentStatus of ['active', 'past_due', 'active']) {
    mocks.list.mockReturnValue(iterable([{ id: 'sub-old', status: currentStatus, items: { data: [{ price: { id: 'price-old' } }] } }]))
    await reconcileSubscriptions(db, 'cus-1', 'owner')
    expect(savedTier).toBe('operator')
    expect(rpc).toHaveBeenLastCalledWith('billing_apply_subscription_snapshot', expect.objectContaining({ p_subscriptions: [expect.objectContaining({ tier: 'operator', status: currentStatus })] }))
  }
})
