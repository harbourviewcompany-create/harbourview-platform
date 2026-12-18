#!/usr/bin/env bash
set -euo pipefail
# Synthetic fixture only: never read a hosted DB URL or credentials.
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
name="hv-depth-matrix-${GITHUB_RUN_ID:-$$}"
cleanup() { docker rm -f -v "$name" >/dev/null 2>&1 || true; }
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
create table public.countries (iso_alpha2 text primary key);
insert into public.countries select 'FIXTURE-'||n from generate_series(1,291) n;
create table public.jurisdiction_data_depth_dimensions (
 dimension_key text primary key, contract_version text not null
);
insert into public.jurisdiction_data_depth_dimensions
select unnest(array['identity','hierarchy','regulatory_status','regulatory_tier','source_registry','source_snapshot','claims','pathways','format_rules','access_rules','commercial_activity','import','export','distribution','testing','packaging_labeling','tax_fees','regulator','calendar','change_history','market_metrics','trade_flows','participants','buyers','sellers','counterparties','relationships','opportunities','signals','freshness','uncertainty','research_queue','jurisdiction_intelligence']), '2026-09-22.v1';
create table public.jurisdiction_data_depth_dimension_state (
 jurisdiction_key text not null references public.countries on delete cascade,
 dimension_key text not null references public.jurisdiction_data_depth_dimensions on delete cascade,
 contract_version text not null, applicability text not null default 'unknown',
 status text not null default 'unmeasured', blocker_reason text,
 evidence_count integer not null default 0, primary_source_count integer not null default 0,
 latest_verified_at timestamptz, freshness_deadline timestamptz, confidence text,
 evidence_basis text, parent_jurisdiction_key text,
 last_evaluated_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 primary key(jurisdiction_key,dimension_key,contract_version)
);
alter table public.jurisdiction_data_depth_dimension_state enable row level security;
alter table public.jurisdiction_data_depth_dimension_state force row level security;
create policy fixture_public_read on public.jurisdiction_data_depth_dimension_state for select to anon,authenticated using(true);
grant select on public.jurisdiction_data_depth_dimension_state to anon,authenticated;
insert into public.jurisdiction_data_depth_dimension_state
(jurisdiction_key,dimension_key,contract_version,applicability,status,evidence_count,primary_source_count,evidence_basis)
values
('FIXTURE-1','claims','2026-09-22.v1','applicable','complete',2,1,'fixture-v1'),
('FIXTURE-2','claims','2026-09-22.v1','applicable','complete',3,1,'fixture-old'),
('FIXTURE-2','claims','2026-09-23.v2','applicable','blocked',4,2,'fixture-v2'),
('FIXTURE-1','jurisdiction_intelligence','2026-09-22.v1','applicable','complete',1,1,'fixture-extra');
SQL
migration=supabase/migrations/20260924140000_safe_291x32_contract_reconciliation.sql
# Execute exact committed SQL twice, inside migration-style transactions.
for attempt in 1 2; do
  sql -1 -f - < "$migration"
  sql <<'SQL'
do $$
begin
 if (select count(*) from public.jurisdiction_data_depth_dimensions) <> 32
    or (select count(*) from public.jurisdiction_data_depth_dimension_state) <> 9312
    or exists(select 1 from public.jurisdiction_data_depth_dimension_state where contract_version <> '2026-09-23.v2' or dimension_key='jurisdiction_intelligence')
    or exists(select 1 from public.countries c cross join public.jurisdiction_data_depth_dimensions d where not exists(select 1 from public.jurisdiction_data_depth_dimension_state s where s.jurisdiction_key=c.iso_alpha2 and s.dimension_key=d.dimension_key and s.contract_version='2026-09-23.v2'))
 then raise exception 'matrix cardinality/key contract failed'; end if;
 if not exists(select 1 from public.jurisdiction_data_depth_dimension_state where jurisdiction_key='FIXTURE-1' and dimension_key='claims' and status='complete' and evidence_count=2 and primary_source_count=1 and evidence_basis='fixture-v1')
    or not exists(select 1 from public.jurisdiction_data_depth_dimension_state where jurisdiction_key='FIXTURE-2' and dimension_key='claims' and status='blocked' and evidence_count=4 and primary_source_count=2 and evidence_basis='fixture-v2')
    or (select count(*) from public.jurisdiction_data_depth_dimension_state where applicability='unknown' and status='unmeasured' and evidence_count=0)=0
    or (select count(*) from public.jurisdiction_data_depth_dimension_state where status='complete')<>1
 then raise exception 'matrix evidence preservation/default contract failed'; end if;
 if not exists(select 1 from pg_class where oid='public.jurisdiction_data_depth_dimension_state'::regclass and relrowsecurity and relforcerowsecurity)
    or not has_table_privilege('anon','public.jurisdiction_data_depth_dimension_state','SELECT')
    or has_table_privilege('anon','public.jurisdiction_data_depth_dimension_state','INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.jurisdiction_data_depth_dimension_state','INSERT,UPDATE,DELETE')
 then raise exception 'matrix access contract failed'; end if;
end $$;
SQL
done
# Fail closed on incorrect registry cardinality: verify migration transaction rolls back.
sql -c "delete from public.countries where iso_alpha2='FIXTURE-291'; insert into public.jurisdiction_data_depth_dimensions values ('jurisdiction_intelligence','2026-09-22.v1');"
if sql -1 -f - < "$migration" > /tmp/hv-depth-negative-${GITHUB_RUN_ID:-$$}.log 2>&1; then
  echo 'Expected 290-jurisdiction migration to fail'; exit 1
fi
grep -q 'expected 291 jurisdictions' /tmp/hv-depth-negative-${GITHUB_RUN_ID:-$$}.log
rm -f /tmp/hv-depth-negative-${GITHUB_RUN_ID:-$$}.log
test "$(sql -Atc "select count(*) from public.jurisdiction_data_depth_dimensions where dimension_key='jurisdiction_intelligence'")" = 1
echo DEPTH_MATRIX_RECONCILIATION=PASS
