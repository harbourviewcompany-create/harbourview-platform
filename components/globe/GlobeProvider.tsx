/**
 * components/globe/GlobeProvider.tsx
 *
 * Regulatory heatmap colours are loaded directly from evidence-backed published
 * columns on countries through the public API. Realtime invalidates the snapshot;
 * cached observations retain their original read timestamp.
 */
'use client'

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  type ReactNode,
} from 'react'
import { useGlobeRealtime, type RealtimeStatus } from './useGlobeRealtime'
import { emptyPublication, overlayPublication, publicationCursor } from '@/lib/globe/versioned-publication'
import { acceptCertified,advanceAvailabilityClock,displayCertified,initialAvailability,interruptCertified,isTemporaryPublicationResponse,nextCertifiedDelay } from '@/lib/globe/certified-availability'
import { readDurablePublication, commitDurablePublication } from '@/lib/globe/durable-publication'
import type { GlobeLiveData } from '@/lib/globe/supabaseGlobeData'
import { expireGlobeSnapshot, reconcileGlobeSnapshot, SNAPSHOT_MIN_INTERVAL_MS, SNAPSHOT_POLL_MS } from '@/lib/globe/snapshot-reconciliation'

/** Per-attempt ceiling so a hung /api/globe cannot hold the intro spin forever. */
const FETCH_TIMEOUT_MS = 8000

