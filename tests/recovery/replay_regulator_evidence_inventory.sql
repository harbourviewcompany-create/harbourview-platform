-- Read-only evidence inventory. No source payloads, hashes or identifiers leave the database.
-- The first predicate mirrors the pinned historical backfill; the strict predicate
-- additionally preserves the current successful-snapshot gate. Neither promotes evidence.
begin read only;
set local statement_timeout='60s';
with candidates as materialized (
  select p.jurisdiction_iso2,s.fetch_status,s.captured_at,s.captured_text,s.captured_url,r.source_url,
    p.source_snapshot_sha256
  from public.regulatory_market_access_primary_sources p
  join public.source_registry r on r.source_url=p.authority_url
  join public.source_snapshots s on s.source_id=r.id and s.raw_html_hash=p.source_snapshot_sha256
  where p.verified_at is not null and p.source_snapshot_sha256 is not null
    and length(p.source_snapshot_sha256)=64 and p.source_class='primary_regulator'
), eligible as (
  select *, (source_snapshot_sha256 ~ '^[0-9a-fA-F]{64}$'
    and captured_at is not null and captured_text is not null and length(captured_text)>0
    and captured_url=source_url and source_url ~ '^https://'
    and fetch_status='success') is_strict
  from candidates
), counts as (
  select count(distinct jurisdiction_iso2) as historical_candidate_jurisdictions,
    count(distinct jurisdiction_iso2) filter(where is_strict) as strict_candidate_jurisdictions,
    count(distinct jurisdiction_iso2) filter(where fetch_status='extracted' and captured_text is not null and length(captured_text)>0) as extracted_review_jurisdictions,
    count(distinct jurisdiction_iso2) filter(where fetch_status='extract_failed' and captured_text is not null and length(captured_text)>0) as extraction_failed_review_jurisdictions,
    count(*) filter(where fetch_status='success' and (captured_text is null or length(captured_text)=0)) as empty_success_rows
  from eligible
), stored as (
  select count(distinct jurisdiction_key) filter(where verification_status='verified' and contract_version='v2') as legacy_verified_jurisdictions,
    count(distinct jurisdiction_key) filter(where verification_status='verified' and contract_version='2026-09-23.v2') as canonical_verified_jurisdictions,
    count(*) filter(where verification_status='verified' and contract_version='v2' and (source_registry_id is null or source_snapshot_id is null or source_url !~ '^https://')) as legacy_bad_provenance_rows
  from public.jurisdiction_data_depth_evidence where dimension_key='regulator'
)
select 'HV002_REGULATOR_EVIDENCE_INVENTORY='||jsonb_build_object(
  'historical_minimum',55,
  'dimensions',(select count(*) from public.jurisdiction_data_depth_dimensions where contract_version='2026-09-23.v2'),
  'primary_source_rows',(select count(*) from public.regulatory_market_access_primary_sources),
  'snapshot_rows',(select count(*) from public.source_snapshots),
  'historical_candidate_jurisdictions',c.historical_candidate_jurisdictions,
  'strict_candidate_jurisdictions',c.strict_candidate_jurisdictions,
  'extracted_review_jurisdictions',c.extracted_review_jurisdictions,
  'extraction_failed_review_jurisdictions',c.extraction_failed_review_jurisdictions,
  'empty_success_rows',c.empty_success_rows,
  'legacy_verified_jurisdictions',s.legacy_verified_jurisdictions,
  'canonical_verified_jurisdictions',s.canonical_verified_jurisdictions,
  'legacy_bad_provenance_rows',s.legacy_bad_provenance_rows,
  'scope','aggregate_diagnostics_not_publication_authority'
)::text from counts c cross join stored s;
rollback;
