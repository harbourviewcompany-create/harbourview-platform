#!/usr/bin/env bash
set -euo pipefail
# Disposable GitHub runner only. No production data, credentials, or network.
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
work="$(mktemp -d)"
cleanup() {
  docker rm -f hv-pgnet-db hv-pgnet-https >/dev/null 2>&1 || true
  docker network rm hv-recovery-internal >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
base_id="$(python3 tests/recovery/acquire_ci_image.py acquire postgres)"
python_id="$(python3 tests/recovery/acquire_ci_image.py acquire python)"
base_tag="localhost/hv-recovery-pgbase:${base_id#sha256:}"
docker tag "$base_id" "$base_tag"
test "$(docker image inspect --format '{{.Id}}' "$base_tag")" = "$base_id"
DOCKER_BUILDKIT=0 docker build --pull=false --build-arg BASE_IMAGE="$base_tag" -f tests/recovery/Dockerfile.pgnet -t hv-pgnet-fixture:0.20.4 tests/recovery
fixture_id="$(docker image inspect --format '{{.Id}}' hv-pgnet-fixture:0.20.4)"
docker network create --internal hv-recovery-internal
openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
  -subj '/CN=fixture.invalid' -addext 'subjectAltName=DNS:fixture.invalid' \
  -keyout "$work/key.pem" -out "$work/fixture.crt" >/dev/null 2>&1
cat > "$work/server.py" <<'PY'
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ssl
class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        payload = b'<!doctype html><p>Actual HTTPS fixture</p><script>remove me</script>'
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
server = ThreadingHTTPServer(('0.0.0.0', 443), Fixture)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain('/fixture/fixture.crt', '/fixture/key.pem')
server.socket = ctx.wrap_socket(server.socket, server_side=True)
server.serve_forever()
PY
docker run --pull=never --rm -d --name hv-pgnet-https --network hv-recovery-internal \
  --network-alias fixture.invalid -v "$work:/fixture:ro" "$python_id" python /fixture/server.py
docker run --pull=never --rm -d --name hv-pgnet-db --network hv-recovery-internal \
  -e POSTGRES_PASSWORD=fixture-only \
  -v "$work/fixture.crt:/usr/local/share/ca-certificates/recovery-fixture.crt:ro" \
  --entrypoint bash "$fixture_id" -ec \
  'update-ca-certificates; exec docker-entrypoint.sh postgres -c shared_preload_libraries=pg_net -c pg_net.database_name=postgres'
run_sql() { docker exec -i hv-pgnet-db psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }
ready=false
for i in $(seq 1 90); do
  if docker exec hv-pgnet-db pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then ready=true; break; fi
  sleep 1
done
if [[ "$ready" != true ]]; then docker logs hv-pgnet-db; exit 1; fi
# Reuse the common source tables and RPC fixture, but never install fake net.
sed '/^create schema net;$/,/^\$\$;$/d' tests/recovery/postgres_fixture.sql | run_sql
run_sql -c 'create extension pg_net;'
run_sql -c "select extversion from pg_extension where extname='pg_net';"
run_sql < supabase/migrations_pending_review/recovery_privileged_rpc_grants.sql
run_sql < supabase/migrations_pending_review/recovery_source_snapshot_async.sql
run_sql <<'SQL'
do $$ begin
  if not exists(select 1 from pg_extension where extname='pg_net' and extversion='0.20.4') then
    raise exception 'Expected actual pg_net 0.20.4';
  end if;
end $$;
insert into public.source_registry(source_url,next_crawl_at)
 values('https://fixture.invalid/real',now()-interval '1 day');
insert into hv_capture_internal.approved_sources(source_id,approved_url)
 select id,source_url from public.source_registry;
SQL
# Hold the dispatch lock in a separate session, and prove a second dispatcher fails closed.
run_sql -c 'begin; select pg_advisory_xact_lock(742615,1); select pg_sleep(5); commit;' >"$work/lock.log" &
lock_pid=$!
locked=false
for i in $(seq 1 30); do
  if [[ "$(run_sql -Atc "select count(*) from pg_locks where locktype='advisory' and classid=742615 and objid=1 and granted")" != 0 ]]; then locked=true; break; fi
  sleep 0.1
done
test "$locked" = true
run_sql -c "do \$\$ begin if public.capture_source_snapshot_batch_v2(10)->>'state' <> 'dispatch_busy' then raise exception 'concurrent dispatch did not yield'; end if; end \$\$;"
wait "$lock_pid"
# Roll back a queued real request before commit. It must never remain visible.
run_sql <<'SQL'
begin;
do $$ begin
  if (public.capture_source_snapshot_batch_v2(10)->>'queued')::int <> 1 then raise exception 'expected one dispatch'; end if;
  perform pg_sleep(0.5);
  if exists(select 1 from net._http_response r join hv_capture_internal.requests q on q.request_id=r.id) then
    raise exception 'request processed before dispatch commit';
  end if;
end $$;
rollback;
do $$ begin
  if exists(select 1 from hv_capture_internal.requests) or exists(select 1 from net.http_request_queue) then
    raise exception 'rollback left network or local request';
  end if;
end $$;
do $$ begin
  if (public.capture_source_snapshot_batch_v2(10)->>'queued')::int <> 1 then raise exception 'expected one committed dispatch'; end if;
  if (public.capture_source_snapshot_batch_v2(10)->>'queued')::int <> 0 then raise exception 'duplicate dispatch'; end if;
end $$;
SQL
response_ready=false
for i in $(seq 1 60); do
  if [[ "$(run_sql -Atc 'select count(*) from net._http_response r join hv_capture_internal.requests q on q.request_id=r.id where r.created>=q.dispatched_at')" != 0 ]]; then response_ready=true; break; fi
  sleep 0.5
done
if [[ "$response_ready" != true ]]; then docker logs hv-pgnet-db; docker logs hv-pgnet-https; exit 1; fi
run_sql <<'SQL'
do $$ begin
  if not exists(select 1 from net._http_response r join hv_capture_internal.requests q on q.request_id=r.id where r.status_code=200) then
    raise exception 'TLS fixture response unsuccessful';
  end if;
  if (hv_capture_internal.collect(10)->>'success')::int <> 1 then raise exception 'real collection failed'; end if;
  if (hv_capture_internal.collect(10)->>'collected')::int <> 0 then raise exception 'duplicate collection'; end if;
  if (select count(*) from public.source_snapshots where captured_text='Actual HTTPS fixture' and fetch_status='success' and raw_html_hash is not null) <> 1 then raise exception 'actual snapshot invalid'; end if;
end $$;
SQL
echo 'REAL_PGNET_CONTRACT=PASS'