export async function fetchGlobeBootstrapData(signal?: AbortSignal): Promise<{ data: GlobeLiveData; degraded: boolean; versionedPublication: boolean }> {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  if (signal?.aborted) cancel()
  else signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch('/api/globe', { cache: 'no-store', signal: controller.signal })
    if (!res.ok) throw new Error(`globe fetch failed: ${res.status}`)
    const data = (await res.json()) as GlobeLiveData & { degraded?: boolean; versionedPublication?: boolean }
    return {
      data: {
        countries: data.countries ?? [],
        signalsByIso2: data.signalsByIso2 ?? {},
        unmappedSignalCountries: data.unmappedSignalCountries ?? {},
        signalsUnavailable: data.signalsUnavailable === true,
        countriesUnavailable: data.countriesUnavailable === true,
        countriesObservedAt: data.countriesObservedAt,
        signalsObservedAt: data.signalsObservedAt,
      },
      versionedPublication: data.versionedPublication === true,
      degraded:
        data.degraded === true ||
        data.signalsUnavailable === true ||
        data.countriesUnavailable === true,
    }
  } catch (err) {
    if (controller.signal.aborted) throw new Error(`globe fetch timed out after ${FETCH_TIMEOUT_MS}ms`)
    throw err
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

type GlobeContextType = {
  liveData: GlobeLiveData
  status: RealtimeStatus
  loading: boolean
  loadError: string | null
  degraded: boolean
  loadedAt: number | null
  reconnect: () => void
  /** Re-run the /api/globe bootstrap (used by the degraded-state Retry). */
  reload: () => void
}

/** Exported so surfaces that only need liveData can soft-fall back outside the provider (SSR smoke). */
export const GlobeContext = createContext<GlobeContextType | null>(null)
const EMPTY_DATA: GlobeLiveData = { countries: [], signalsByIso2: {}, unmappedSignalCountries: {} }

export function GlobeProvider({ children }: { children: ReactNode }) {
  const [liveData, setLiveData] = useState<GlobeLiveData>(EMPTY_DATA)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const requestRef = useRef<() => void>(() => {})
  const reload = useCallback(() => requestRef.current(), [])

  // Realtime is an invalidation hint, never a second publication authority.
  // In particular, public-table event rows need not match the api view.
  const { status, reconnect } = useGlobeRealtime(reload)

  useEffect(() => {
    const lifetime = new AbortController()
    let publication = emptyPublication()
    let versioned = false
    let pinsChecked = false
    let publicationHealthy = false
    let availability=initialAvailability()
    const transient=Symbol('temporary publication transport')
    let inFlight = false
    let pending = false
    let lastStart = -Infinity
    let timer: ReturnType<typeof setTimeout> | undefined
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined
    const visible = () => document.visibilityState !== 'hidden'
    const request = () => {
      if (lifetime.signal.aborted) return
      pending = true
      if (inFlight || timer !== undefined || !visible()) return
      const delay = Math.max(0, SNAPSHOT_MIN_INTERVAL_MS - (performance.now() - lastStart))
      timer = setTimeout(() => {
        timer = undefined
        if (lifetime.signal.aborted || !visible() || !pending) return
        pending = false
        inFlight = true
        lastStart = performance.now()
        void fetchGlobeBootstrapData(lifetime.signal).then(async ({ data, versionedPublication }) => {
          if (lifetime.signal.aborted) return
          versioned ||= versionedPublication
          if (!pinsChecked) {
            try {
              const stored=await readDurablePublication()
              if(stored){versioned=true;publication=stored.state}
              pinsChecked=true
            } catch { if(versioned) { publicationHealthy=false } }
          }
          if(lifetime.signal.aborted)return
          if (versioned) {
            const controller=new AbortController()
            const cancel=()=>controller.abort()
            lifetime.signal.addEventListener('abort',cancel,{once:true})
            const timeout=setTimeout(cancel,FETCH_TIMEOUT_MS)
            try {
              const response=await fetch('/api/globe/publication',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(publicationCursor(publication)),signal:controller.signal}).catch(()=>{throw transient})
              if(!response.ok){
                const failure=await response.json().catch(()=>null)
                if(isTemporaryPublicationResponse(response.status,failure))throw transient
                throw Error('versioned publication rejected')
              }
              const delta=await response.json()
              if(lifetime.signal.aborted)return
              publication=(await commitDurablePublication(delta,Date.now())).state
              if(lifetime.signal.aborted)return
              availability=acceptCertified(publication,Date.now(),performance.now())
              publicationHealthy=true
            } catch(error) {
              publicationHealthy=false
              availability=interruptCertified(availability,error===transient)
            } finally {
              clearTimeout(timeout)
              lifetime.signal.removeEventListener('abort',cancel)
            }
          }
          if(lifetime.signal.aborted)return
          const now=Date.now(), accepted=evaluateCertification(now), enabled=versioned
          scheduleDeadline()
          setLiveData(previous=>{
            const reconciled=reconcileGlobeSnapshot(previous,data,now)
            return enabled?overlayPublication(reconciled,accepted,now,previous):reconciled
          })
          setLoadError(versioned&&!publicationHealthy?(accepted?'Showing last certified intelligence; live verification interrupted.':'Certified intelligence unavailable or rejected.'):null)
        }).catch(() => {
          if (!lifetime.signal.aborted) {
            if(versioned){publicationHealthy=false;availability=interruptCertified(availability,false);scheduleDeadline();setLiveData(previous=>overlayPublication(previous,null,Date.now(),previous))}
            setLoadError('Live intelligence reconciliation failed')
          }
        }).finally(() => {
          inFlight = false
          if (lifetime.signal.aborted) return
          setLoading(false)
          if (pending) request()
        })
      }, delay)
    }
    requestRef.current = request
    function evaluateCertification(now:number) {
      const monotonic=performance.now()
      availability=advanceAvailabilityClock(availability,now,monotonic)
      const accepted=displayCertified(availability,now,monotonic)
      if(versioned&&!accepted)publicationHealthy=false
      return accepted
    }
    function refreshExpiry() {
      const now=Date.now(),accepted=evaluateCertification(now),enabled=versioned
      if(enabled&&!accepted)setLoadError('Certified intelligence unavailable or rejected.')
      setLiveData(previous=>{
        const expired=expireGlobeSnapshot(previous,now)
        return enabled?overlayPublication(expired,accepted,now,previous):expired
      })
      scheduleDeadline()
    }
    function scheduleDeadline() {
      if(deadlineTimer!==undefined)clearTimeout(deadlineTimer)
      deadlineTimer=undefined
      if(lifetime.signal.aborted||!visible()||!versioned)return
      const delay=nextCertifiedDelay(availability,Date.now(),performance.now())
      if(delay===null)return
      deadlineTimer=setTimeout(()=>{
        deadlineTimer=undefined
        if(!lifetime.signal.aborted&&visible())refreshExpiry()
      },delay)
    }
    const resume = () => {
      if (visible()) {
        refreshExpiry()
        request()
      } else if(deadlineTimer!==undefined){
        clearTimeout(deadlineTimer)
        deadlineTimer=undefined
      }
    }
    const poll = setInterval(request, SNAPSHOT_POLL_MS)
    const expiry = setInterval(() => {if(visible())refreshExpiry()}, SNAPSHOT_MIN_INTERVAL_MS)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    request()
    return () => {
      lifetime.abort()
      requestRef.current = () => {}
      if (timer !== undefined) clearTimeout(timer)
      if (deadlineTimer !== undefined) clearTimeout(deadlineTimer)
      clearInterval(poll)
      clearInterval(expiry)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [])

  useEffect(() => {
    if (status === 'connected') reload()
  }, [status, reload])

  const degraded = Boolean(loadError || liveData.countriesUnavailable || liveData.signalsUnavailable)
  const loadedAt = liveData.countriesUnavailable ? null : liveData.countriesObservedAt ?? null
  const value = useMemo(
    () => ({ liveData, status, loading, loadError, degraded, loadedAt, reconnect, reload }),
    [liveData, status, loading, loadError, degraded, loadedAt, reconnect, reload]
  )
  return <GlobeContext.Provider value={value}>{children}</GlobeContext.Provider>
}

export function useGlobe() {
  const ctx = useContext(GlobeContext)
  if (!ctx) throw new Error('useGlobe must be used within GlobeProvider')
  return ctx
}
