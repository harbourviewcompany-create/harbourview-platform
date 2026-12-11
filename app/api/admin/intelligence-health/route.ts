// app/api/admin/intelligence-health/route.ts
// Operations dashboard for the intelligence pipeline.
// Infrastructure metrics + product-outcome check (Stage G).
// Secured by CRON_SECRET (ops-team access only).

import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { SUPABASE_DB_SCHEMA } from '@/lib/supabase/env'
import {
  summarizeOutcome,
  type IntelligenceOutcome,
} from '@/lib/signals/intelligenceHealth'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization')
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false }, db: { schema: SUPABASE_DB_SCHEMA } },
  )

  // Product outcomes use public schema RPC (service role, no schema override).
  const publicClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  )

  // Privileged aggregate only; do not expose private job identifiers or vector contents.
  const integrityRpc = await publicClient.schema('api').rpc('hv_artifact_embedding_integrity_v2')
  const integrity = integrityRpc.data as Record<string, unknown> | null
  const countFields = ['completed_jobs', 'completed_without_current_row', 'distinct_artifacts_missing_current_row'] as const
  if (integrityRpc.error || !integrity || !countFields.every(k => Number.isSafeInteger(integrity[k]) && Number(integrity[k]) >= 0) ||
      typeof integrity.checked_at !== 'string' || !Number.isFinite(Date.parse(integrity.checked_at)) ||
      Number(integrity.completed_without_current_row) > Number(integrity.completed_jobs) ||
      Number(integrity.distinct_artifacts_missing_current_row) > Number(integrity.completed_without_current_row) ||
      integrity.status !== (Number(integrity.completed_without_current_row) > 0 ? 'critical' :
        Number(integrity.completed_jobs) === 0 ? 'unknown' : 'no_missing_current_rows_observed')) {
    return NextResponse.json({ ok: false, status: 'unknown', error: 'embedding_integrity_unavailable' }, { status: 503 })
  }

  const stale24h = new Date(Date.now() - 24 * 3_600_000).toISOString()
  const stale7d  = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const stale30d = new Date(Date.now() - 30 * 86_400_000).toISOString()

  // Keep query failures distinct from measured zeroes. This endpoint is an
  // operational health check, not a best-effort presentation feed.
  const results = await Promise.all([
    supabase.from('source_snapshots').select('*', { count: 'exact', head: true })
      .eq('processing_status', 'pending_extraction'),
    supabase.from('source_snapshots').select('*', { count: 'exact', head: true })
      .eq('processing_status', 'pending_extraction')
      .lt('captured_at', stale24h),
    supabase.from('source_registry').select('*', { count: 'exact', head: true }),
    supabase.from('source_registry').select('*', { count: 'exact', head: true })
      .eq('is_active', true).eq('crawl_allowed', true),
    supabase.from('source_registry').select('*', { count: 'exact', head: true })
      .eq('network_status', 'offline'),
    supabase.from('source_registry').select('*', { count: 'exact', head: true })
      .eq('network_status', 'degraded'),
    supabase.from('source_registry')
      .select('id, source_name, iso, consecutive_failures, last_error_log, next_crawl_at')
      .gt('consecutive_failures', 3)
      .order('consecutive_failures', { ascending: false })
      .limit(20),
    supabase.from('crawl_domain_circuit_state')
      .select('domain, failure_count, state, updated_at')
      .eq('state', 'open')
      .order('failure_count', { ascending: false })
      .limit(20),
    supabase.from('hv_regulatory_trajectory')
      .select('iso, trajectory, sentiment_score, period_end')
      .order('period_end', { ascending: false })
      .limit(50),
    supabase.from('ia_signals').select('*', { count: 'exact', head: true })
      .gte('detected_at', stale7d.slice(0, 10)),
    publicClient.rpc('hv_intelligence_outcome_check'),
    publicClient.from('signal_decision_events').select('*', { count: 'exact', head: true })
      .gte('created_at', stale7d),
    publicClient.from('autonomy_policies').select('*', { count: 'exact', head: true }),
    publicClient.from('source_yield_metrics').select('*', { count: 'exact', head: true }),
    supabase.from('source_snapshots').select('*', { count: 'exact', head: true })
      .eq('processing_status', 'pending').eq('fetch_status', 'success'),
    supabase.from('source_snapshots').select('*', { count: 'exact', head: true })
      .gte('captured_at', stale30d),
    supabase.from('source_snapshots').select('*', { count: 'exact', head: true })
      .eq('fetch_status', 'extract_failed').eq('processing_status', 'promoted'),
    supabase.from('source_snapshots').select('*', { count: 'exact', head: true })
      .eq('fetch_status', 'success').is('captured_text', null),
  ] as const)

  const [
    { count: pendingExtraction },
    { count: staleExtraction },
    { count: totalSources },
    { count: activeSources },
    { count: offlineSources },
    { count: degradedSources },
    { data: topFailers },
    { data: circuitRows },
    { data: trajectoryRows },
    { count: signalCount7d },
    outcomeRpc,
    { count: decisionEvents7d },
    { count: autonomyPoliciesCount },
    { count: sourceYieldMetricsCount },
    { count: pendingCaptureProcessing },
    { count: captures30d },
    { count: failedButPromoted },
    { count: successWithNullText },
  ] = results

  const metricNames = ['pending_extraction', 'stale_extraction', 'total_sources', 'active_sources',
    'offline_sources', 'degraded_sources', 'top_failing_sources', 'circuit_breakers', 'trajectory',
    'signals_7d', 'product_outcome', 'decision_events_7d', 'autonomy_policies', 'source_yield_metrics',
    'pending_capture_processing', 'captures_30d', 'failed_but_promoted', 'success_with_null_text']
  const failed = results.flatMap((result, i) => result.error ? [metricNames[i]] : [])
  const requiredCounts = [pendingExtraction, staleExtraction, totalSources, activeSources, offlineSources,
    degradedSources, signalCount7d, decisionEvents7d, autonomyPoliciesCount, sourceYieldMetricsCount,
    pendingCaptureProcessing, captures30d, failedButPromoted, successWithNullText]
  if (failed.length || requiredCounts.some(count => count == null) || !outcomeRpc.data) {
    return NextResponse.json({ ok: false, status: 'unknown', error: 'health_metrics_unavailable',
      failed_metrics: failed }, { status: 503 })
  }

  // Traverse all active sources with a stable, unique ordering and a bounded
  // page size. Never publish a partial count after a failed or truncated page.
  const isoSet = new Set<string>()
  const seenIds = new Set<string>()
  let expected: number | null = null
  const pageSize = 500
  for (let offset = 0; offset < 100_000;) {
    const page = await supabase.from('source_registry').select('id, iso', { count: 'exact' })
      .eq('is_active', true).order('id', { ascending: true }).range(offset, offset + pageSize - 1)
    if (page.error || page.count == null || !page.data || page.count > 100_000 ||
        (expected != null && page.count !== expected)) {
      return NextResponse.json({ ok: false, status: 'unknown', error: 'source_coverage_unavailable' }, { status: 503 })
    }
    expected = page.count
    for (const row of page.data) {
      if (seenIds.has(row.id)) {
        return NextResponse.json({ ok: false, status: 'unknown', error: 'source_coverage_unavailable' }, { status: 503 })
      }
      seenIds.add(row.id)
      if (row.iso) isoSet.add(row.iso)
    }
    offset += page.data.length
    if (offset === expected) break
    if (!page.data.length || offset > expected) {
      return NextResponse.json({ ok: false, status: 'unknown', error: 'source_coverage_unavailable' }, { status: 503 })
    }
  }
  if (seenIds.size !== expected) {
    return NextResponse.json({ ok: false, status: 'unknown', error: 'source_coverage_unavailable' }, { status: 503 })
  }

  const { data: crawlTimes, error: crawlError } = await supabase
    .from('source_registry')
    .select('next_crawl_at, network_status')
    .eq('is_active', true)
    .not('next_crawl_at', 'is', null)
    .order('next_crawl_at', { ascending: false })
    .limit(1)

  if (crawlError) {
    return NextResponse.json({ ok: false, status: 'unknown', error: 'crawl_schedule_unavailable' }, { status: 503 })
  }

  const lastCrawlAt = crawlTimes?.[0]?.next_crawl_at ?? null

  let product_outcome: IntelligenceOutcome | null = null
  let product_summary: string | null = null
  if (!outcomeRpc.error && outcomeRpc.data) {
    product_outcome = outcomeRpc.data as IntelligenceOutcome
    product_summary = summarizeOutcome(product_outcome)
  }

  return NextResponse.json({
    ok: true,
    product_outcome,
    product_summary,
    embedding_integrity: {
      checked_at: integrity.checked_at,
      status: integrity.status,
      completed_jobs: integrity.completed_jobs,
      completed_without_current_row: integrity.completed_without_current_row,
      distinct_artifacts_missing_current_row: integrity.distinct_artifacts_missing_current_row,
      note: 'Current row presence is not verification of vector quality or completeness.',
    },
    product_outcome_error: outcomeRpc.error?.message ?? null,
    snapshot_backlog: {
      pending_extraction: pendingExtraction ?? 0,
      pending_capture_processing: pendingCaptureProcessing ?? 0,
      stale_over_24h:     staleExtraction ?? 0,
    },
    // Diagnostic indicators, not verdicts on individual evidence records.
    snapshot_quality: {
      captures_30d: captures30d,
      capture_activity: captures30d === 0 ? 'no_captures_30d' : 'captures_observed',
      extraction_failed_and_promoted: failedButPromoted,
      success_with_null_text: successWithNullText,
    },
    sources: {
      total:    totalSources ?? 0,
      active:   activeSources ?? 0,
      offline:  offlineSources ?? 0,
      degraded: degradedSources ?? 0,
      jurisdictions_covered: isoSet.size,
      last_crawl_scheduled:  lastCrawlAt,
    },
    top_failing_sources: (topFailers ?? []).map((r: {
      id: string; source_name: string; iso: string | null;
      consecutive_failures: number | null; last_error_log: string | null; next_crawl_at: string | null;
    }) => ({
      id:                   r.id,
      source_name:          r.source_name,
      iso:                  r.iso,
      consecutive_failures: r.consecutive_failures,
      last_error:           r.last_error_log?.slice(0, 200),
      next_crawl_at:        r.next_crawl_at,
    })),
    circuit_breakers_open: (circuitRows ?? []).map((r: {
      domain: string; failure_count: number | null; state: string; updated_at: string;
    }) => ({
      domain:        r.domain,
      failure_count: r.failure_count,
      updated_at:    r.updated_at,
    })),
    trajectory_summary: (trajectoryRows ?? []).reduce<Record<string, string>>((acc: Record<string, string>, r: {
      iso: string; trajectory: string; sentiment_score: number | null; period_end: string;
    }) => {
      if (!acc[r.iso]) acc[r.iso] = r.trajectory
      return acc
    }, {}),
    signals_last_7d: signalCount7d ?? 0,
    signal_engine: {
      decision_events_7d: decisionEvents7d ?? 0,
      autonomy_policies_count: autonomyPoliciesCount ?? 0,
      source_yield_metrics_count: sourceYieldMetricsCount ?? 0,
      note: 'Counts require migrations 20260923120000 / 20260923140000 / 20260923160000 applied.',
    },
    generated_at:    new Date().toISOString(),
  })
}
