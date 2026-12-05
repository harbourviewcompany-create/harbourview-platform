/* eslint-disable */
// @ts-nocheck — Staging queue (operator)
'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Pill,
  Spinner,
  truncate,
  fmtDate,
  inCannabisScope,
} from '@/components/admin/panels/shared'

function asArray(x) {
  if (Array.isArray(x)) return x
  if (x && Array.isArray(x.data)) return x.data
  return []
}

function AcceptedEvidenceSearch({ onOpen }) {
  const [query, setQuery] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const pending = useRef(false)

  const search = async (term, after = null) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch('/api/admin/snapshot-review', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'search_accepted', query: term, after, limit: 10 }),
      })
      const body = await res.json()
      if (!res.ok || !Array.isArray(body.result?.items)) throw new Error(body.error || 'Search unavailable')
      setActiveQuery(term)
      setResult(body.result)
    } catch (e) {
      setError(e.message || 'Search unavailable')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <section className="card-section">
      <div className="card-section-title">Accepted internal evidence</div>
      <p style={{ fontSize: 12, marginBottom: 8 }}>
        Search reviewed titles and summaries. Results retain their source provenance and publication hold.
        Internal acceptance is not independent factual certification.
      </p>
      <form onSubmit={(e) => { e.preventDefault(); search(query) }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input aria-label="Search accepted evidence" value={query} maxLength={200}
          disabled={busy} onChange={(e) => setQuery(e.target.value)} placeholder="Title or summary; blank lists accepted evidence" />
        <button className="btn btn-gold btn-sm" disabled={busy} type="submit">Search</button>
      </form>
      {busy && <p role="status">Checking reviewed evidence…</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
          {!result.items.length && <p>No accepted evidence matches this search.</p>}
          {result.items.map((item) => (
            <article key={item.staging_id} style={{ borderBottom: '1px solid #1A2640', paddingBottom: 10 }}>
              <strong>{item.title || 'Untitled source'}</strong>
              <p style={{ fontSize: 12 }}>{item.summary}</p>
              <p style={{ fontSize: 11, overflowWrap: 'anywhere' }}>{item.source_url}</p>
              <p style={{ fontSize: 11 }}>Captured {fmtDate(item.captured_at)} · Reviewed {fmtDate(item.reviewed_at)} · Publication held</p>
              <button className="btn btn-ghost btn-sm" onClick={() => onOpen({
                id: item.staging_id, proposed_title: item.title, source_system: 'source_engine',
                status: 'needs_review', importer_version: 'hv-extract-review-v1',
              })}>Inspect original evidence</button>
            </article>
          ))}
          {result.next_cursor && <button className="btn btn-ghost btn-sm"
            onClick={() => search(activeQuery, result.next_cursor)} disabled={busy}>Next page</button>}
        </div>
      )}
    </section>
  )
}

