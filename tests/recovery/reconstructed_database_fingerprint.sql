-- Read-only certification of the replayed and restored critical data.
-- Output only counts and digests; never output historical rows or user data.
begin read only;
set local timezone = 'UTC';
set local datestyle = 'ISO, YMD';
set local extra_float_digits = 3;
set local search_path = pg_catalog;
-- Require the 19 expected tables; absent relations must fail, not disappear.
select format(
  'select %L || ''|'' || count(*)::text || ''|'' || encode(sha256(convert_to(coalesce(string_agg(h, '''' order by h), ''''), ''UTF8'')), ''hex'') from (select encode(sha256(convert_to(to_jsonb(t)::text, ''UTF8'')), ''hex'') h from %I.%I t) s;',
  n || '.' || t,n,t
)
from (values
 ('auth','users'),('public','countries'),('public','dead_letter_tasks'),
 ('public','hv_import_staging'),('public','jurisdiction_data_depth_dimension_state'),
 ('public','jurisdiction_data_depth_dimensions'),('public','jurisdiction_data_depth_evidence'),
 ('public','pathway_format_rules'),('public','pipeline_tasks'),
 ('public','regulatory_market_access_claims'),('public','regulatory_market_access_evidence'),
 ('public','regulatory_pathways'),('public','source_registry'),('public','source_snapshots'),
 ('public','user_roles'),('public','workspace_members'),('storage','buckets'),
 ('storage','objects'),('supabase_migrations','schema_migrations')
) v(n,t)
order by n,t
\gexec
commit;
