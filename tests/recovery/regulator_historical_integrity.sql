-- Read-only historical reconstruction. No row payloads leave PostgreSQL.
-- Mirror source-engine-fetch/index.ts and the SELECT of 20260924162000.
-- The backfill stores source_title in evidence_quote and casts expiry to date.
-- That projection loses time-of-day. Do not fabricate a source expiry timestamp.
begin read only;
set local statement_timeout='30s';
set local time zone 'UTC';
with reviews as materialized (
 select e.* from public.jurisdiction_data_depth_evidence e
 where dimension_key='regulator' and verification_status='verified'
 and contract_version='2026-09-23.v2' and created_at<'2026-09-25T00:00:00Z'
), reconstructed as (
 select e.jurisdiction_key, e.source_registry_id, e.source_snapshot_id,
   e.evidence_payload->>'authority_url' authority_url,
   e.evidence_payload->>'source_title' source_title,
   e.evidence_payload->>'source_class' source_class,
   jsonb_build_object('authority_name',e.evidence_payload->>'authority_name',
     'authority_url',e.evidence_payload->>'authority_url',
     'source_class',e.evidence_payload->>'source_class',
     'source_title',e.evidence_payload->>'source_title',
     'jurisdiction_level',e.evidence_payload->>'jurisdiction_level',
     'parent_iso2',e.evidence_payload->>'parent_iso2') payload,
   encode(sha256(convert_to(s.captured_url||chr(10)||s.captured_title||chr(10)||s.captured_text,'UTF8')),'hex') digest
 from reviews e join public.source_snapshots s on s.id=e.source_snapshot_id
), checked as (
 select e.jurisdiction_key, e.source_url, s.fetch_status,
   s.captured_url=e.source_url same_url,
   position(e.evidence_quote in s.captured_text)>0 quote_in_body,
   s.raw_html_hash=p.digest digest_ok,
   p.digest=s.raw_html_hash and p.authority_url=r.source_url and e.source_url=r.source_url
   and r.source_url ~ '^https://' and p.source_class='primary_regulator'
   and p.payload=e.evidence_payload and p.source_title=e.evidence_quote
   and e.evidence_kind='authority_statement' and e.applicability='applicable'
   and e.effective_to>e.verified_at and s.captured_at<=e.verified_at
   and e.verified_at<'2026-09-25T00:00:00Z' as consistent
 from reviews e join reconstructed p using(jurisdiction_key,source_registry_id,source_snapshot_id)
 join public.source_registry r on r.id=e.source_registry_id
 join public.source_snapshots s on s.id=e.source_snapshot_id and s.source_id=r.id
)
select (select count(*) from reviews) review_rows,count(*) joined_rows,
 count(distinct jurisdiction_key) jurisdictions,
 count(distinct lower(trim(trailing '/' from source_url))) urls,
 count(*) filter(where digest_ok) composite_matches,
 count(*) filter(where consistent) consistent_rows,
 count(*) filter(where same_url) exact_capture_urls,
 count(*) filter(where quote_in_body) titles_in_body,
 count(*) filter(where consistent and same_url and fetch_status='success') strict_status
from checked;
rollback;