export function Staging({ api, toast }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [statusFilter, setStatusFilter] = useState('pending') // pending | approved | rejected | all
  const [scopeMode, setScopeMode] = useState('in_scope')
  const [selected, setSelected] = useState(new Set())
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState(null)
  const [reviewReceipt, setReviewReceipt] = useState(null)
  const [reviewReason, setReviewReason] = useState('')
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewReady, setReviewReady] = useState(false)
  const [reviewError, setReviewError] = useState(null)
  const detailGeneration = useRef(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const parts = [
        'select=id,proposed_title,proposed_country_iso,source_system,status,created_at,importer_version',
        'order=created_at.desc',
        'limit=300',
        statusFilter !== 'all' ? `status=eq.${statusFilter}` : null,
      ].filter(Boolean).join('&')
      setRows(asArray(await api.get('hv_import_staging', parts)))
      setSelected(new Set())
    } catch (e) {
      setError(e.message || String(e))
      setRows([])
      toast?.({ type: 'error', text: e.message || 'Staging load failed' })
    }
    setLoading(false)
  }, [api, statusFilter, toast])

  useEffect(() => { load() }, [load])

  const scoped = useMemo(() => {
    return rows.filter((r) => {
      const text = `${r.proposed_title || ''} ${r.source_system || ''} ${r.proposed_country_iso || ''}`
      const inScope = inCannabisScope(text)
      if (r.status === 'needs_review') return true
      if (scopeMode === 'in_scope') return inScope
      if (scopeMode === 'oos') return !inScope
      return true
    })
  }, [rows, scopeMode])

  const counts = useMemo(() => {
    const pending = rows.filter((r) => r.status === 'pending').length
    const oosPending = rows.filter(
      (r) => r.status === 'pending' && !inCannabisScope(`${r.proposed_title || ''}`),
    ).length
    return { pending, oosPending, visible: scoped.length }
  }, [rows, scoped])

  const isHeld = (r) => r.status === 'needs_review' || r.importer_version === 'hv-extract-review-v1'

  const reviewRequest = async (body) => {
    const res = await fetch('/api/admin/snapshot-review', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'review_unavailable')
    return data.result
  }

  const closeDetail = () => {
    detailGeneration.current++
    setDetail(null)
    setReviewReady(false)
  }

  const openDetail = async (row) => {
    const generation = ++detailGeneration.current
    setDetail(row)
    setDetailLoading(true)
    setDetailError(null)
    setReviewReceipt(null)
    setReviewReason('')
    setReviewError(null)
    setReviewReady(false)
    setReviewBusy(false)
    try {
      if (isHeld(row)) {
        const evidence = await reviewRequest({ action: 'evidence', stagingId: row.id })
        if (generation !== detailGeneration.current) return
        if (!evidence || evidence.id !== row.id || typeof evidence.captured_text !== 'string')
          throw new Error('Original evidence unavailable')
        setDetail((current) => current?.id === row.id ? { ...current, ...evidence } : current)
        setReviewReceipt(evidence.receipt)
        setReviewReady(true)
      } else {
        const records = asArray(await api.get('hv_import_staging',
          `select=id,source_record_id,source_url,raw_payload,normalized_payload,normalized_hash,review_note&id=eq.${encodeURIComponent(row.id)}&limit=1`))
        if (records.length !== 1 || records[0].id !== row.id) throw new Error('Evidence details unavailable')
        if (generation !== detailGeneration.current) return
        setDetail((current) => current?.id === row.id ? { ...current, ...records[0] } : current)
      }
    } catch (e) {
      if (generation === detailGeneration.current) setDetailError(e.message || 'Evidence details unavailable')
    } finally {
      if (generation === detailGeneration.current) setDetailLoading(false)
    }
  }

  const recordDecision = async (decision) => {
    if (!detail || !reviewReady || reviewReceipt || reviewBusy || detailLoading || detailError ||
        !/^[0-9a-f]{64}$/.test(detail.normalized_hash || '') ||
        reviewReason.trim().length < 20 || reviewReason.trim().length > 2000) return
    const generation = detailGeneration.current
    setReviewBusy(true)
    setReviewError(null)
    try {
      await reviewRequest({ action: 'decide', stagingId: detail.id,
        expectedHash: detail.normalized_hash, decision, reason: reviewReason.trim() })
      const receipt = await reviewRequest({ action: 'get', stagingId: detail.id })
      if (generation !== detailGeneration.current) return
      if (!receipt) throw new Error('Review receipt unavailable')
      setReviewReceipt(receipt)
      toast?.({ type: 'success', text: 'Review decision recorded; publication remains blocked.' })
    } catch (e) {
      if (generation === detailGeneration.current) {
        setReviewError(e.message || 'Review unavailable')
        setReviewReady(false)
      }
    } finally {
      if (generation === detailGeneration.current) setReviewBusy(false)
    }
  }

  const toggle = (id) => {
    if (rows.some((r) => r.id === id && isHeld(r))) return
    setSelected((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  const patchMany = async (ids, status) => {
    // A held candidate is not an approved normalized signal. The separate
    // governed review transition is not yet enabled; no generic status patch.
    ids = ids.filter((id) => rows.some((r) => r.id === id && !isHeld(r)))
    if (!ids.length) return
    const idSet = new Set(ids)
    const snapshot = rows
    setRows((prev) =>
      prev.map((r) => (idSet.has(r.id) ? { ...r, status } : r)),
    )
    setSelected(new Set())
    if (detail && idSet.has(detail.id)) {
      setDetail({ ...detail, status })
    }
    setBusy(true)
    try {
      const chunk = 200
      let total = 0
      for (let i = 0; i < ids.length; i += chunk) {
        const slice = ids.slice(i, i + chunk)
        await api.patchBulk('hv_import_staging', slice, { status })
        total += slice.length
      }
      toast?.({ type: 'success', text: `Set ${total} → ${status}` })
      load()
    } catch (e) {
      setRows(snapshot)
      toast?.({ type: 'error', text: e.message || 'Bulk update failed — reverted' })
    }
    setBusy(false)
  }

  const approveSelected = () => patchMany([...selected], 'approved')
  const rejectSelected = () => patchMany([...selected], 'rejected')
  const approveInScopePending = () => {
    const ids = scoped
      .filter((r) => r.status === 'pending' && inCannabisScope(r.proposed_title || ''))
      .map((r) => r.id)
    return patchMany(ids, 'approved')
  }
  const rejectOosPending = () => {
    const ids = rows
      .filter((r) => r.status === 'pending' && !inCannabisScope(r.proposed_title || ''))
      .map((r) => r.id)
    return patchMany(ids, 'rejected')
  }

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="card-section">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 }}>
          <div className="card-section-title" style={{ margin: 0, flex: 1 }}>Staging queue</div>
          <button className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>Refresh</button>
          <a className="btn btn-ghost btn-sm" href="/admin/actions">Run ingest RPCs →</a>
        </div>
        <p style={{ fontSize: 12, color: '#6A7E9B', marginBottom: 10, lineHeight: 1.5 }}>
          Review imported snapshot rows before they feed signals / intel. Approve in-scope commercial items;
          reject consumer SEO and out-of-scope noise.
        </p>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          {[
            ['pending', 'Pending'],
            ['needs_review', 'Evidence review hold'],
            ['approved', 'Approved'],
            ['rejected', 'Rejected'],
            ['all', 'All'],
          ].map(([k, label]) => (
            <button
              key={k}
              className={`btn btn-sm ${statusFilter === k ? 'btn-gold' : 'btn-ghost'}`}
              onClick={() => setStatusFilter(k)}
            >
              {label}
            </button>
          ))}
          <span style={{ width: 8 }} />
          {[
            ['in_scope', 'In scope'],
            ['oos', 'OOS'],
            ['all', 'All scopes'],
          ].map(([k, label]) => (
            <button
              key={k}
              className={`btn btn-sm ${scopeMode === k ? 'btn-gold' : 'btn-ghost'}`}
              onClick={() => setScopeMode(k)}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10, fontSize: 12, color: '#8A9BB5' }}>
          <span>{counts.visible} visible</span>
          <span>·</span>
          <span>{counts.pending} pending in load</span>
          <span>·</span>
          <span style={{ color: '#E8A0A0' }}>{counts.oosPending} OOS pending</span>
          <span>·</span>
          <span>{selected.size} selected</span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set(scoped.filter((r) => !isHeld(r)).map((r) => r.id)))}>
            Select visible
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>Clear</button>
          <button className="btn btn-gold btn-sm" disabled={busy || !selected.size} onClick={approveSelected}>
            Approve selected
          </button>
          <button
            className="btn btn-sm"
            style={{ background: '#5A2020', color: '#FFB3B3', border: 'none' }}
            disabled={busy || !selected.size}
            onClick={rejectSelected}
          >
            Reject selected
          </button>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={approveInScopePending}>
            Approve all in-scope pending
          </button>
          <button
            className="btn btn-sm"
            style={{ background: '#3A1515', color: '#FFB3B3', border: '1px solid #5A2020' }}
            disabled={busy}
            onClick={rejectOosPending}
          >
            Reject all OOS pending
          </button>
        </div>

        {error && (
          <div className="alert alert-error" style={{ marginBottom: 10, fontSize: 12 }}>
            {error}
          </div>
        )}

        {loading ? (
          <div style={{ padding: 32, textAlign: 'center' }}><Spinner size={28} /></div>
        ) : scoped.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: '#6A7E9B', fontSize: 13 }}>
            No staging rows for this filter.
            <div style={{ marginTop: 8 }}>
              <a className="btn btn-ghost btn-sm" href="/admin/actions">Ingest via Actions →</a>
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 32 }}></th>
                  <th>Title</th>
                  <th>Country</th>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {scoped.map((r) => {
                  const oos = !inCannabisScope(r.proposed_title || '')
                  return (
                    <tr key={r.id} style={{ opacity: oos ? 0.55 : 1 }}>
                      <td>
                        <input type="checkbox" disabled={isHeld(r)} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                      </td>
                      <td>
                        <div style={{ fontSize: 12, maxWidth: 320 }}>{truncate(r.proposed_title, 100)}</div>
                        {oos && <Pill type="red">OOS</Pill>}
                      </td>
                      <td style={{ fontSize: 11 }}>{r.proposed_country_iso || '—'}</td>
                      <td style={{ fontSize: 11 }}>{truncate(r.source_system, 24)}</td>
                      <td>
                        <Pill type={r.status === 'approved' ? 'green' : r.status === 'rejected' ? 'red' : 'warn'}>
                          {r.status || '—'}
                        </Pill>
                      </td>
                      <td style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{fmtDate(r.created_at)}</td>
                      <td>
                        <button className="btn btn-ghost btn-sm" onClick={() => openDetail(r)}>View</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AcceptedEvidenceSearch onOpen={openDetail} />

      {detail && (
        <div
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 80,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}
          onClick={closeDetail}
        >
          <div
            className="card-section"
            style={{ maxWidth: 520, width: '100%', maxHeight: '80vh', overflow: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="card-section-title">{truncate(detail.proposed_title, 80)}</div>
            <div style={{ fontSize: 12, color: '#8A9BB5', marginBottom: 10 }}>
              {detail.proposed_country_iso} · {detail.source_system} · {detail.status}
            </div>
            <pre style={{
              fontSize: 10, background: '#0D1527', padding: 10, borderRadius: 6,
              border: '1px solid #1A2640', overflow: 'auto', maxHeight: 280,
            }}>
              {detailLoading ? 'Loading evidence…' : detailError ? detailError : JSON.stringify({ source_record_id: detail.source_record_id, source_url: detail.source_url, raw_payload: detail.raw_payload, normalized_payload: detail.normalized_payload, review_note: detail.review_note }, null, 2)}
            </pre>
            {isHeld(detail) && reviewReady && typeof detail.captured_text === 'string' && (
              <div style={{ marginTop: 12 }}>
                <strong>Original captured source — {fmtDate(detail.captured_at)}</strong>
                <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', overflow: 'auto', maxHeight: 320, fontSize: 12 }}>{detail.captured_text}</pre>
              </div>
            )}
            {isHeld(detail) && (
              <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
                <p style={{ fontSize: 12 }}>Review decisions are permanent audit records. Internal acceptance does not publish or release the candidate.</p>
                {reviewError && <p role="alert">{reviewError} — reopen the evidence to refresh its review status.</p>}
                {reviewReceipt ? (
                  <div style={{ fontSize: 12 }}>
                    <strong>{reviewReceipt.decision === 'accept_internal' ? 'Accepted for internal use' : 'Rejected'}</strong>
                    <p>{reviewReceipt.reason}</p>
                    <p>Reviewer: {reviewReceipt.reviewer_id}</p>
                    <p>{fmtDate(reviewReceipt.decided_at)}</p>
                  </div>
                ) : (
                  <>
                    <label htmlFor="snapshot-review-reason">Decision rationale (20–2,000 characters)</label>
                    <textarea id="snapshot-review-reason" rows={4} maxLength={2000} value={reviewReason}
                      disabled={!reviewReady || reviewBusy} onChange={(e) => setReviewReason(e.target.value)} />
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button className="btn btn-gold btn-sm"
                        disabled={!reviewReady || reviewBusy || detailLoading || Boolean(detailError) || reviewReason.trim().length < 20}
                        onClick={() => recordDecision('accept_internal')}>Accept for internal use</button>
                      <button className="btn btn-ghost btn-sm"
                        disabled={!reviewReady || reviewBusy || detailLoading || Boolean(detailError) || reviewReason.trim().length < 20}
                        onClick={() => recordDecision('reject')}>Record rejection</button>
                    </div>
                  </>
                )}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button disabled={isHeld(detail) || detailLoading || Boolean(detailError)} className="btn btn-gold btn-sm" onClick={() => { patchMany([detail.id], 'approved'); setDetail(null) }}>
                Approve
              </button>
              <button disabled={isHeld(detail) || detailLoading || Boolean(detailError)} className="btn btn-sm" style={{ background: '#5A2020', color: '#FFB3B3', border: 'none' }}
                onClick={() => { patchMany([detail.id], 'rejected'); setDetail(null) }}>
                Reject
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setDetail(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
