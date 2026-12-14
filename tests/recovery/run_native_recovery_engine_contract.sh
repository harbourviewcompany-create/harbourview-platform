#!/usr/bin/env bash
# Independent native cold-checkpoint contract; never reconstructs historical data.
set -euo pipefail
umask 077
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
image=supabase/postgres@sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00
work="$(mktemp -d)"
name="hv-schema-replay-${GITHUB_RUN_ID:-$$}"
target="$name-restored"
created=false
cleanup(){
  if [[ "$created" = true ]]; then docker rm -f -v "$name" "$target" >/dev/null 2>&1 || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
fail(){ echo "HV002_NATIVE_ENGINE_BLOCKED=$1"; exit 1; }
if docker inspect "$name" >/dev/null 2>&1 || docker inspect "$target" >/dev/null 2>&1; then fail container_collision; fi
docker pull "$image" >/dev/null
docker run -d --name "$name" --network none --no-healthcheck \
  --security-opt no-new-privileges --label harbourview.recovery=hv002-isolated \
  -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=postgres -e PGPORT=5432 \
  -e POSTGRES_PORT=5432 -e PGPASSWORD=fixture-only \
  "$image" postgres -c config_file=/etc/postgresql/postgresql.conf \
  -c cron.launch_active_jobs=off >/dev/null
created=true
sql(){ local c="$1"; shift; docker exec -i "$c" psql -X -h 127.0.0.1 -U postgres -d postgres -qAt -v ON_ERROR_STOP=1 "$@"; }
ready=false
for _ in $(seq 1 120); do
  if sql "$name" -c 'select 1' >/dev/null 2>&1; then ready=true; break; fi
  sleep 1
done
[[ "$ready" = true ]] || fail startup
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$name")" = none || fail isolation
test "$(sql "$name" -c "select current_setting('cron.launch_active_jobs')")" = off || fail cron
# Native fixture: rows, sequence, role, policy, index, trigger, ledger and a
# durable unlogged relation. Restoring a cold archive must preserve all of them.
sql "$name" <<'SQL'
begin;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);
insert into supabase_migrations.schema_migrations(version,name) values('20990101000000','native_checkpoint_fixture');
create schema hv_native_checkpoint_fixture;
create role hv_native_reader login password 'fixture-only' nosuperuser nocreatedb nocreaterole nobypassrls;
create table hv_native_checkpoint_fixture.items(id bigint generated always as identity primary key, amount integer not null check(amount>0), visible boolean not null);
create index fixture_amount_idx on hv_native_checkpoint_fixture.items(amount);
alter table hv_native_checkpoint_fixture.items enable row level security;
create policy fixture_visible on hv_native_checkpoint_fixture.items for select to hv_native_reader using(visible);
grant usage on schema hv_native_checkpoint_fixture to hv_native_reader;
grant select on hv_native_checkpoint_fixture.items to hv_native_reader;
create function hv_native_checkpoint_fixture.guard() returns trigger language plpgsql set search_path=pg_catalog as $$begin if new.amount=999 then raise exception 'fixture guard'; end if; return new; end$$;
create trigger fixture_guard before insert on hv_native_checkpoint_fixture.items for each row execute function hv_native_checkpoint_fixture.guard();
insert into hv_native_checkpoint_fixture.items(amount,visible) values(7,true),(11,false);
create unlogged table hv_native_checkpoint_fixture.unlogged_rows(value text);
insert into hv_native_checkpoint_fixture.unlogged_rows values('fixture-persisted');
commit;
SQL
reader_sql(){ docker exec -i -e PGPASSWORD=fixture-only "$1" psql -X -h 127.0.0.1 -U hv_native_reader -d postgres -qAt -v ON_ERROR_STOP=1 -c 'select count(*) from hv_native_checkpoint_fixture.items'; }
test "$(reader_sql "$name")" = 1 || fail source_rls
# A content-bound synthetic identity, deliberately distinct from historical replay.
printf '%s\n' '{"format":1,"scope":"native_fixture_only","prefixCount":1,"fixture":"cold-checkpoint"}' > "$work/identity.json"
helper=tests/recovery/replay_checkpoint_archive.sh
bash "$helper" create "$name" "$work/identity.json" "$work/archive"
echo HV002_NATIVE_ENGINE_FIRST_RESTORE=PASS
cp "$work/identity.json" "$work/wrong.json"
printf '\n' >> "$work/wrong.json"
if bash "$helper" restore "$name" "$work/wrong.json" "$work/archive" >"$work/rejection.log" 2>&1; then fail identity_accepted; fi
grep -qx 'HV002_CHECKPOINT_BLOCKED=checkpoint_identity_mismatch' "$work/rejection.log" || fail identity_rejection
! docker inspect "$target" >/dev/null 2>&1 || fail rejection_created_target
echo HV002_NATIVE_ENGINE_WRONG_IDENTITY_REJECTED=PASS
# Tamper with a receipt in a local copied bundle, then confirm fail closed.
mkdir -m 700 "$work/bad-archive"
for f in identity.json fingerprints.txt receipt.json; do cp "$work/archive/$f" "$work/bad-archive/$f"; done
ln "$work/archive/cluster.tar" "$work/bad-archive/cluster.tar"
node -e 'const fs=require("node:fs"),p=process.argv[1],r=JSON.parse(fs.readFileSync(p));r.archiveSha256="0".repeat(64);fs.writeFileSync(p,JSON.stringify(r))' "$work/bad-archive/receipt.json"
chmod 600 "$work/bad-archive/"*
if bash "$helper" restore "$name" "$work/identity.json" "$work/bad-archive" >"$work/rejection.log" 2>&1; then fail tampered_receipt_accepted; fi
grep -qx 'HV002_CHECKPOINT_BLOCKED=receipt_mismatch' "$work/rejection.log" || fail receipt_rejection
! docker inspect "$target" >/dev/null 2>&1 || fail rejection_created_target
echo HV002_NATIVE_ENGINE_TAMPER_REJECTED=PASS
bash "$helper" restore "$name" "$work/identity.json" "$work/archive"
# Test restored behavior independently of equality hashes.
test "$(sql "$target" -c "select count(*) from hv_native_checkpoint_fixture.items")" = 2 || fail restored_rows
test "$(reader_sql "$target")" = 1 || fail restored_rls
test "$(sql "$target" -c "select count(*) from hv_native_checkpoint_fixture.unlogged_rows where value='fixture-persisted'")" = 1 || fail restored_unlogged_rows
test "$(sql "$target" -c "select count(*) from supabase_migrations.schema_migrations where version='20990101000000' and name='native_checkpoint_fixture'")" = 1 || fail restored_ledger
test "$(sql "$target" -c "insert into hv_native_checkpoint_fixture.items(amount,visible) values(13,true) returning id")" = 3 || fail restored_sequence
if sql "$target" -c "insert into hv_native_checkpoint_fixture.items(amount,visible) values(999,true)" >"$work/rejection.log" 2>&1; then fail restored_trigger; fi
grep -q 'fixture guard' "$work/rejection.log" || fail unexpected_trigger_error
test "$(sql "$name" -c "select count(*) from hv_native_checkpoint_fixture.items")" = 2 || fail source_mutated_by_restore
echo HV002_NATIVE_ENGINE_BEHAVIOR_AND_INDEPENDENCE=PASS
echo HV002_NATIVE_ENGINE_CERTIFICATION=PASS
