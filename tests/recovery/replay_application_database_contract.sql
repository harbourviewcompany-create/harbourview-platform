-- Actual database-facing Globe read contract, not HTTP/browser E2E.
-- Read only; emit aggregate success markers, never rows or JWT secrets.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='60s';
do $contract$
begin
  if (select count(*) from pg_class c cross join lateral pg_options_to_table(c.reloptions) o
      where c.oid in ('api.countries'::regclass,'api.signals'::regclass)
      and o.option_name='security_invoker' and o.option_value='true')<>2 then
    raise exception 'application projection security_invoker contract mismatch';
  end if;
end
$contract$;
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
-- Match lib/globe/supabaseGlobeData.ts, including all freshness columns.
with globe as materialized (
 select iso_alpha2,country_name,lat,lng,opportunity_score,signals_status,
 market_access_status,regulatory_tier,regulatory_tier_needs_review,
 regulatory_tier_last_derived_at,verified_regulatory_tier,
 regulatory_tier_evidence_key,regulatory_tier_verified_at,regulatory_tier_expires_at
 from api.countries
)
select count(*) as anon_country_count
from globe
having count(*)=291 and count(distinct iso_alpha2)=291
 and count(*) filter(where iso_alpha2 is null or country_name is null)=0
\gset
\echo HV002_APP_ANON_COUNTRIES=PASS
with signals as materialized (
 select id,headline,score,cat,country,country_iso2,created_at
 from api.signals where created_at>=now()-interval '30 days'
 order by created_at desc limit 500
)
select count(*) as anon_signal_count from signals
\gset
\echo HV002_APP_ANON_SIGNALS=PASS
reset role;
set local role authenticated;
set local request.jwt.claims='{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001"}';
with globe as materialized (
 select iso_alpha2,country_name,lat,lng,opportunity_score,signals_status,
 market_access_status,regulatory_tier,regulatory_tier_needs_review,
 regulatory_tier_last_derived_at,verified_regulatory_tier,
 regulatory_tier_evidence_key,regulatory_tier_verified_at,regulatory_tier_expires_at
 from api.countries
)
select count(*) as authenticated_country_count from globe
having count(*)=291 and count(distinct iso_alpha2)=291
 and count(*) filter(where iso_alpha2 is null or country_name is null)=0
\gset
\echo HV002_APP_AUTH_COUNTRIES=PASS
with signals as materialized (
 select id,headline,score,cat,country,country_iso2,created_at
 from api.signals where created_at>=now()-interval '30 days'
 order by created_at desc limit 500
)
select count(*) as authenticated_signal_count from signals
\gset
\echo HV002_APP_AUTH_SIGNALS=PASS
reset role;
rollback;
\echo HV002_APPLICATION_DATABASE_CONTRACT=PASS
