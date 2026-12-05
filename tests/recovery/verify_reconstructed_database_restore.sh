#!/usr/bin/env bash
set -euo pipefail
# HV-002: this test restores a reconstructed disposable DB, not a hosted backup.
# Keep all backup bytes inside its network-none container. The instance's roles
# remain in place. Auth and Storage SQL metadata are checked; object bytes,
# hosted role globals, hosted encryption keys and external services are NOT.
cd "$(dirname "$0")/../.."
name="${1:?disposable container name required}"
work="${2:?temporary work directory required}"
[[ "$name" =~ ^hv-schema-replay-[0-9]+$ ]]
test -d "$work"
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$name")" = none
test "$(docker inspect --format '{{.Config.Image}}' "$name")" = 'supabase/postgres@sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00'
test "$(docker inspect --format '{{len .HostConfig.Binds}}' "$name")" = 0
test "$(docker inspect --format '{{len .HostConfig.PortBindings}}' "$name")" = 0
psql_db() { docker exec -i "$name" psql -X -h 127.0.0.1 -U supabase_admin -d "$1" -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate "${@:2}"; }
test "$(psql_db postgres -c "select current_setting('cron.launch_active_jobs')")" = off
# Preserve exact original rows, including UUIDs and timestamps, by comparing
# deterministic sorted per-row SHA-256 digests of selected critical relations.
fingerprint() {
  psql_db postgres -f - < tests/recovery/reconstructed_database_fingerprint.sql
}
if ! fingerprint > "$work/restore-before.txt" 2> "$work/restore-error.log"; then
  echo FULL_DATABASE_RESTORE_BLOCKED=source_fingerprint
  grep -Eo 'ERROR: +[0-9A-Z]{5}' "$work/restore-error.log" | sort -u || true
  exit 1
fi
test "$(wc -l < "$work/restore-before.txt")" = 19
# Explicitly target the local disposable database. Never accept a DB URL.
if ! docker exec "$name" pg_dump -h 127.0.0.1 -U supabase_admin -d postgres -Fc -f /tmp/hv-reconstructed.dump > "$work/restore-error.log" 2>&1; then
  echo FULL_DATABASE_RESTORE_BLOCKED=archive_creation
  exit 1
fi
docker exec "$name" test -s /tmp/hv-reconstructed.dump
# Recreate the disposable DB with its original name so extension contracts
# such as pg_cron.database_name continue to apply. Keep the cluster roles.
# The destructive statement is guarded by all isolation checks above.
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$name")" = none
if ! psql_db template1 -c 'drop database postgres with (force)' > "$work/restore-error.log" 2>&1; then
  echo FULL_DATABASE_RESTORE_BLOCKED=disposable_database_reset
  exit 1
fi
if ! psql_db template1 -c 'create database postgres owner postgres template template0' > "$work/restore-error.log" 2>&1; then
  echo FULL_DATABASE_RESTORE_BLOCKED=disposable_database_creation
  exit 1
fi
if ! docker exec "$name" pg_restore -h 127.0.0.1 -U supabase_admin --exit-on-error -d postgres /tmp/hv-reconstructed.dump > "$work/restore-error.log" 2>&1; then
  echo FULL_DATABASE_RESTORE_BLOCKED=archive_restore
  exit 1
fi
test "$(psql_db postgres -c "select current_setting('cron.launch_active_jobs')")" = off
if ! fingerprint > "$work/restore-after.txt" 2> "$work/restore-error.log"; then
  echo FULL_DATABASE_RESTORE_BLOCKED=target_fingerprint
  grep -Eo 'ERROR: +[0-9A-Z]{5}' "$work/restore-error.log" | sort -u || true
  exit 1
fi
if ! cmp -s "$work/restore-before.txt" "$work/restore-after.txt"; then
  echo FULL_DATABASE_RESTORE_BLOCKED=critical_data_mismatch
  exit 1
fi
echo FULL_DATABASE_RESTORE_CRITICAL_DATA_MATCH=PASS
# Reuse exactly the original schema-dump role and normalization.
docker exec "$name" pg_dump -h 127.0.0.1 -U postgres -d postgres --schema-only 2>"$work/restore-error.log" |
  sed '/^\\restrict /d; /^\\unrestrict /d' > "$work/schema-restored.sql"
if ! cmp -s "$work/schema-2.sql" "$work/schema-restored.sql"; then
  echo FULL_DATABASE_RESTORE_BLOCKED=restored_schema_mismatch
  exit 1
fi
echo FULL_DATABASE_RESTORE_SCHEMA_MATCH=PASS
docker exec "$name" rm -f /tmp/hv-reconstructed.dump
echo RECONSTRUCTED_DATABASE_RESTORE=PASS
