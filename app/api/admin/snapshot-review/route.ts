import { NextRequest, NextResponse } from 'next/server'
import { getAdminReviewSession } from '@/lib/auth/adminGuard'
import { getSupabasePublicClientKey, resolveLockedSupabaseUrl, SUPABASE_DB_SCHEMA } from '@/lib/supabase/env'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const hash = /^[0-9a-f]{64}$/

export async function POST(req: NextRequest) {
  // Cookie-authenticated requests must not accept cross-origin mutations.
  const origin = req.headers.get('origin')
  if (origin && origin !== new URL(req.url).origin) {
    return NextResponse.json({ error: 'forbidden_origin' }, { status: 403 })
  }
  if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return NextResponse.json({ error: 'json_required' }, { status: 415 })
  }
  try {
    const session = await getAdminReviewSession(req)
    if (!session.ok) return NextResponse.json({ error: 'review_authority_required' }, {
      status: session.reason === 'missing_admin_role' ? 403 : 401,
    })
    if (!session.auth.roles.includes('admin')) {
      return NextResponse.json({ error: 'review_authority_required' }, { status: 403 })
    }
    let body: Record<string, unknown>
    try {
      const parsed = await req.json()
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
      body = parsed
    } catch {
      return NextResponse.json({ error: 'invalid_review_request' }, { status: 400 })
    }
    const { action, stagingId, expectedHash, decision, reason, query, after, limit } = body
    let params: Record<string, string | number | null>
    let fn: string
    if (action === 'search_accepted') {
      if (typeof query !== 'string' || query.length > 200 ||
          (after !== undefined && after !== null && (typeof after !== 'string' || !uuid.test(after))) ||
          typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 20) {
        return NextResponse.json({ error: 'invalid_review_request' }, { status: 400 })
      }
      params = { p_query: query, p_after: typeof after === 'string' ? after : null, p_limit: limit }
      fn = 'hv_search_accepted_snapshot_evidence'
    } else {
      if (typeof stagingId !== 'string' || !uuid.test(stagingId) ||
          (action !== 'get' && action !== 'evidence' && action !== 'decide')) {
        return NextResponse.json({ error: 'invalid_review_request' }, { status: 400 })
      }
      params = { p_staging_id: stagingId }
      if (action === 'decide') {
        if (typeof expectedHash !== 'string' || !hash.test(expectedHash) ||
            (decision !== 'accept_internal' && decision !== 'reject') ||
            typeof reason !== 'string' || reason.trim().length < 20 || reason.trim().length > 2000) {
          return NextResponse.json({ error: 'invalid_review_request' }, { status: 400 })
        }
        Object.assign(params, { p_expected_hash: expectedHash, p_decision: decision, p_reason: reason.trim() })
      }
      fn = action === 'get' ? 'hv_get_snapshot_review_decision' :
        action === 'evidence' ? 'hv_get_snapshot_review_evidence' : 'hv_decide_snapshot_review'
    }
    // Fixed RPC names only; the JWT, not a service role, identifies the reviewer.
    const res = await fetch(resolveLockedSupabaseUrl() + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: getSupabasePublicClientKey(), Authorization: 'Bearer ' + session.accessToken,
        'Content-Type': 'application/json', 'Content-Profile': SUPABASE_DB_SCHEMA },
      body: JSON.stringify(params), cache: 'no-store', redirect: 'error',
    })
    if (!res.ok) {
      const detail = await res.json().catch(() => ({}))
      const status = detail.code === '42501' ? 403 : detail.code === '22023' ? 400 :
        detail.code === '55000' ? 409 : 503
      return NextResponse.json({ error: status === 409 ? 'review_conflict' :
        status === 403 ? 'review_authority_required' : status === 400 ? 'invalid_review_request' :
        'review_unavailable' }, { status })
    }
    return NextResponse.json({ result: await res.json() }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'review_unavailable' }, { status: 503 })
  }
}
