-- Aggregate-only audit of a private restore. Successors cannot certify the original bytes.
begin read only;
set local statement_timeout='20s';
with recursive reviews as (
 select e.jurisdiction_key,e.source_url,s.source_id,s.captured_at,s.raw_html_hash
 from public.jurisdiction_data_depth_evidence e
 join public.source_snapshots s on s.id=e.source_snapshot_id and s.source_id=e.source_registry_id
 where e.dimension_key='regulator' and e.contract_version='2026-09-23.v2' and e.verification_status='verified' and e.created_at<'2026-09-25T00:00:00Z'
), captures as materialized (
 select source_id,captured_at,captured_url,raw_html_hash,previous_hash,
 lag(raw_html_hash) over (partition by source_id order by captured_at,id) prev,
 lag(captured_at) over (partition by source_id order by captured_at,id) prior_time
 from public.source_snapshots where source_id in (select source_id from reviews)
), chain as (
 select *,0 as depth from reviews
 union all
 select c.jurisdiction_key,c.source_url,c.source_id,n.captured_at,n.raw_html_hash,c.depth+1
 from chain c join captures n on n.source_id=c.source_id and n.prior_time=c.captured_at and n.captured_at>c.captured_at
 and n.captured_url=c.source_url and n.prev=c.raw_html_hash and n.previous_hash=c.raw_html_hash
 where c.depth<1024
)
select count(distinct jurisdiction_key) as reviewed,
 count(distinct jurisdiction_key) filter(where depth>0) as adjacent_link,
 count(distinct jurisdiction_key) filter(where p.source_snapshot_sha256=c.raw_html_hash) as reaches_current,
 max(depth) as max_hops
 from chain c left join public.regulatory_market_access_primary_sources p on p.jurisdiction_iso2=c.jurisdiction_key and p.authority_url=c.source_url and p.source_class='primary_regulator';
rollback;
