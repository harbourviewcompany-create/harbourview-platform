#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
name=hv-globe-publication-${GITHUB_RUN_ID:-$$}
if docker inspect "$name" >/dev/null 2>&1; then exit 1; fi
docker run --pull=never --rm -d --name "$name" --network none --security-opt no-new-privileges -e POSTGRES_PASSWORD=fixture-only "$(python3 tests/recovery/acquire_ci_image.py acquire postgres)" >/dev/null
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
sql(){ docker exec -i -e PGPASSWORD=fixture-only "$name" psql -X -h 127.0.0.1 -U postgres -d postgres -qAt -v ON_ERROR_STOP=1 "$@"; }
ready=false
for i in $(seq 1 60); do if sql -c 'select 1' >/dev/null 2>&1; then ready=true; break; fi; sleep 1; done
test "$ready" = true
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$name")" = none
sql < tests/recovery/globe_publication_fixture.sql
sql < supabase/migrations_pending_review/recovery_globe_transactional_publication.sql >/dev/null
sql < tests/recovery/globe_publication_contract.sql
# Two independently committed concurrent updates must produce adjacent versions.
sql -c "begin; update public.countries set regulatory_tier_evidence_key='concurrent-a' where iso_alpha2='XA'; select pg_sleep(1); commit;" >/dev/null &
a=$!
sql -c "update public.countries set regulatory_tier_evidence_key='concurrent-b' where iso_alpha2='XA';" >/dev/null &
b=$!
wait "$a"; wait "$b"
test "$(sql -c "select version from hv_regulatory_publication.heads where jurisdiction='XA'")" = 8
test "$(sql -c "select count(*) from hv_regulatory_publication.events where jurisdiction='XA'")" = 8
echo GLOBE_PUBLICATION_CONCURRENT_VERSION=PASS

sql < supabase/migrations_pending_review/recovery_globe_publication_transport.sql
sql < tests/recovery/globe_publication_transport_contract.sql

sql < supabase/migrations_pending_review/recovery_globe_publication_manifest.sql
sql < tests/recovery/globe_publication_manifest_contract.sql
