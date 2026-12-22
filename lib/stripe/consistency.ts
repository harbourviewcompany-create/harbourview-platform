import 'server-only'
import { randomUUID, createHash } from 'node:crypto'
import type Stripe from 'stripe'
import { stripe, tierFromPriceId } from './server'
import { SUPABASE_DB_SCHEMA } from '@/lib/supabase/env'
import { createClient } from '@supabase/supabase-js'

export function billingDatabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Billing database configuration missing')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, db: { schema: SUPABASE_DB_SCHEMA } })
}
export type BillingDatabase = ReturnType<typeof billingDatabase>
export class BillingBusyError extends Error {}

// Shared by checkout and webhook reconciliation. Never wait while holding an HTTP
// invocation open: callers retry when the lease is occupied. SQL fences every write.
export async function withBillingLease<T>(db: BillingDatabase, customer: string, run: (owner: string) => Promise<T>): Promise<T> {
  const owner = randomUUID()
  const { data, error } = await db.rpc('billing_claim_operation', { p_customer_id: customer, p_owner: owner, p_lease_seconds: 120 })
  if (error) throw error
  if (data !== true) throw new BillingBusyError('Billing update already in progress; please retry.')
  try { return await run(owner) } finally {
    const { error: releaseError } = await db.rpc('billing_release_operation', { p_customer_id: customer, p_owner: owner })
    if (releaseError) console.error('[billing] lease release failed')
  }
}

export async function renewBillingLease(db: BillingDatabase, customer: string, owner: string) {
  const { data, error } = await db.rpc('billing_renew_operation', { p_customer_id: customer, p_owner: owner, p_lease_seconds: 120 })
  if (error) throw error
  if (data !== true) throw new BillingBusyError('Billing operation expired; please retry.')
}

export async function reconcileSubscriptions(db: BillingDatabase, customer: string, owner: string) {
  const snapshots = []
  const metadataUsers = new Set<string>()
  // Authoritative current state, never the possibly stale event payload.
  for await (const subscription of stripe.subscriptions.list({ customer, status: 'all', limit: 100 })) {
    const item = subscription.items.data[0]
    const priceId = item?.price?.id ?? null
    let tier: 'free' | 'intel' | 'operator' | null = priceId ? tierFromPriceId(priceId) : null
    if (!tier) {
      const { data: historical, error: historicalError } = await db.from('subscriptions')
        .select('tier,price_id').eq('id', subscription.id).eq('stripe_customer_id', customer).maybeSingle()
      if (historicalError) throw historicalError
      if (priceId && historical?.price_id === priceId && ['intel', 'operator'].includes(historical?.tier)) {
        // Keep the purchased plan through payment recovery. The SQL entitlement
        // calculation separately gates access on active/trialing status.
        tier = historical.tier as 'intel' | 'operator'
      } else if (subscription.status === 'active' || subscription.status === 'trialing') {
        throw new Error('Active subscription price is unrecognized; review billing price configuration before retrying')
      } else tier = 'free'
    }
    const metadataUser = subscription.metadata?.supabase_user_id
    if (metadataUser) metadataUsers.add(metadataUser)
    snapshots.push({ id: subscription.id, status: subscription.status, tier, price_id: priceId,
      current_period_start: item?.current_period_start ? new Date(item.current_period_start * 1000).toISOString() : null,
      current_period_end: item?.current_period_end ? new Date(item.current_period_end * 1000).toISOString() : null,
      cancel_at_period_end: subscription.cancel_at_period_end,
      canceled_at: subscription.canceled_at ? new Date(subscription.canceled_at * 1000).toISOString() : null })
  }
  await renewBillingLease(db, customer, owner)
  if (metadataUsers.size > 1) throw new Error('Conflicting Stripe subscription user metadata')
  const metadataUser = [...metadataUsers][0]
  if (metadataUser) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(metadataUser)) throw new Error('Invalid Stripe subscription user metadata')
    const { error: mappingError } = await db.rpc('billing_repair_customer_mapping', { p_customer_id: customer, p_owner: owner, p_user_id: metadataUser })
    if (mappingError) throw mappingError
  }
  const { data, error } = await db.rpc('billing_apply_subscription_snapshot', { p_customer_id: customer, p_owner: owner, p_subscriptions: snapshots })
  if (error) throw error
  // The SQL transaction synchronizes profile tier and Auth metadata together.
  // Never follow it with an unfenced external Auth API metadata write.
  return data
}

export async function pendingCheckout(customer: string, price: string, params: Stripe.Checkout.SessionCreateParams, beforeCreate: () => Promise<void> = async () => {}) {
  const sessions: Stripe.Checkout.Session[] = []
  for await (const session of stripe.checkout.sessions.list({ customer, limit: 100 })) {
    if (session.mode !== 'subscription') continue
    sessions.push(session)
    if (session.status === 'open') {
      if (session.metadata?.harbourview_price_id !== price) throw new BillingBusyError('An existing checkout is open. Complete or expire it before selecting another plan.')
      if (!session.url) throw new BillingBusyError('Existing checkout is not ready; please retry.')
      return session
    }
  }
  // Stable across network retries and concurrent callers; rotates only after a
  // previous session is conclusively closed. Stripe idempotency is an extra guard.
  const generation = sessions.sort((a, b) => b.created - a.created || b.id.localeCompare(a.id))[0]?.id ?? 'initial'
  const key = createHash('sha256').update(`${customer}:${generation}`).digest('hex')
  await beforeCreate()
  return stripe.checkout.sessions.create({ ...params, metadata: { ...params.metadata, harbourview_price_id: price } }, { idempotencyKey: `harbourview-checkout-${key}` })
}
