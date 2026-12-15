import 'server-only'
import {NextRequest,NextResponse} from 'next/server'
import {createClient} from '@supabase/supabase-js'
import type Stripe from 'stripe'
import { withBillingLease, reconcileSubscriptions } from '@/lib/stripe/consistency'
import {stripe} from '@/lib/stripe/server'
import {SUPABASE_DB_SCHEMA} from '@/lib/supabase/env'
function admin(){const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!key)throw new Error('Stripe webhook Supabase configuration missing.');return createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false},db:{schema:SUPABASE_DB_SCHEMA}})}
type DB=ReturnType<typeof admin>
async function processed(s:DB,id:string){const{data,error}=await s.from('stripe_webhook_events').select('id').eq('id',id).maybeSingle();if(error)throw error;return Boolean(data)}
async function mark(s:DB,e:Stripe.Event){const{error}=await s.from('stripe_webhook_events').insert({id:e.id,type:e.type,processed_at:new Date().toISOString()});if(error)throw error}
async function marketEntryPaid(s:DB,session:Stripe.Checkout.Session){if(session.metadata?.product!=='market_entry_report'||session.payment_status!=='paid')return;const missionId=session.metadata.mission_id,uid=session.metadata.supabase_user_id;if(!missionId||!uid)throw new Error('Market Entry checkout metadata missing.');const paymentIntentId=typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id??null;const{data:m,error}=await s.from('market_entry_missions').select('id,owner_user_id,status,payment_status,plan_snapshot').eq('id',missionId).maybeSingle();if(error)throw error;if(!m)throw new Error('Market Entry mission not found.');if(m.owner_user_id!==uid)throw new Error('Market Entry mission ownership mismatch.');if(m.payment_status==='paid')return;const{error:ue}=await s.from('market_entry_missions').update({payment_status:'paid',report_status:'ready',stripe_payment_intent_id:paymentIntentId,report_snapshot:m.plan_snapshot,paid_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',missionId).eq('owner_user_id',uid);if(ue)throw ue;const{error:ee}=await s.from('market_entry_events').insert({mission_id:missionId,actor_user_id:uid,event_type:'report_paid',from_status:m.status,to_status:m.status,payload:{checkoutSessionId:session.id,paymentIntentId}});if(ee)throw ee}
export async function POST(req: NextRequest) {
  const body = await req.text(), sig = req.headers.get('stripe-signature'), secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!sig || !secret) return NextResponse.json({ error: 'Missing stripe-signature or webhook secret.' }, { status: 400 })
  let event: Stripe.Event
  try { event = stripe.webhooks.constructEvent(body, sig, secret) } catch { return NextResponse.json({ error: 'Webhook signature invalid.' }, { status: 400 }) }
  try {
    const s = admin()
    if (await processed(s, event.id)) return NextResponse.json({ received: true, deduped: true })
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session
      if (session.subscription) {
        const customer = typeof session.customer === 'string' ? session.customer : session.customer?.id
        if (!customer) throw new Error('Checkout customer missing')
        await withBillingLease(s, customer, async owner => {
          await reconcileSubscriptions(s, customer, owner)
          if (!await processed(s, event.id)) await mark(s, event)
        })
      } else {
        await marketEntryPaid(s, session)
        await mark(s, event)
      }
    } else if (['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type)) {
      const subscription = event.data.object as Stripe.Subscription
      const customer = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
      await withBillingLease(s, customer, async owner => {
        await reconcileSubscriptions(s, customer, owner)
        if (!await processed(s, event.id)) await mark(s, event)
      })
    } else await mark(s, event)
    return NextResponse.json({ received: true })
  } catch (err) {
    console.error('[harbourview:webhook]', err)
    return NextResponse.json({ error: 'Webhook handler failed.' }, { status: 500 })
  }
}
