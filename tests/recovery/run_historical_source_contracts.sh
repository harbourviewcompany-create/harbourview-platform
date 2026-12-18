#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
name="hv-depth-source-contract-${GITHUB_RUN_ID:-$$}"
work="$(mktemp -d)"
cleanup() { docker rm -f -v "$name" >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT
docker run --pull=never --rm -d --name "$name" --network none -e POSTGRES_PASSWORD=fixture-only "$(python3 tests/recovery/acquire_ci_image.py acquire postgres)" >/dev/null
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$name")" = none
ready=false
for i in $(seq 1 60); do
  # Do not mistake the image's temporary socket-only init server for the final instance.
  if docker exec -e PGPASSWORD=fixture-only "$name" psql -X -h 127.0.0.1 -U postgres -d postgres -Atqc 'select 1' >/dev/null 2>&1 &&
     docker exec "$name" psql -X -U postgres -d postgres -Atqc 'select 1' >/dev/null 2>&1; then ready=true; break; fi
  sleep 1
done
test "$ready" = true
sql() { docker exec -i "$name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }
sql <<'SQL'
create role anon;
create role authenticated;
create role service_role;
create table public.editorial_items(source_url text);
create table public.hv_alert_log(delivery_request_id bigint,delivery_status text);
create table public.countries(iso_alpha2 text primary key);
create table public.source_registry(id uuid primary key,iso text,source_url text);
create table public.source_snapshots(id uuid primary key,source_id uuid references public.source_registry,captured_at timestamptz,raw_html_hash text,fetch_status text,processing_status text,signal_candidates jsonb,captured_text text);
create table public.jurisdiction_data_depth_evidence(
 jurisdiction_key text,dimension_key text,contract_version text,evidence_kind text,applicability text,
 evidence_payload jsonb,evidence_quote text,source_registry_id uuid,source_snapshot_id uuid,source_url text,
 effective_from date,verification_status text,verified_at timestamptz
);
create unique index fixture_current_evidence on public.jurisdiction_data_depth_evidence(jurisdiction_key,dimension_key,contract_version) where verification_status='verified';
create table public.fixture_recomputed(dimension text);
create function public.recompute_depth_state_for_dimension(p_dimension text) returns void language sql as $$ insert into public.fixture_recomputed values(p_dimension) $$;
insert into public.countries values ('FIXTURE-A'),('FIXTURE-B'),('FIXTURE-C');
insert into public.source_registry values
 ('00000000-0000-0000-0000-000000000001','FIXTURE-A','https://example.invalid/a'),
 ('00000000-0000-0000-0000-000000000002','FIXTURE-B','https://example.invalid/b'),
 ('00000000-0000-0000-0000-000000000003','FIXTURE-C','https://example.invalid/c');
insert into public.source_snapshots(id,source_id,captured_at,raw_html_hash,fetch_status,captured_text) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',now()-interval '2 days',repeat('a',64),'success','older text'),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',now()-interval '1 day',repeat('b',64),'success','newer text'),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002',now(),repeat('z',64),'success',null),
 ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000003',now(),repeat('c',64),'error','failed');
SQL
# Compare PostgreSQL's own canonical index definitions, not whitespace heuristics.
archive=supabase/release-controls/recovered-migration-sources/20260920121528_optimize_digest_alert_and_snapshot_queue_indexes.sql
echo 'a03f9b3b4756be0ff9c29c8a4b8972c45cb940c0877d50c742cfb4c2620fdd9d  '"$archive" | sha256sum -c -
indexes() { sql -Atc "select indexdef from pg_indexes where schemaname='public' and indexname in ('idx_editorial_items_source_url','idx_hv_alert_log_delivery_request','idx_source_snapshots_signal_extract_queue') order by indexname"; }
sql -f - < "$archive"
indexes > "$work/live"
test "$(wc -l < "$work/live")" = 3
sql -c 'drop index public.idx_editorial_items_source_url,public.idx_hv_alert_log_delivery_request,public.idx_source_snapshots_signal_extract_queue'
sql -f - < supabase/migrations/20260920201000_optimize_digest_alert_and_snapshot_queue_indexes.sql
indexes > "$work/repo"
cmp "$work/live" "$work/repo"
echo HV002_INDEX_CATALOG_EQUIVALENCE=PASS
# Archive execution is permitted only here, in the explicitly isolated fixture.
# Neither the historical cycle nor its cron block is installed or invoked.
old=supabase/release-controls/recovered-migration-sources/20260925170419_progressive_depth_freshness_v2.sql
fixed=supabase/release-controls/recovered-migration-sources/20260925170448_progressive_depth_freshness_v2_fix.sql
echo '12a7e72589b1caf56d80791909cef11d721c17ce762b8730bf661a9867724992  '"$old" | sha256sum -c -
echo 'f83259e515dd7e82cd62b75c285762870b0aee9d7acac17fc692d23d6d29057b  '"$fixed" | sha256sum -c -
sql -f - < "$old"
sql <<'SQL'
do $$
begin
 begin
   perform public.refresh_depth_freshness_v2(10);
   raise exception 'expected archived CTE scope failure';
 exception when undefined_table then
   if SQLERRM not like '%chosen%' then raise; end if;
 end;
 if exists(select 1 from public.jurisdiction_data_depth_evidence) or exists(select 1 from public.fixture_recomputed) then
   raise exception 'failed freshness transaction persisted changes';
 end if;
end $$;
SQL
echo HV002_ORIGINAL_FRESHNESS_FAILURE_REPRODUCED=PASS
sql -f - < "$fixed"
sql <<'SQL'
do $$
declare r jsonb;
begin
 if has_function_privilege('anon','public.refresh_depth_freshness_v2(integer)','EXECUTE')
 or has_function_privilege('authenticated','public.refresh_depth_freshness_v2(integer)','EXECUTE')
 or not has_function_privilege('service_role','public.refresh_depth_freshness_v2(integer)','EXECUTE') then
   raise exception 'unexpected archived freshness ACL';
 end if;
 r:=public.refresh_depth_freshness_v2(10);
 if r->>'seen'<>'2' or r->>'upserted'<>'2' then raise exception 'unexpected historical counts'; end if;
 if not exists(select 1 from public.jurisdiction_data_depth_evidence where jurisdiction_key='FIXTURE-A' and source_snapshot_id='10000000-0000-0000-0000-000000000002') then raise exception 'latest snapshot not retained'; end if;
 -- Explicitly reproduce the historical evidence weakness, not a desired behavior:
 -- 64 nonhex characters and null content are accepted as verified freshness.
 if not exists(select 1 from public.jurisdiction_data_depth_evidence where jurisdiction_key='FIXTURE-B' and verification_status='verified') then raise exception 'historical quality gap changed; re-review'; end if;
 if exists(select 1 from public.jurisdiction_data_depth_evidence where jurisdiction_key='FIXTURE-C') then raise exception 'failed snapshot incorrectly accepted'; end if;
 perform public.refresh_depth_freshness_v2(10);
 if (select count(*) from public.jurisdiction_data_depth_evidence)<>2 or (select count(*) from public.fixture_recomputed)<>2 then raise exception 'historical freshness replay is not idempotent'; end if;
end $$;
SQL
echo HV002_ARCHIVED_FRESHNESS_FIX_CONTRACT=PASS
echo HV002_HISTORICAL_FRESHNESS_EVIDENCE_GAP=REPRODUCED

# Execute the exact generated Dutch repair with real PostgreSQL FKs and transaction.
# Use an environment-generated pathway UUID, never the archived production UUID.
node --input-type=module - "$work/nl.sql" <<'JS'
import fs from 'node:fs'
import { planHV002AdditionalReferenceRepairs } from './scripts/prepare-production-faithful-migration-replay.mjs'
const file='20260922165000_primary_netherlands_format_rules.sql'
const [repair]=planHV002AdditionalReferenceRepairs({migrationFiles:[file],readFile:f=>fs.readFileSync('supabase/migrations/'+f)})
fs.writeFileSync(process.argv[2],repair.content)
JS
sql <<'SQL'
create table public.regulatory_pathways(id uuid primary key,iso_alpha2 text not null,slug text not null);
create table public.product_formats(id uuid primary key,slug text unique not null);
create table public.pathway_format_rules(
 pathway_id uuid references public.regulatory_pathways,format_id uuid references public.product_formats,
 status text,conditions jsonb,notes text,source_urls text[],verification text,last_verified_at timestamptz,
 effective_date date,packaging_labelling text,primary key(pathway_id,format_id)
);
create table public.jurisdiction_dimension_coverage(jurisdiction_key text,dimension_key text,status text,applicability text,evidence_basis text,last_evaluated_at timestamptz,notes text);
create table public.jurisdiction_data_depth_tasks(jurisdiction_key text,dimension_key text,status text,notes text);
insert into public.product_formats values
 ('20000000-0000-0000-0000-000000000001','dried_flower'),('20000000-0000-0000-0000-000000000002','edibles');
insert into public.jurisdiction_dimension_coverage(jurisdiction_key,dimension_key,status) values ('NL','verified_format_rules','open');
insert into public.jurisdiction_data_depth_tasks(jurisdiction_key,dimension_key,status) values ('NL','verified_format_rules','open');
SQL
if sql -f - < "$work/nl.sql" > "$work/nl-negative.log" 2>&1; then
  echo HV002_NL_REFERENCE_MISSING_GUARD=FAIL; exit 1
fi
grep -q 'HV-002 missing or ambiguous NL experiment pathway' "$work/nl-negative.log"
test "$(sql -Atc 'select count(*) from public.pathway_format_rules')" = 0
sql -c "insert into public.regulatory_pathways values ('30000000-0000-0000-0000-000000000001','NL','nl-experiment')"
sql -f - < "$work/nl.sql"
sql -f - < "$work/nl.sql"
test "$(sql -Atc "select count(*) from public.pathway_format_rules where pathway_id='30000000-0000-0000-0000-000000000001' and verification='verified'")" = 2
test "$(sql -Atc "select count(*) from public.jurisdiction_dimension_coverage where jurisdiction_key='NL' and dimension_key='verified_format_rules' and status='verified_populated'")" = 1
test "$(sql -Atc "select count(*) from public.jurisdiction_data_depth_tasks where jurisdiction_key='NL' and dimension_key='verified_format_rules' and status='verified'")" = 1
echo HV002_NL_REFERENCE_GENERATED_SQL=PASS

# Verify exact archived/canonical candidates only inside this synthetic fixture.
# The archival sources differ from the recorded live ledger; no equivalence
# or deployment authorization is established by exercising their behavior.
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$name")" = none
sql -1 -f - < tests/recovery/historical_authorization_fixture.sql
test "$(git hash-object "supabase/migrations/20260924170100_structured_adjudication_engine_rls.sql")" = 'ad8f767e95ea1a678cd5ff4bd5d56145943988b9'
sql -1 -f - < "supabase/migrations/20260924170100_structured_adjudication_engine_rls.sql"
test "$(git hash-object "supabase/migrations/20260925115700_structured_adjudication_pipeline_table_rls.sql")" = '10e15c7a27e86dc078b0c357ccac67c52bbdcf74'
sql -1 -f - < "supabase/migrations/20260925115700_structured_adjudication_pipeline_table_rls.sql"
test "$(git hash-object "supabase/release-controls/recovered-migration-sources/20260925131318_secure_full_depth_provider_secret_accessor.sql")" = '510779eef2a44642f8e9b0dab11806a62ab6f50c'
sql -1 -f - < "supabase/release-controls/recovered-migration-sources/20260925131318_secure_full_depth_provider_secret_accessor.sql"
test "$(git hash-object "supabase/release-controls/recovered-migration-sources/20260925131628_add_full_depth_google_key_pool_accessor.sql")" = 'a7230ec9b2785a882b47c852c76c60c6f2a41969'
sql -1 -f - < "supabase/release-controls/recovered-migration-sources/20260925131628_add_full_depth_google_key_pool_accessor.sql"
sql -f - < tests/recovery/historical_authorization_contract.sql
