#!/usr/bin/env bash
# Run only inside the recovery workflow's disposable no-network fixture.
set -euo pipefail
db=hv-recovery-db
[[ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$db")" == none ]]
sql() { docker exec -i "$db" psql -X -qAt -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }
[[ "$(sql -c "select count(*) from cron.job where active")" == 0 ]]
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Use a unique committed fixture; all data are destroyed with the container.
sql <<'SQL'
insert into public.source_registry(id,source_url) values
 ('10000000-0000-4000-8000-000000000020','https://fixture.invalid/concurrency');
insert into public.source_snapshots(id,source_id,captured_url,captured_text,raw_html_hash,fetch_status,processing_status) values
 ('20000000-0000-4000-8000-000000000020','10000000-0000-4000-8000-000000000020','https://fixture.invalid/concurrency','fixture text','fixture-hash','success','pending');
set role service_role;
select api.hv_enqueue_snapshot_extraction('20000000-0000-4000-8000-000000000020');
SQL
# Two separate sessions: session A holds the queue row lock until commit.
# The advisory lock is only a test synchronization marker, not a production lock.
sql >"$tmp/claim" <<'SQL' &
begin;
set local role service_role;
select api.hv_claim_snapshot_extraction();
select pg_advisory_xact_lock(72981201);
select pg_sleep(8);
commit;
SQL
claim_pid=$!
wait_marker() {
  local key="$1"
  for i in $(seq 1 80); do
    if [[ "$(sql -c "select exists(select 1 from pg_locks where locktype='advisory' and objid=$key and granted)")" == t ]]; then return 0; fi
    sleep 0.1
  done
  return 1
}
wait_marker 72981201
[[ "$(sql -c "set statement_timeout='2s'; set role service_role; select coalesce(api.hv_claim_snapshot_extraction()::text,'NO_CLAIM')")" == NO_CLAIM ]]
wait "$claim_pid"
# Read only generated fixture identifiers. psql variables are quoted as literals.
task=$(sql -c "select id from public.pipeline_tasks where queue_name='snapshot_extraction_v1' and idempotency_key='20000000-0000-4000-8000-000000000020'")
token=$(sql -c "select claimed_by from public.pipeline_tasks where id='$task'")
[[ "$task" =~ ^[0-9a-f-]{36}$ && "$token" =~ ^[0-9a-f-]{36}$ ]]
# Session A commits a finalization while session B tries the same request.
# Session B must wait for the task lock and then return the existing receipt.
sql -v task="$task" -v token="$token" >"$tmp/final-a" <<'SQL' &
begin;
set local role service_role;
select api.hv_finalize_snapshot_review(:'task'::uuid,:'token','{"summary":"concurrency fixture"}');
select pg_advisory_xact_lock(72981202);
select pg_sleep(8);
commit;
SQL
final_pid=$!
wait_marker 72981202
sql -v task="$task" -v token="$token" >"$tmp/final-b" <<'SQL'
set statement_timeout='20s';
set role service_role;
select api.hv_finalize_snapshot_review(:'task'::uuid,:'token','{"summary":"concurrency fixture"}');
SQL
wait "$final_pid"
python3 - "$tmp/final-a" "$tmp/final-b" <<'PY'
import json,sys
a,b=[json.loads(open(f).readline()) for f in sys.argv[1:]]
assert a["status"]=="needs_review",a
assert b["status"]=="already_finalized",b
assert a["staging_id"]==b["staging_id"],(a,b)
PY
[[ "$(sql -c "select count(*) from public.hv_import_staging where source_record_id='20000000-0000-4000-8000-000000000020' and status='needs_review'")" == 1 ]]
[[ "$(sql -c "select count(*) from public.pipeline_tasks where id='$task' and status='done' and attempts=1")" == 1 ]]
echo SNAPSHOT_CONCURRENT_CLAIM_FINALIZATION=PASS
