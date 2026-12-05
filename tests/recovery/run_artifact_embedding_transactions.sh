#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
# Reuse the already pinned PostgreSQL image from the existing full replay.
image=supabase/postgres@sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00
name="hv-embed-fixture-${GITHUB_RUN_ID:-local}"
trap 'docker rm -f -v "$name" >/dev/null 2>&1 || true' EXIT
docker pull "$image"
docker run --rm -d --name "$name" --network none --no-healthcheck --security-opt no-new-privileges \
  -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=postgres -e PGPASSWORD=fixture-only \
  -e PGPORT=5432 -e POSTGRES_PORT=5432 "$image" postgres -c config_file=/etc/postgresql/postgresql.conf \
  -c cron.launch_active_jobs=off >/dev/null
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$name")" = none
test "$(docker inspect --format '{{len .HostConfig.Binds}}' "$name")" = 0
test "$(docker inspect --format '{{len .HostConfig.PortBindings}}' "$name")" = 0
sql(){ docker exec -i "$name" psql -X -h 127.0.0.1 -U postgres -d postgres -q -v ON_ERROR_STOP=1 "$@"; }
ready=false
for i in $(seq 1 120); do
  if sql -Atc 'select 1' >/dev/null 2>&1; then ready=true; break; fi
  sleep 1
done
test "$ready" = true
test "$(sql -Atc "select current_setting('cron.launch_active_jobs')")" = off
sql < tests/recovery/artifact_embedding_fixture.sql
sql -Atc "select 'FIXTURE_PGVECTOR='||extversion from pg_extension where extname='vector'"
sql < supabase/migrations_pending_review/recovery_artifact_embedding_transactions.sql
{ echo "SET hv.recovery_test_isolated = 'yes';"; cat tests/recovery/artifact_embedding_transactions.sql; } | sql
echo ARTIFACT_EMBEDDING_TRANSACTIONS=PASS
