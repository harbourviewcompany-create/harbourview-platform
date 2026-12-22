import 'server-only'
import { createHash } from 'node:crypto'
import { createSupabaseServiceClient } from '@/lib/supabase/server'

export async function consumeSourceSearchBudget(request: Request) {
  // Vercel overwrites this header at its trusted ingress. Missing IPs share a
  // conservative bucket; the global budget bounds distributed request volume.
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const clientHash = createHash('sha256').update(ip).digest('hex')
  const client = await createSupabaseServiceClient()
  const { data, error } = await client.rpc('consume_source_search_budget', {
    p_client_hash: clientHash,
  }).abortSignal(AbortSignal.timeout(5000))
  if (error || !data || typeof data.allowed !== 'boolean' ||
      !Number.isSafeInteger(data.retry_after_seconds) || data.retry_after_seconds < 0 ||
      typeof data.reason !== 'string') throw new Error('Source search budget unavailable')
  return { allowed: data.allowed, retryAfterSeconds: data.retry_after_seconds as number }
}
