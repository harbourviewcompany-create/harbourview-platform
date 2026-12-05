#!/usr/bin/env bash
set -euo pipefail
# HV-002: disposable runner, official PostgreSQL 17 Supabase image.
# Never use a project ref, DB URL, hosted credentials, host mounts or published ports.
# Source: https://github.com/supabase/supabase/blob/master/docker/docker-compose.yml
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
image=supabase/postgres:17.6.1.136
work="$(mktemp -d)"
name="hv-schema-replay-${GITHUB_RUN_ID:-$$}"
cleanup() {
  docker rm -f -v "$name" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
mkdir -p "$work/supabase" "$work/scripts"
cp -a supabase/migrations supabase/release-controls "$work/supabase/"
cp scripts/prepare-production-faithful-migration-replay.mjs "$work/scripts/"
(cd "$work" && node scripts/prepare-production-faithful-migration-replay.mjs --apply)
# Only the image pull uses runner networking; the database always uses network none.
docker pull "$image"
docker image inspect --format 'REPLAY_IMAGE={{index .RepoDigests 0}}' "$image"
export LC_ALL=C
mapfile -t files < <(find "$work/supabase/migrations" -maxdepth 1 -type f -name '*.sql' -print | sort)
test "${#files[@]}" -gt 1000
echo "FULL_SCHEMA_REPLAY_PLANNED=${#files[@]}"
run_replay() {
  local attempt="$1" count=0 ready=false file
  docker run --rm -d --name "$name" --network none --no-healthcheck \
    --security-opt no-new-privileges \
    -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=postgres \
    -e PGPORT=5432 -e POSTGRES_PORT=5432 -e PGPASSWORD=fixture-only \
    "$image" postgres -c config_file=/etc/postgresql/postgresql.conf \
    -c cron.launch_active_jobs=off > /dev/null
  test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$name")" = none
  for i in $(seq 1 120); do
    if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && \
      docker exec "$name" psql -X -h 127.0.0.1 -U postgres -d postgres -Atqc 'select 1' >/dev/null 2>&1; then ready=true; break; fi
    sleep 1
  done
  if [[ "$ready" != true ]]; then echo FULL_SCHEMA_REPLAY_BLOCKED=database_initialization; return 1; fi
  run_sql() {
    docker exec -i "$name" psql -X -h 127.0.0.1 -U postgres -d postgres -q -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate "$@"
  }
  # Fail closed rather than permit scheduled work even in the disconnected DB.
  test "$(run_sql -Atc "select current_setting('cron.launch_active_jobs')")" = off
  run_sql -Atc "select 'REPLAY_POSTGRES=' || current_setting('server_version')"
  for file in "${files[@]}"; do
    if ! run_sql < "$file" > "$work/sql.log" 2>&1; then
      # Do not emit raw historical statements or error DETAILs to the runner log.
      echo "FULL_SCHEMA_REPLAY_FAILED attempt=$attempt applied=$count file=$(basename "$file")"
      grep -Eo 'ERROR: +[0-9A-Z]{5}|FATAL: +[0-9A-Z]{5}' "$work/sql.log" | sort -u || true
      return 1
    fi
    count=$((count + 1))
  done
  echo "FULL_SCHEMA_REPLAY_APPLIED attempt=$attempt count=$count"
  docker exec "$name" pg_dump -h 127.0.0.1 -U postgres -d postgres --schema-only \
    | sed '/^\\restrict /d; /^\\unrestrict /d' > "$work/schema-$attempt.sql"
  docker rm -f -v "$name" >/dev/null
}
run_replay 1
run_replay 2
cmp -s "$work/schema-1.sql" "$work/schema-2.sql"
git diff --exit-code -- supabase/migrations supabase/release-controls
echo FULL_SCHEMA_REPLAY_REPEATABLE=PASS
