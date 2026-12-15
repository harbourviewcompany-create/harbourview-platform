import { NextResponse } from 'next/server'
import { getGlobeLiveDataCached } from '@/lib/globe/globeDataServer'

// ISR revalidate made Next prerender this route during `next build`.
// The live query exceeds the 60s static generation budget and fails production.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Cached globe payload for the client GlobeProvider. Replaces a per-visitor
 * browser PostgREST query with a single server-side query shared through the server data cache.
 * Live-data failures normally degrade to neutral checked-in geography. Only an
 * unexpected server failure returns 503, so country routing remains available
 * during Supabase/PostgREST incidents.
 */
export async function GET() {
  try {
    const data = await getGlobeLiveDataCached()
    return NextResponse.json(
      {
        ...data,
        versionedPublication: process.env.HARBOURVIEW_GLOBE_VERSIONED_PUBLICATION === '1',
        degraded: data.signalsUnavailable === true || data.countriesUnavailable === true,
        diagnostics: {
          countrySource: data.countriesUnavailable === true ? 'static' : 'live',
          signalsSource: data.signalsUnavailable === true ? 'unavailable' : 'live',
          countryCount: data.countries.length,
          mappedSignalCountryCount: Object.keys(data.signalsByIso2).length,
          regulatoryTierCount: data.countries.filter((c) => c.regulatoryTier !== null).length,
          coordinateCount: data.countries.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng)).length,
        },
      },
      {
        headers: {
          'Cache-Control': 'no-store',
        },
      },
    )
  } catch (err) {
    console.error('[api/globe] live data failure:', err)
    return NextResponse.json(
      {
        countries: [],
        signalsByIso2: {},
        unmappedSignalCountries: {},
        degraded: true,
        error: 'globe_live_data_unavailable',
      },
      {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': '3',
        },
      },
    )
  }
}
