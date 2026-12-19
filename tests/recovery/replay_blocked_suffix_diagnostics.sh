#!/usr/bin/env bash
set -euo pipefail
# Non-certifying diagnostic continuation ONLY. The actual ordered replay has
# already failed; this disposable clone must be destroyed by its owning runner.
# Never write the migration ledger, accept the failed migration, or emit a
# reconstruction/application certification receipt from this diagnostic path.
trap 'echo "HV002_BLOCKED_SUFFIX_DIAGNOSTIC_STOP=precondition_or_execution_error"' ERR
[[ "${HV002_RESTORED_SUFFIX_ONLY:-0}" = 1 && "${HV002_DIAGNOSTIC_SUFFIX_ONLY:-0}" = 1 ]]
target="${1:?restored disposable container}"
directory="${2:?prepared migration directory}"
profile="${3:?recovery profile}"
diagnostic="${4:?sanitized original failure receipt}"
blocked=20260924162000_regulator_evidence_depth_backfill.sql
root="$(cd "$(dirname "$0")/../.." && pwd)"
[[ "$target" =~ ^hv-schema-replay-[0-9]+-restored$ ]]
[[ "$directory" = /* && "$(realpath "$directory")" = "$directory" ]]
test -d "$directory"
case "$directory/" in "$root/"*) exit 1;; esac
node "$root/tests/recovery/validate_blocked_suffix_receipt.mjs" "$profile" "$diagnostic" "$directory/$blocked"
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$target")" = none
test "$(docker inspect --format '{{.Image}}' "$target")" = "$(python3 "$(dirname "$0")/acquire_ci_image.py" local-id supabase-postgres)"
test "$(docker inspect --format '{{index .Config.Labels "harbourview.recovery"}}' "$target")" = hv002-isolated
test "$(docker inspect --format '{{len .HostConfig.Binds}}' "$target")" = 0
test "$(docker inspect --format '{{len .HostConfig.PortBindings}}' "$target")" = 0
sql(){ docker exec -i "$target" psql -X -h 127.0.0.1 -U postgres -d postgres -qAt -v ON_ERROR_STOP=1 "$@"; }
test "$(sql -c "select current_setting('cron.launch_active_jobs')='off' and not pg_is_in_recovery()")" = t
test "$(sql -c "select count(*) from supabase_migrations.schema_migrations where version='20260924162000'")" = 0
ledger(){ sql -c "select row_to_json(m)::text from supabase_migrations.schema_migrations m order by version" | sha256sum | cut -d' ' -f1; }
before="$(ledger)"
export LC_ALL=C
mapfile -t files < <(find "$directory" -maxdepth 1 -type f -name '*.sql' -print | sort)
test "${#files[@]}" = 1229
test "$(basename "${files[1206]}")" = "$blocked"
# A fresh restored copy, not a certified database. Native execution can mutate
# this clone only; the failed historical gate and original checkpoint remain intact.
echo 'HV002_BLOCKED_SUFFIX_DIAGNOSTIC_SCOPE=not_ordered_replay_not_certification'
echo 'HV002_BLOCKED_SUFFIX_DIAGNOSTIC_UNEXECUTED_GATE=20260924162000'
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
count=0
for file in "${files[@]:1207}"; do
  migration="$(basename "$file")"
  [[ "$migration" =~ ^[0-9]{14}_[a-zA-Z0-9_.-]+\.sql$ ]]
  docker cp "$file" "$target:/tmp/hv-replay-step.sql" >/dev/null
  if timeout 60s docker exec -i -e 'PGOPTIONS=-c statement_timeout=45000 -c lock_timeout=5000' "$target" psql -X -h 127.0.0.1 -U postgres -d postgres -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -1 -f /tmp/hv-replay-step.sql >"$log" 2>&1; then
    if [[ "$(ledger)" != "$before" ]]; then
      echo HV002_BLOCKED_SUFFIX_DIAGNOSTIC_STOP=ledger_changed
      exit 1
    fi
    count=$((count+1))
    echo "HV002_BLOCKED_SUFFIX_DIAGNOSTIC_STEP file=$migration status=executed_on_uncertified_clone"
  else
    echo "HV002_BLOCKED_SUFFIX_DIAGNOSTIC_STEP file=$migration status=failed_on_uncertified_clone"
    node "$root/tests/recovery/replay_failure_diagnostics.mjs" "$log" "$file"
    echo "HV002_BLOCKED_SUFFIX_DIAGNOSTIC_EXECUTED_COUNT=$count"
    echo 'HV002_BLOCKED_SUFFIX_DIAGNOSTIC_STOP=first_native_failure'
    exit 1
  fi
done
echo "HV002_BLOCKED_SUFFIX_DIAGNOSTIC_EXECUTED_COUNT=$count"
echo 'HV002_BLOCKED_SUFFIX_DIAGNOSTIC_STOP=all_probes_executed_not_certified'
# Keep diagnostic output disjoint from certification receipts. Only the
# disposable clone has the suffix, and the failed gate must remain absent.
test "$count" = 22
test "$(ledger)" = "$before"
if sql -v VERBOSITY=sqlstate -f - < "$root/tests/recovery/replay_application_database_contract.sql" >"$log" 2>&1 &&
   grep -qx 'HV002_APPLICATION_DATABASE_CONTRACT=PASS' "$log"; then
  echo HV002_DIAGNOSTIC_APP_SQL=roles_and_invoker_verified
else
  echo HV002_DIAGNOSTIC_APP_SQL=failed
  grep -Eo 'ERROR: +[0-9A-Z]{5}|HV002_APP_[A-Z_]+=PASS' "$log" | sed 's/HV002_APP_/HV002_DIAGNOSTIC_BEFORE_/' || true
  if grep -Eq 'ERROR: +42501' "$log" &&
     sql -f - < "$root/tests/recovery/diagnose_globe_permissions.sql" >"$log" 2>&1; then
    grep -Eo 'HV002_(MISSING_TABLE_SELECT|DIAGNOSTIC_SIGNAL_COLUMNS)=(anon|authenticated)(/(api|public)\.(countries|signals|user_roles))?$' "$log" || true
    if sql -v VERBOSITY=sqlstate -f - < "$root/tests/recovery/replay_application_database_contract.sql" >"$log" 2>&1 &&
        grep -qx 'HV002_APPLICATION_DATABASE_CONTRACT=PASS' "$log"; then
      echo HV002_DIAGNOSTIC_SQL_AFTER_COLUMN_GRANT=both_roles_verified
    else
      echo HV002_DIAGNOSTIC_SQL_AFTER_COLUMN_GRANT=failed
      grep -Eo 'ERROR: +[0-9A-Z]{5}' "$log" || true
    fi
  fi
fi
probe_dir="$(mktemp -d)"
trap 'rm -f "$log"; rm -rf "$probe_dir"' EXIT
cd "$root"
if ! npm ci --ignore-scripts --no-audit --no-fund >"$log" 2>&1; then
  echo HV002_DIAGNOSTIC_APP_HTTP=install_failed
elif ! ./node_modules/.bin/esbuild tests/recovery/replay_globe_http_contract.ts --bundle --platform=node --target=node24 --format=cjs --outfile="$probe_dir/probe.cjs" >"$log" 2>&1; then
  echo HV002_DIAGNOSTIC_APP_HTTP=bundle_failed
elif timeout 240s bash tests/recovery/run_globe_http_contract.sh "$target" "$probe_dir/probe.cjs" >"$log" 2>&1 &&
     grep -qx HV002_GLOBE_HTTP_CONTRACT=PASS "$log" &&
     test "$(ledger)" = "$before"; then
  echo HV002_DIAGNOSTIC_APP_HTTP=both_roles_executed_uncertified
else
  echo HV002_DIAGNOSTIC_APP_HTTP=failed
fi
# Only permit bounded diagnostic identifiers and integer counts.
sed -nE 's/^HV002_GLOBE_HTTP_ROLE=(\{"role":"(anon|authenticated)","jurisdictions":[0-9]+,"markers":[0-9]+,"signals":[0-9]+\})$/HV002_DIAGNOSTIC_ROLE=\1/p;s/^HV002_GLOBE_HTTP_BLOCKED=([a-z_]+)$/HV002_DIAGNOSTIC_BLOCKED=\1/p' "$log"
# Deliberately never return success to any caller, even if all probes execute.
exit 1
