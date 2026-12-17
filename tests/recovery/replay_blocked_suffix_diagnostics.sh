#!/usr/bin/env bash
set -euo pipefail
# Non-certifying diagnostic continuation ONLY. The actual ordered replay has
# already failed; this disposable clone must be destroyed by its owning runner.
# Never write the migration ledger, accept the failed migration, or emit a
# reconstruction/application certification receipt from this diagnostic path.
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
node -e 'const fs=require("node:fs"),crypto=require("node:crypto");const [profile,receipt,source]=process.argv.slice(1);const p=JSON.parse(fs.readFileSync(profile));const d=fs.readFileSync(receipt,"utf8").trim();if(p.plannedMigrations!==1229||p.checkpoint.count!==1206||p.checkpoint.prefixSha256!=="8b964bb520ee6a2671f1d683328fcab5e77f3c7520d1e16b04b50465ea6e947d"||!d.startsWith("REPLAY_FAILURE_DIAGNOSTIC="))process.exit(1);const x=JSON.parse(d.slice("REPLAY_FAILURE_DIAGNOSTIC=".length));const b=fs.readFileSync(source);if(x.sqlstate!=="P0001"||x.kind!=="regulator_evidence_coverage_shortfall"||!Number.isSafeInteger(x.observedCount)||x.observedCount<0||x.observedCount>=55||crypto.createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex")!=="286e62cbb63b77b23b9211ad8de53683d15ee0c4")process.exit(1)' "$profile" "$diagnostic" "$directory/$blocked"
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$target")" = none
test "$(docker inspect --format '{{.Config.Image}}' "$target")" = supabase/postgres@sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00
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
# Deliberately never return success to any caller, even if all probes execute.
exit 1
