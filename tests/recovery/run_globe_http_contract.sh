#!/usr/bin/env bash
set -euo pipefail
# Official PostgREST release from Supabase's docker/docker-compose.yml.
# Resolve the pulled image to its immutable digest; never use hosted credentials.
target="${1:?disposable database container required}"
bundle="${2:?local bundled application probe required}"
[[ "$target" =~ ^hv-schema-replay-[0-9]+(-restored)?$ ]]
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$target")" = none
test "$(docker inspect --format '{{index .Config.Labels "harbourview.recovery"}}' "$target")" = hv002-isolated
test "$(docker inspect --format '{{len .HostConfig.Binds}}' "$target")" = 0
test "$(docker inspect --format '{{len .HostConfig.PortBindings}}' "$target")" = 0
test "$(docker inspect --format '{{.Image}}' "$target")" = "$(python3 tests/recovery/acquire_ci_image.py local-id supabase-postgres)"
test -s "$bundle"
rest="$target-postgrest"
cleanup(){ docker rm -f -v "$rest" >/dev/null 2>&1 || true; }
trap cleanup EXIT
rest_image="$(python3 tests/recovery/acquire_ci_image.py acquire postgrest)"
client_image="$(python3 tests/recovery/acquire_ci_image.py acquire node)"
echo "HV002_POSTGREST_IMAGE=$(python3 tests/recovery/acquire_ci_image.py canonical postgrest)"
echo "HV002_HTTP_CLIENT_IMAGE=$(python3 tests/recovery/acquire_ci_image.py canonical node)"
docker run --pull=never -d --name "$rest" --network "container:$target" --no-healthcheck --security-opt no-new-privileges \
  -e PGRST_DB_URI=postgres://authenticator:fixture-only@127.0.0.1:5432/postgres \
  -e PGRST_DB_SCHEMAS=public,graphql_public,job_search,api \
  -e PGRST_DB_EXTRA_SEARCH_PATH=public \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_DB_MAX_ROWS=1000 \
  -e PGRST_SERVER_HOST=127.0.0.1 -e PGRST_SERVER_PORT=3000 \
  -e PGRST_ADMIN_SERVER_HOST=127.0.0.1 -e PGRST_ADMIN_SERVER_PORT=3001 \
  -e PGRST_JWT_SECRET=hv-recovery-fixture-only-jwt-signing-secret-not-for-production \
  "$rest_image" >/dev/null
ready=false
for i in $(seq 1 60); do
  if docker exec "$rest" postgrest --ready >/dev/null 2>&1; then ready=true; break; fi
  if [[ "$(docker inspect --format '{{.State.Running}}' "$rest")" != true ]]; then break; fi
  sleep 1
done
if [[ "$ready" != true ]]; then echo HV002_GLOBE_HTTP_BLOCKED=postgrest_readiness; exit 1; fi
docker run --pull=never --rm -i --read-only --cap-drop ALL --user node --network "container:$target" --security-opt no-new-privileges \
  "$client_image" node - < "$bundle"
