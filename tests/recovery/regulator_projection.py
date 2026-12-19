"""Produce a SELECT-only historical projection for private, read-only inspection."""
from pathlib import Path
import hashlib


def build():
    root = Path(__file__).resolve().parents[2]
    source = (root / "supabase/migrations/20260924162000_regulator_evidence_depth_backfill.sql").read_bytes()
    if hashlib.sha1(b"blob %d\0" % len(source) + source).hexdigest() != "286e62cbb63b77b23b9211ad8de53683d15ee0c4":
        raise ValueError("unexpected migration source")
    sql = source.decode()
    projection = sql.split(")\nselect\n", 1)[1].split("\n  );", 1)[0]
    projection = projection.replace("public.regulatory_market_access_primary_sources ps", "candidate_sources ps")
    projection = projection.replace("public.source_registry sr", "candidate_registry sr")
    projection = projection.replace("public.source_snapshots ss", "candidate_snapshots ss")
    projection = projection.replace("public.jurisdiction_data_depth_evidence e", "empty_target e")
    if ";" in projection or "public." in projection:
        raise ValueError("unexpected projection")
    return """-- Diagnostic projection only. Candidate sources come from later reviews.
begin read only;
set local statement_timeout='30s';
set local time zone 'UTC';
with originals as materialized (
  select e.* from public.jurisdiction_data_depth_evidence e
  where e.dimension_key='regulator' and e.contract_version='2026-09-23.v2'
    and e.verification_status='verified' and e.created_at<'2026-09-25T00:00:00Z'
), candidate_snapshots as (
  select s.* from public.source_snapshots s join originals o
  on s.id=o.source_snapshot_id and s.source_id=o.source_registry_id
  where s.captured_at<=o.verified_at and s.raw_html_hash=encode(sha256(convert_to(
    s.captured_url||chr(10)||s.captured_title||chr(10)||s.captured_text,'UTF8')),'hex')
), candidate_registry as (
  select r.* from public.source_registry r where exists (
    select from originals o where o.source_registry_id=r.id and o.source_url=r.source_url)
), candidate_sources as (
  select o.jurisdiction_key jurisdiction_iso2,o.verified_at,o.effective_from source_effective_date,
    o.evidence_payload->>'authority_name' authority_name,o.evidence_payload->>'authority_url' authority_url,
    o.evidence_payload->>'source_class' source_class,o.evidence_payload->>'source_title' source_title,
    o.evidence_payload->>'jurisdiction_level' jurisdiction_level,o.evidence_payload->>'parent_iso2' parent_iso2,
    s.raw_html_hash source_snapshot_sha256,x.expires_at
  from originals o join candidate_snapshots s on s.id=o.source_snapshot_id
  cross join lateral (
    select min(a.expires_at) expires_at from public.regulatory_market_access_evidence a
    join public.regulatory_market_access_claims c on c.evidence_key=a.evidence_key
      and c.jurisdiction_iso2=a.jurisdiction_iso2 and c.source_snapshot_sha256=a.source_snapshot_sha256
    where a.jurisdiction_iso2=o.jurisdiction_key and a.source_snapshot_sha256=s.raw_html_hash
      and a.created_at<=o.created_at and a.expires_at::date=o.effective_to
    having count(distinct a.expires_at)=1
  ) x
), empty_target as (select * from originals where false),
projected(jurisdiction_key,dimension_key,contract_version,evidence_kind,applicability,
 evidence_payload,evidence_quote,source_registry_id,source_snapshot_id,source_url,
 effective_from,effective_to,verification_status,verified_at) as (
select
""" + projection + """
  )
)
select (select count(*) from originals) review_count,
 (select count(*) from candidate_sources) candidate_count,
 count(distinct p.jurisdiction_key) projected_jurisdictions,
 count(*) filter(where p.contract_version='v2' and
   (to_jsonb(p)-'contract_version') = (select jsonb_object_agg(k,to_jsonb(o)->k)
    from jsonb_object_keys(to_jsonb(p)-'contract_version') k)) as matching_projection,
 count(*) filter(where p.source_registry_id is null or p.source_snapshot_id is null
   or p.source_url is null or p.source_url !~ '^https://') as missing_provenance
from projected p left join originals o using(jurisdiction_key);
rollback;"""


if __name__ == "__main__":
    print(build())
