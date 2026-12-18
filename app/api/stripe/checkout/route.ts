import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { stripe, PRICES, getOrCreateStripeCustomer, type PriceKey } from '@/lib/stripe/server'

import { billingDatabase, withBillingLease, reconcileSubscriptions, pendingCheckout, renewBillingLease, BillingBusyError } from '@/lib/stripe/consistency'

const TERMINAL_SUBSCRIPTION_STATUSES = new Set(['canceled', 'incomplete_expired'])

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (!user.email) {
      return NextResponse.json({ error: 'Authenticated account has no email address.' }, { status: 400 })
    }

    const { priceKey } = await req.json() as { priceKey: PriceKey }
    if (typeof priceKey !== 'string' || !Object.hasOwn(PRICES, priceKey)) return NextResponse.json({ error: 'Invalid price key' }, { status: 400 })
    const priceId = PRICES[priceKey]
    if (!priceId) {
      return NextResponse.json(
        { error: `Price not configured: ${priceKey}. Set STRIPE_PRICE_${priceKey.toUpperCase()} in environment variables.` },
        { status: 400 }
      )
    }

    const customerId = await getOrCreateStripeCustomer(
      user.id,
      user.email,
      user.user_metadata?.full_name
    )

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://harbourview.vercel.app'
    const db = billingDatabase()
    const session = await withBillingLease(db, customerId, async owner => {
      await reconcileSubscriptions(db, customerId, owner)
      for await (const subscription of stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 })) {
        if (!TERMINAL_SUBSCRIPTION_STATUSES.has(subscription.status)) throw new BillingBusyError('An existing subscription is attached to this account. Manage plan changes through billing.')
      }
      return pendingCheckout(customerId, priceId, {
      customer: customerId,
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${appUrl}/dashboard?page=settings&checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/dashboard?page=settings&checkout=canceled`,
      subscription_data: {
        metadata: { supabase_user_id: user.id },
      },
      allow_promotion_codes: true,
      billing_address_collection: 'auto',
      customer_update: { address: 'auto' },
      }, () => renewBillingLease(db, customerId, owner))
    })

    return NextResponse.json({ url: session.url })
  } catch (err) {
    if (err instanceof BillingBusyError) return NextResponse.json({ error: err.message, code: 'EXISTING_SUBSCRIPTION' }, { status: 409 })
    const message = err instanceof Error ? err.message : 'Unknown error'
    console.error('[stripe/checkout]', message)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
