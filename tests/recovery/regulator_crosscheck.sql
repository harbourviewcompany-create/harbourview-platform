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
), corroborated as (
 select e.jurisdiction_key,
   bool_or(a.created_at<=e.created_at and a.expires_at::date=e.effective_to) as earlier_expiry,
   bool_or(a.authority_url=e.source_url) as same_authority_url,
   bool_or(a.verified_at=e.verified_at) as same_verified_at,
   bool_or(a.source_effective_date is not distinct from e.effective_from) as same_effective_date,
   bool_or(a.authority_name=e.evidence_payload->>'authority_name') as same_name,
   bool_or(a.created_at<=e.created_at and a.expires_at::date=e.effective_to
     and a.authority_url=e.source_url and a.verified_at=e.verified_at
     and a.source_effective_date is not distinct from e.effective_from
     and a.authority_name=e.evidence_payload->>'authority_name') as same_metadata,
   count(distinct a.expires_at) filter(where a.expires_at::date=e.effective_to) as expiry_options
 from reviews e
 join public.source_snapshots s on s.id=e.source_snapshot_id and s.source_id=e.source_registry_id
 join public.regulatory_market_access_evidence a
   on a.jurisdiction_iso2=e.jurisdiction_key and a.source_snapshot_sha256=s.raw_html_hash
 join public.regulatory_market_access_claims c
   on c.evidence_key=a.evidence_key and c.jurisdiction_iso2=a.jurisdiction_iso2
   and c.source_snapshot_sha256=s.raw_html_hash
 group by e.jurisdiction_key
)
select count(*) as review_count,
 count(*) filter(where consistent and earlier_expiry) as digest_and_earlier_expiry,
 count(*) filter(where consistent and same_authority_url) as same_authority_url,
 count(*) filter(where consistent and same_verified_at) as same_verified_at,
 count(*) filter(where consistent and same_effective_date) as same_effective_date,
 count(*) filter(where consistent and same_name) as same_name,
 count(*) filter(where consistent and same_metadata) as same_metadata,
 count(*) filter(where consistent and expiry_options=1) as unambiguous_expiry_candidate
from checked left join corroborated using(jurisdiction_key);
rollback;
