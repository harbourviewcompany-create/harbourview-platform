'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'

export type RealtimeStatus = 'connected' | 'reconnecting' | 'degraded'
const MAX_RECONNECT_ATTEMPTS = 5
const BACKOFF_BASE_MS = 1000

/** Existing public-table subscriptions are hints, not authoritative row data. */
export function useGlobeRealtime(onChange: () => void) {
  const [status, setStatus] = useState<RealtimeStatus>('reconnecting')
  const onChangeRef = useRef(onChange)
  const reconnectRef = useRef<() => void>(() => {})
  useEffect(() => { onChangeRef.current = onChange }, [onChange])
  const reconnect = useCallback(() => reconnectRef.current(), [])

  useEffect(() => {
    const supabase = createClient()
    let channel: RealtimeChannel | null = null
    let generation = 0
    let stopped = false
    let attempts = 0
    let connected = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const topic = 'globe-realtime-' + Math.random().toString(36).slice(2)
    const clearRetry = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
    }
    async function connect() {
      const current = ++generation
      connected = false
      clearRetry()
      setStatus('reconnecting')
      const old = channel
      channel = null
      if (old) await supabase.removeChannel(old).catch(() => {})
      if (stopped || current !== generation) return
      const hint = () => {
        if (!stopped && current === generation) onChangeRef.current()
      }
      channel = supabase.channel(topic + '-' + current)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'signals' }, hint)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'countries' }, hint)
        .subscribe(subStatus => {
          if (stopped || current !== generation) return
          if (subStatus === 'SUBSCRIBED') {
            connected = true
            clearRetry()
            attempts = 0
            setStatus('connected')
            // Reconcile after every successful subscribe, including reconnect.
            hint()
          } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT' || subStatus === 'CLOSED') {
            connected = false
            if (timer !== undefined) return
            if (attempts >= MAX_RECONNECT_ATTEMPTS) { setStatus('degraded'); return }
            setStatus('reconnecting')
            timer = setTimeout(() => {
              timer = undefined
              void connect()
            }, BACKOFF_BASE_MS * 2 ** attempts++)
          }
        })
    }
    const retry = () => { attempts = 0; void connect() }
    const resume = () => {
      if (document.visibilityState !== 'hidden' && !connected) retry()
    }
    reconnectRef.current = retry
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    void connect()
    return () => {
      stopped = true
      ++generation
      clearRetry()
      reconnectRef.current = () => {}
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
      if (channel) void supabase.removeChannel(channel).catch(() => {})
    }
  }, [])

  return { status, reconnect }
}
