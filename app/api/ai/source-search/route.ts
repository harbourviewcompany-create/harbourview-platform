import { NextResponse } from 'next/server'
import { consumeSourceSearchBudget } from '@/lib/network/sourceSearchBudget'

export const dynamic = 'force-dynamic'

// Simple query-result cache — keyed by normalised query string, 5-min TTL, capped at 50 entries
type CacheEntry = { results: RpcRow[]; expiresAt: number }
const queryCache = new Map<string, CacheEntry>()
const CACHE_TTL_MS  = 5 * 60 * 1000
const CACHE_MAX     = 50

function cacheGet(key: string): RpcRow[] | null {
  const entry = queryCache.get(key)
  if (!entry || entry.expiresAt < Date.now()) { queryCache.delete(key); return null }
  return entry.results
}
function cacheSet(key: string, results: RpcRow[]): void {
  if (queryCache.size >= CACHE_MAX) {
    queryCache.delete(queryCache.keys().next().value as string)
  }
  queryCache.set(key, { results, expiresAt: Date.now() + CACHE_TTL_MS })
}

type Body = {
  query?: unknown
}

type RpcRow = {
  source_id:  string
  name:       string
  category:   string
  markets:    string[]
  reliability: string
  similarity: number
}

export async function POST(request: Request) {
  try {
    const openaiKey   = process.env.OPENAI_API_KEY?.trim()
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()

    if (!openaiKey || !supabaseUrl || !supabaseKey) {
      return NextResponse.json({ error: 'Search service not configured' }, { status: 503 })
    }

    let body: Body
    try {
      const text = await readBody(request)
      body = JSON.parse(text) as Body
      if (!body || typeof body !== 'object') throw new Error('Invalid body')
    } catch { return NextResponse.json({ error: 'Invalid request body' }, { status: 400 }) }
    const query = typeof body.query === 'string' ? body.query.trim() : ''
    if (!query)             return NextResponse.json({ error: 'Missing query' }, { status: 400 })
    if (query.length > 500) return NextResponse.json({ error: 'Query too long' }, { status: 400 })

    const cacheKey = query.toLowerCase()
    const cached = cacheGet(cacheKey)
    if (cached) return NextResponse.json({ results: cached, cached: true })

    let budget
    try { budget = await consumeSourceSearchBudget(request) }
    catch { return NextResponse.json({ error: 'Search budget unavailable' }, { status: 503 }) }
    if (!budget.allowed) return NextResponse.json({ error: 'Too many requests' }, {
      status: 429, headers: { 'Retry-After': String(Math.max(1, budget.retryAfterSeconds)) },
    })

    // Embed with OpenAI text-embedding-3-small (1536-dim, matches ia_source_embeddings)
    const embedRes = await fetch('https://api.openai.com/v1/embeddings', {
      method:  'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        'Content-Type':  'application/json',
        'Authorization': `Bearer ${openaiKey}`,
      },
      body: JSON.stringify({ model: 'text-embedding-3-small', input: query }),
    })
    if (!embedRes.ok) {
      console.error('[source-search] OpenAI embed failed', embedRes.status)
      return NextResponse.json({ error: 'Search upstream unavailable' }, { status: 502 })
    }
    const embedData = await embedRes.json() as { data?: { embedding: number[] }[] }
    const embedding = embedData.data?.[0]?.embedding
    if (!embedding || embedding.length !== 1536 || !embedding.every(Number.isFinite)) {
      return NextResponse.json({ error: 'Search upstream unavailable' }, { status: 502 })
    }

    // Semantic search via ia_search_sources RPC
    const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/ia_search_sources`, {
      method:  'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        'Content-Type':  'application/json',
        'apikey':         supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
      },
      body: JSON.stringify({ p_query_embedding: embedding, p_match_count: 30 }),
    })
    if (!rpcRes.ok) {
      console.error('[source-search] RPC failed', rpcRes.status)
      return NextResponse.json({ error: 'Search upstream unavailable' }, { status: 502 })
    }

    const results: RpcRow[] = await rpcRes.json()
    if (!Array.isArray(results)) return NextResponse.json({ error: 'Invalid search upstream response' }, { status: 502 })
    cacheSet(cacheKey, results)
    return NextResponse.json({ results })
  } catch (error) {
    console.error('[source-search route]', error instanceof Error ? error.name : 'UnknownError')
    return NextResponse.json({ error: 'Search upstream unavailable' }, { status: 502 })
  }
}

async function readBody(request: Request): Promise<string> {
  const reader = request.body?.getReader()
  if (!reader) throw new Error('Missing body')
  let timer: ReturnType<typeof setTimeout> | undefined
  const consume = async () => {
    const chunks: Uint8Array[] = []
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) return new TextDecoder().decode(Buffer.concat(chunks))
      size += value.byteLength
      if (size > 4096) throw new Error('Body too large')
      chunks.push(value)
    }
  }
  try {
    return await Promise.race([consume(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Body timeout')), 5000)
    })])
  } finally {
    clearTimeout(timer)
    void reader.cancel().catch(() => undefined)
  }
}
