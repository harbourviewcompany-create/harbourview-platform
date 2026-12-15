import type { GlobeCountryMarker, GlobeLiveData } from './supabaseGlobeData'

export const MAX_SNAPSHOT_AGE_MS = 180_000
export const SNAPSHOT_POLL_MS = 60_000
export const SNAPSHOT_MIN_INTERVAL_MS = 15_000

function fresh(observedAt: number | undefined, now: number): boolean {
  return typeof observedAt === 'number' && Number.isFinite(observedAt) && observedAt <= now + 5_000 && now - observedAt < MAX_SNAPSHOT_AGE_MS
}

function neutral(country: GlobeCountryMarker): GlobeCountryMarker {
  if (country.regulatoryTier === null && country.regulatoryTierProvenance === null) return country
  return { ...country, regulatoryTier: null, regulatoryTierProvenance: null }
}

export function expireGlobeSnapshot(data: GlobeLiveData, now: number): GlobeLiveData {
  const countryStale = data.countriesUnavailable === true || !fresh(data.countriesObservedAt, now)
  const signalStale = data.signalsUnavailable === true || !fresh(data.signalsObservedAt, now)
  let changed = false
  const countries = data.countries.map(country => {
    const expiry = country.regulatoryTierProvenance === 'legacy'
      ? country.regulatoryTierLegacyExpiresAt : country.regulatoryTierExpiresAt
    const valid = typeof expiry === 'string' && Number.isFinite(Date.parse(expiry)) && Date.parse(expiry) > now
    const next = countryStale || (country.regulatoryTier !== null && !valid) ? neutral(country) : country
    changed ||= next !== country
    return next
  })
  if (!changed && (!signalStale || (!Object.keys(data.signalsByIso2).length && !Object.keys(data.unmappedSignalCountries).length)) && countryStale === Boolean(data.countriesUnavailable) && signalStale === Boolean(data.signalsUnavailable)) return data
  return { ...data, countries: changed ? countries : data.countries, countriesUnavailable: countryStale,
    signalsUnavailable: signalStale, signalsByIso2: signalStale ? {} : data.signalsByIso2,
    unmappedSignalCountries: signalStale ? {} : data.unmappedSignalCountries }
}

/** Observations order snapshots, not database commits. Events never mutate the authoritative state. */
export function reconcileGlobeSnapshot(previous: GlobeLiveData, incoming: GlobeLiveData, now: number): GlobeLiveData {
  const countriesNew = fresh(incoming.countriesObservedAt, now) &&
    (incoming.countriesObservedAt ?? -1) > (previous.countriesObservedAt ?? -1) && !incoming.countriesUnavailable
  const signalsNew = fresh(incoming.signalsObservedAt, now) &&
    (incoming.signalsObservedAt ?? -1) > (previous.signalsObservedAt ?? -1) && !incoming.signalsUnavailable
  const countriesUnavailable = incoming.countriesUnavailable === true || (countriesNew ? false : previous.countriesUnavailable)
  const signalsUnavailable = incoming.signalsUnavailable === true || (signalsNew ? false : previous.signalsUnavailable)
  const merged: GlobeLiveData = {
    countries: countriesNew ? incoming.countries : previous.countries.length ? previous.countries : incoming.countries.map(neutral),
    countriesObservedAt: countriesNew ? incoming.countriesObservedAt : previous.countriesObservedAt,
    countriesUnavailable,
    signalsByIso2: signalsNew ? incoming.signalsByIso2 : previous.signalsByIso2,
    unmappedSignalCountries: signalsNew ? incoming.unmappedSignalCountries : previous.unmappedSignalCountries,
    signalsObservedAt: signalsNew ? incoming.signalsObservedAt : previous.signalsObservedAt,
    signalsUnavailable,
  }
  return expireGlobeSnapshot(merged, now)
}
