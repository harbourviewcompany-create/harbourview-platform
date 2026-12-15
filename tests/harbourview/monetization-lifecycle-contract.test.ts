import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const root=process.cwd(),read=(p:string)=>readFileSync(join(root,p),'utf8')
describe('Harbourview monetization lifecycle safeguards',()=>{
it('uses canonical entitlement vocabulary',()=>{const s=read('lib/billing/entitlements.ts');expect(s).toContain("export type SubscriptionTier = 'free' | 'intel' | 'operator'");expect(s).toContain("watchlist: 'intel'");expect(s).toContain("genetics: 'operator'");expect(s).not.toContain("admin: 'enterprise'")})
it('makes Stripe customer creation idempotent',()=>{const s=read('lib/stripe/server.ts');expect(s).toContain('idempotencyKey');expect(s).toContain('Unable to persist Stripe customer mapping')})
it('routes existing subscribers to Billing Portal',()=>{const c=read('app/api/stripe/checkout/route.ts'),u=read('components/stripe/UpgradeButton.tsx');expect(c).toContain("code: 'EXISTING_SUBSCRIPTION'");expect(c).toContain('TERMINAL_SUBSCRIPTION_STATUSES');expect(u).toContain("data.code === 'EXISTING_SUBSCRIPTION'");expect(u).toContain("fetch('/api/stripe/portal', { method: 'POST' })")})
it('maps current prices and preserves stored entitlements for unknown active prices', () => {
  const reconciliation = read('lib/stripe/consistency.ts')
  expect(reconciliation).toContain('tierFromPriceId(priceId)')
  expect(reconciliation).toContain("historical?.price_id === priceId")
  expect(reconciliation).toContain(".eq('stripe_customer_id', customer)")
  const rejection = reconciliation.indexOf("throw new Error('Active subscription price is unrecognized")
  expect(rejection).toBeGreaterThan(-1)
  expect(rejection).toBeLessThan(reconciliation.indexOf("db.rpc('billing_apply_subscription_snapshot'"))
})
it('atomically persists subscriptions, profile tier and auth metadata before event completion', () => {
  const webhook = read('app/api/stripe/webhook/route.ts')
  const sql = read('supabase/migrations/20261214204012_atomic_billing_snapshot.sql')
  const subscriptionWrite = sql.indexOf('insert into public.subscriptions')
  const profileWrite = sql.indexOf('update public.user_profiles set tier=t')
  const metadataWrite = sql.indexOf('update auth.users set raw_app_meta_data=')
  expect(subscriptionWrite).toBeGreaterThan(-1)
  expect(profileWrite).toBeGreaterThan(subscriptionWrite)
  expect(metadataWrite).toBeGreaterThan(profileWrite)
  expect(sql).toContain("lease.expires_at<=clock_timestamp()")
  expect(sql).toContain('select * into lease from public.billing_operation_leases where customer_id=p_customer_id for update')
  const leaseBlocks = webhook.split('await withBillingLease(s, customer, async owner => {').slice(1)
  expect(leaseBlocks).toHaveLength(2)
  for (const block of leaseBlocks) {
    const reconcile = block.indexOf('await reconcileSubscriptions(s, customer, owner)')
    const completion = block.indexOf('await mark(s, event)')
    expect(reconcile).toBeGreaterThan(-1)
    expect(completion).toBeGreaterThan(reconcile)
  }
})
it('checks webhook idempotency before processing and marks only after successful reconciliation', () => {
  const webhook = read('app/api/stripe/webhook/route.ts')
  const initialCheck = webhook.indexOf('if (await processed(s, event.id))')
  const firstReconciliation = webhook.indexOf('await reconcileSubscriptions(s, customer, owner)')
  expect(initialCheck).toBeGreaterThan(-1)
  expect(initialCheck).toBeLessThan(firstReconciliation)
  expect(webhook).toContain('if (!await processed(s, event.id)) await mark(s, event)')
  // Route behavior tests also execute duplicate delivery; this contract ensures
  // both subscription branches recheck completion while holding the lease.
  expect(webhook.match(/if \(!await processed\(s, event.id\)\) await mark\(s, event\)/g)).toHaveLength(2)
})
it('uses canonical app URL rather than request Origin',()=>{const c=read('app/api/stripe/checkout/route.ts'),p=read('app/api/stripe/portal/route.ts');expect(c).not.toContain("req.headers.get('origin')");expect(p).not.toContain("req.headers.get('origin')")})
})