#!/usr/bin/env bash
set -euo pipefail
# HV-002: disposable runner, official PostgreSQL 17 Supabase image.
# Never use a project ref, hosted DB URL, hosted credentials, host mounts or published ports.
# Source: https://github.com/supabase/supabase/blob/master/docker/docker-compose.yml
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
image=supabase/postgres@sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00
storage_image=supabase/storage-api@sha256:4d72e2a446855a8c5e9c91b5772b39a28e9f492ef032bb30f2bb9e9749efca6f
work="$(mktemp -d)"
name="hv-schema-replay-${GITHUB_RUN_ID:-$$}"
source_name="$name"
storage_name="$name-storage"
mode=clean
if [[ "${HV002_RESTORED_SUFFIX_ONLY:-0}" = 1 ]]; then mode=restored-suffix; fi
archive_dir="$work/verified-checkpoint"
profile="$ROOT/tests/recovery/replay_recovery_profile.json"
profile_values="$(node -e 'const p=require(process.argv[1]);const c=p.checkpoint;if(p.format!==1||!Number.isSafeInteger(p.plannedMigrations)||p.plannedMigrations<1||!c||!Number.isSafeInteger(c.count)||c.count<1||c.count>p.plannedMigrations||!/^\d{14}_[a-zA-Z0-9_.-]+\.sql$/.test(c.lastMigration)||!/^[a-f0-9]{64}$/.test(c.prefixSha256))process.exit(1);console.log([p.plannedMigrations,c.count,c.lastMigration,c.prefixSha256].join(" "))' "$profile")"
read -r expected_migrations checkpoint_count checkpoint_last checkpoint_prefix_hash <<< "$profile_values"
if [[ "$#" -ne 0 ]]; then
  [[ "$#" = 2 && ( "$1" = --checkpoint-only || "$1" = --resume-checkpoint ) ]] || { echo 'usage: run_full_schema_replay.sh [--checkpoint-only|--resume-checkpoint /absolute/private/archive-directory]'; exit 2; }
  [[ "${GITHUB_ACTIONS:-false}" != true ]] || { echo HV002_CHECKPOINT_BLOCKED=development_mode_in_ci; exit 1; }
  mode="$1"
  archive_dir="$2"
  [[ "$archive_dir" = /* ]] || { echo HV002_CHECKPOINT_BLOCKED=absolute_directory_required; exit 2; }
fi
cleanup() {
  docker rm -f -v "$storage_name" "$source_name" "$source_name-restored" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
mkdir -p "$work/supabase" "$work/scripts"
cp -a supabase/migrations supabase/release-controls "$work/supabase/"
cp scripts/prepare-production-faithful-migration-replay.mjs "$work/scripts/"
(cd "$work" && node scripts/prepare-production-faithful-migration-replay.mjs --apply)
# Only the image pull uses runner networking; the database always uses network none.
runtime_image="$(python3 tests/recovery/acquire_ci_image.py acquire supabase-postgres)"
storage_runtime_image="$(python3 tests/recovery/acquire_ci_image.py acquire storage)"
echo "REPLAY_IMAGE=$image"
echo "REPLAY_STORAGE_IMAGE=$storage_image"
echo "REPLAY_IMAGE_CONFIG=$runtime_image"
echo "REPLAY_STORAGE_IMAGE_CONFIG=$storage_runtime_image"
export LC_ALL=C
mapfile -t files < <(find "$work/supabase/migrations" -maxdepth 1 -type f -name '*.sql' -print | sort)
test "${#files[@]}" -eq "$expected_migrations"
echo "FULL_SCHEMA_REPLAY_PLANNED=${#files[@]}"
test "$(basename "${files[$((checkpoint_count-1))]}")" = "$checkpoint_last"
bash -n tests/recovery/replay_checkpoint_archive.sh
python3 -m unittest discover -s tests/recovery -p test_cold_archive.py
node tests/recovery/replay_failure_diagnostics.mjs --self-test
node tests/recovery/replay_checkpoint_identity.mjs --self-test
node tests/recovery/replay_ledger_proof.mjs --self-test
run_replay() {
  local attempt="$1" count=0 ready=false file
  # Retain the disposable source across a clean shutdown for cold checkpoints.
  docker run --pull=never -d --name "$name" --network none --no-healthcheck \
    --security-opt no-new-privileges --label harbourview.recovery=hv002-isolated \
    -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=postgres \
    -e PGPORT=5432 -e POSTGRES_PORT=5432 -e PGPASSWORD=fixture-only \
    "$runtime_image" postgres -c config_file=/etc/postgresql/postgresql.conf \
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
  # Independently exercise the catalog hash against controlled structural
  # mutations in a disposable fixture. No historical migrations are applied yet.
  catalog_fixture() {
    local before initial modified after category
    before="$(run_sql -At -f - < "$ROOT/tests/recovery/replay_catalog_fingerprint.sql")"
    test "$(printf '%s\n' "$before" | wc -l)" = 9
    run_sql <<'SQL'
begin;
create schema hv_replay_catalog_fixture;
create table hv_replay_catalog_fixture.rows(id integer primary key, value integer not null constraint value_check check(value>=0));
alter table hv_replay_catalog_fixture.rows enable row level security;
create policy fixture_read on hv_replay_catalog_fixture.rows for select to anon using(value>=0);
create view hv_replay_catalog_fixture.readable with(security_invoker=on) as select id,value from hv_replay_catalog_fixture.rows where value>=0;
create function hv_replay_catalog_fixture.rule() returns integer language sql immutable set search_path=pg_catalog as $$select 1$$;
commit;
SQL
    initial="$(run_sql -At -f - < "$ROOT/tests/recovery/replay_catalog_fingerprint.sql")"
    run_sql <<'SQL'
begin;
alter table hv_replay_catalog_fixture.rows drop constraint value_check, add constraint value_check check(value>0);
alter policy fixture_read on hv_replay_catalog_fixture.rows using(value>0);
create or replace view hv_replay_catalog_fixture.readable with(security_invoker=on) as select id,value from hv_replay_catalog_fixture.rows where value>0;
create or replace function hv_replay_catalog_fixture.rule() returns integer language sql immutable set search_path=pg_catalog as $$select 2$$;
commit;
SQL
    modified="$(run_sql -At -f - < "$ROOT/tests/recovery/replay_catalog_fingerprint.sql")"
    for category in constraint policy relation routine; do
      test "$(printf '%s\n' "$initial" | grep "^$category=")" != "$(printf '%s\n' "$modified" | grep "^$category=")"
    done
    run_sql -c 'drop schema hv_replay_catalog_fixture cascade'
    after="$(run_sql -At -f - < "$ROOT/tests/recovery/replay_catalog_fingerprint.sql")"
    test "$before" = "$after"
    echo HV002_CATALOG_FINGERPRINT_CONTRACT=PASS
  }
  catalog_fixture
  # Validate the matrix UPDATE scope before replaying historical migrations.
  run_sql < "$ROOT/tests/recovery/hv002_matrix_target_scope.sql"
  run_sql < "$ROOT/tests/recovery/hv002_view_contract_transition.sql"
  run_sql < "$ROOT/tests/recovery/hv002_source_registry_kind.sql"
  node "$ROOT/tests/recovery/hv002_evaluator_dependency_contract.mjs" "$ROOT" > "$work/evaluator-dependency-fixture.sql"
  run_sql < "$work/evaluator-dependency-fixture.sql"
  node "$ROOT/tests/recovery/hv002_adjudication_tranche_contract.mjs" "$ROOT" > "$work/adjudication-tranche-fixture.sql"
  run_sql < "$work/adjudication-tranche-fixture.sql"
  run_sql -Atc "select 'REPLAY_POSTGRES=' || current_setting('server_version')"
  # Official Storage service owns its schema migration chain; do not fabricate buckets/objects.
  # The sidecar shares the DB's network-none namespace (loopback only), is removed
  # before any historical application migration and never receives hosted credentials.
  run_sql -Atc "select 'BOOTSTRAP_BEFORE auth.users=' || (to_regclass('auth.users') is not null) || ' storage.buckets=' || (to_regclass('storage.buckets') is not null) || ' storage.objects=' || (to_regclass('storage.objects') is not null)"
  if ! docker exec -i "$name" psql -X -h 127.0.0.1 -U supabase_admin -d postgres -q -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -c "alter role supabase_storage_admin password 'fixture-only'" > "$work/storage-role.log" 2>&1; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=storage_fixture_role
    grep -Eo 'ERROR: +[0-9A-Z]{5}|FATAL: +[0-9A-Z]{5}' "$work/storage-role.log" | sort -u || true
    return 1
  fi
  # The isolated PostgREST service must use the actual authenticator role, not
  # a privileged connection or an assumed password inherited from an image.
  # Set only the disposable fixture credential before any checkpoint is created.
  if ! docker exec -i "$name" psql -X -h 127.0.0.1 -U supabase_admin -d postgres -q -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -c "alter role authenticator password 'fixture-only'" > "$work/authenticator-fixture.log" 2>&1 ||
     ! docker exec -e PGPASSWORD=fixture-only "$name" psql -X -h 127.0.0.1 -U authenticator -d postgres -qAt -v ON_ERROR_STOP=1 -c "select case when current_user='authenticator' and not r.rolsuper and not r.rolbypassrls and pg_has_role(current_user,'anon','MEMBER') and pg_has_role(current_user,'authenticated','MEMBER') then 1 else 0 end from pg_roles r where r.rolname=current_user" > "$work/authenticator-fixture-proof.txt" 2>> "$work/authenticator-fixture.log" ||
     [[ "$(cat "$work/authenticator-fixture-proof.txt")" != 1 ]]; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=authenticator_fixture_contract
    return 1
  fi
  echo HV002_AUTHENTICATOR_FIXTURE_CONTRACT=PASS
  local fixture_jwt_secret='hv-recovery-fixture-only-jwt-signing-secret-not-for-production'
  local anon_key service_key
  make_fixture_token() {
    node -e 'const crypto=require("node:crypto"); const [role,key]=process.argv.slice(1); const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url"); const input=enc({alg:"HS256",typ:"JWT"})+"."+enc({role,iss:"supabase",iat:1700000000,exp:4102444800}); process.stdout.write(input+"."+crypto.createHmac("sha256",key).update(input).digest("base64url"))' "$1" "$fixture_jwt_secret"
  }
  anon_key="$(make_fixture_token anon)"
  service_key="$(make_fixture_token service_role)"
  docker run --pull=never -d --name "$storage_name" --network "container:$name" --no-healthcheck \
    --security-opt no-new-privileges \
    -e DATABASE_URL=postgres://supabase_storage_admin:fixture-only@127.0.0.1:5432/postgres \
    -e ANON_KEY="$anon_key" -e SERVICE_KEY="$service_key" -e AUTH_JWT_SECRET="$fixture_jwt_secret" \
    -e STORAGE_PUBLIC_URL=http://127.0.0.1:5000 -e STORAGE_BACKEND=file \
    -e GLOBAL_S3_BUCKET=fixture -e FILE_STORAGE_BACKEND_PATH=/var/lib/storage \
    -e TENANT_ID=fixture -e REGION=local -e FILE_SIZE_LIMIT=52428800 -e ENABLE_IMAGE_TRANSFORMATION=false \
    "$storage_runtime_image" > /dev/null
  test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$name")" = none
  local storage_ready=false
  for i in $(seq 1 120); do
    if docker exec "$storage_name" wget --no-verbose --tries=1 --spider http://127.0.0.1:5000/status >/dev/null 2>&1 && \
      [[ "$(run_sql -Atc "select to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null")" = t ]]; then storage_ready=true; break; fi
    if [[ "$(docker inspect --format '{{.State.Running}}' "$storage_name")" != true ]]; then break; fi
    sleep 1
  done
  if [[ "$storage_ready" != true ]]; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=official_storage_bootstrap
    docker logs "$storage_name" > "$work/storage.log" 2>&1 || true
    # Only emit diagnostic SQLSTATE/standard error codes, not raw startup payloads.
    grep -Eo '"code":"[0-9A-Z]{5}"|ECONNREFUSED|ENOTFOUND|EACCES' "$work/storage.log" | sort -u || true
    return 1
  fi
  docker rm -f -v "$storage_name" > /dev/null
  echo OFFICIAL_STORAGE_BOOTSTRAP=PASS
  # Managed Supabase provisions pg_net before application migrations. Use the real
  # installed extension rather than a fabricated net schema or HTTP stub.
  if ! run_sql -c "create extension if not exists pg_net" > "$work/extension.log" 2>&1; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=pg_net_bootstrap
    grep -Eo 'ERROR: +[0-9A-Z]{5}|FATAL: +[0-9A-Z]{5}' "$work/extension.log" | sort -u || true
    return 1
  fi
  run_sql -Atc "select 'REPLAY_PG_NET=' || extversion from pg_extension where extname='pg_net'"
  test "$(run_sql -Atc "select to_regnamespace('net') is not null")" = t
  # The standalone image does not initialize the CLI migration history. Match
  # the observed live catalog shape, but never import production history rows.
  # Only actual successful replay steps and explicit historical guard statements
  # may populate this disposable ledger.
  run_sql <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  statements text[],
  name text,
  created_by text,
  idempotency_key text unique,
  rollback text[]
);
revoke all on schema supabase_migrations from public, anon, authenticated;
revoke all on supabase_migrations.schema_migrations from public, anon, authenticated;
SQL
  test "$(run_sql -Atc "select count(*) from supabase_migrations.schema_migrations")" = 0
  echo REPLAY_EMPTY_MIGRATION_LEDGER=PASS
  # Bind a development checkpoint to the actual clean bootstrap environment.
  # Hash the schema locally; never publish dump contents or configuration values.
  docker exec "$name" pg_dump -h 127.0.0.1 -U postgres -d postgres --schema-only \
    | sed '/^\\restrict /d; /^\\unrestrict /d' > "$work/bootstrap-$attempt.sql"
  local bootstrap_hash postgres_version extensions_json
  bootstrap_hash="$(sha256sum "$work/bootstrap-$attempt.sql" | cut -d' ' -f1)"
  postgres_version="$(run_sql -Atc "show server_version")"
  extensions_json="$(run_sql -Atc "select coalesce(json_agg(json_build_object('name',extname,'version',extversion) order by extname),'[]'::json) from pg_extension")"
  node -e 'const fs=require("node:fs");const [out,postgresImage,storageImage,postgresVersion,extensions,bootstrapSchemaSha256]=process.argv.slice(1);fs.writeFileSync(out,JSON.stringify({postgresImage,storageImage,postgresVersion,extensions:JSON.parse(extensions),bootstrapSchemaSha256,cronDisabled:true}),{mode:0o600})' \
    "$work/checkpoint-environment-$attempt.json" "$image" "$storage_image" "$postgres_version" "$extensions_json" "$bootstrap_hash"
  rm -f "$work/bootstrap-$attempt.sql"
  checkpoint_identity() {
    if [[ "$count" -gt 0 ]]; then
      node tests/recovery/replay_checkpoint_identity.mjs "$work/supabase/migrations" "$count" \
        "$work/checkpoint-environment-$attempt.json" "$ROOT/tests/recovery/run_full_schema_replay.sh" "$work/checkpoint-identity-$attempt.json"
    fi
  }
  verify_checkpoint_prefix() {
    node -e 'const p=require(process.argv[1]);if(p.prefixSha256!==process.argv[2]||p.prefixCount!==Number(process.argv[3]))process.exit(1)' "$work/checkpoint-identity-$attempt.json" "$checkpoint_prefix_hash" "$checkpoint_count"
  }
  local checkpoint_failed=false
  if [[ "$mode" = --resume-checkpoint ]]; then
    # Identity is recomputed from the actual clean environment before restore.
    # The prefix is not considered applied until the archive independently verifies.
    count="$checkpoint_count"
    checkpoint_identity
    verify_checkpoint_prefix
    bash tests/recovery/replay_checkpoint_archive.sh restore "$name" "$work/checkpoint-identity-$attempt.json" "$archive_dir"
    docker rm -f -v "$name" >/dev/null
    name="$source_name-restored"
    echo "HV002_DEVELOPMENT_PREFIX_RESTORED=$count"
  fi
  local receipt_offset="$count" proof_mode=clean
  if [[ "$mode" != clean ]]; then proof_mode=restored; fi
  local execution_receipt="$work/execution-$attempt.tsv"
  : > "$execution_receipt"
  for file in "${files[@]:$count}"; do
    docker cp "$file" "$name:/tmp/hv-replay-step.sql" >/dev/null
    # This historical restoration uses ON COMMIT DROP for a temporary table.
    # Supabase migration execution provides a transaction boundary; plain psql
    # autocommit would drop it before INSERT. Pin this specific replay contract.
    local -a transaction_args=()
    case "$(basename "$file")" in
      20260622162300_restore_core_education_modules.sql|20260922233000_full_depth_dimension_state_matrix.sql|20260923001000_full_depth_dynamic_evaluator.sql|20260923033000_evidence_snapshot_gate_002.sql|20260923034000_evidence_architecture_hardening_003.sql|20260923131000_authoritative_full_depth_evidence_store.sql|20260923003000_authority_evidence_tranche_001.sql|20260923030000_evidence_architecture_hardening_001.sql|20260923044500_lt_primary_regulatory_depth.sql|20260923061000_primary_lv_law_2026_enrichment.sql|20260923072000_primary_mc_cannabis_control_enrichment.sql|20260923064000_full_depth_ne_pw_sb_st.sql|20260923065000_full_291x32_depth_control_plane.sql|20260923130000_authoritative_full_depth_capture_queue.sql|20260923065001_replay_full_depth_tn_to.sql|20260923070000_primary_gh_format_calendar_enrichment.sql|20260923073000_authoritative_market_access_adjudication_tranche_20260923.sql|20260923074500_authoritative_market_access_adjudication_tranche_2_20260923.sql|20260923080000_authoritative_market_access_adjudication_tranche_3_20260923.sql|20260923100000_primary_evidence_batch_ph_ps_py_qa_rw_sa_sc.sql|20260923101500_primary_evidence_batch_sg_za.sql|20260923103000_primary_evidence_batch_sg_za_citations.sql|20260923110000_primary_evidence_batch_th_jp_nz.sql|20260923113000_primary_evidence_batch_au_ma_ls.sql|20260923134500_primary_pathway_depth_ar_jm.sql|20260923143000_harden_primary_evidence_br_co_ar_jm.sql|20260923150000_primary_evidence_batch_pe_uy.sql|20260923131500_primary_pathway_depth_br_co.sql|20260923153000_primary_evidence_batch_cl_ec.sql|20260924073000_depth_evidence_integrity_layer.sql|20260924130001_full_depth_v2_capture_control_plane.sql|20260924130500_full_depth_v2_capture_control_plane.sql|20260924162000_regulator_evidence_depth_backfill.sql|20260925081500_primary_vu_hemp_medical_enrichment.sql|20260925090000_primary_ml_law83_14_enrichment.sql|20260925200000_publish_heatmap_au_de_subnational.sql|20260925210000_publish_heatmap_national_tranche2.sql|20260925220000_rehydrate_heatmap_us_ca_au_de.sql|20260926032000_repair_fo_gl_regulatory_evidence_fk.sql|20260926230000_expose_legacy_tier_fields_on_api_countries.sql)
        # The matrix replaces two incompatible views atomically; no CASCADE.
        transaction_args=(-1) ;;
    esac
    # Inspect only catalog presence of the evaluator's forward dependencies.
    if [[ "$(basename "$file")" = 20260923001000_full_depth_dynamic_evaluator.sql ]]; then
      run_sql -Atc "select 'REPLAY_EVALUATOR_DEPENDENCIES evidence_table=' || (to_regclass('public.jurisdiction_data_depth_evidence') is not null) || ' snapshot_gate=' || (to_regclass('public.v_jurisdiction_verified_snapshot_gate') is not null)"
    fi
    if [[ "$(basename "$file")" = 20260924162000_regulator_evidence_depth_backfill.sql ]]; then
      # Preserve the original 55-jurisdiction gate and expose only aggregate
      # evidence inventory before the atomic attempt. Never seed fake snapshots.
      if ! run_sql -At -f - < "$ROOT/tests/recovery/replay_regulator_evidence_inventory.sql" > "$work/regulator-inventory.txt" 2>"$work/regulator-inventory-error.log"; then
        echo FULL_SCHEMA_REPLAY_BLOCKED=regulator_evidence_inventory
        return 1
      fi
      if [[ "$(grep -c '^HV002_REGULATOR_EVIDENCE_INVENTORY=' "$work/regulator-inventory.txt")" != 1 ]]; then
        echo FULL_SCHEMA_REPLAY_BLOCKED=regulator_evidence_inventory_receipt
        return 1
      fi
      grep '^HV002_REGULATOR_EVIDENCE_INVENTORY=' "$work/regulator-inventory.txt"
    fi
    # Verbose details stay in the disposable local log; the parser emits only
    # allowlisted identifiers and error classes from the prepared source.
    if ! run_sql -v VERBOSITY=verbose "${transaction_args[@]}" -f /tmp/hv-replay-step.sql > "$work/sql.log" 2>&1; then
      # Do not emit raw historical statements or error DETAILs to the runner log.
      echo "FULL_SCHEMA_REPLAY_FAILED attempt=$attempt applied=$count file=$(basename "$file")"
      node tests/recovery/replay_failure_diagnostics.mjs "$work/sql.log" "$file" > "$work/failure-receipt.txt"
      cat "$work/failure-receipt.txt"
      checkpoint_identity
      if [[ "$mode" = restored-suffix && "$checkpoint_failed" = false && "$count" = "$checkpoint_count" && "$(basename "$file")" = 20260924162000_regulator_evidence_depth_backfill.sql && "${HV002_DIAGNOSTIC_SUFFIX_ONLY:-0}" = 1 ]]; then
        # Probe the remaining SQL only on the disposable restored clone after
        # the verified prefix and original failure have been recorded. No later
        # ledger entries, checkpoint, application tests or success can follow.
        echo HV002_BLOCKED_SUFFIX_DIAGNOSTIC_REQUESTED=1
        # Keep strict replay failed regardless of diagnostic outcome.
        bash tests/recovery/replay_blocked_suffix_diagnostics.sh "$name" "$work/supabase/migrations" "$profile" "$work/failure-receipt.txt" || true
      fi
      return 1
    fi
    local migration_file migration_version migration_name
    migration_file="$(basename "$file")"
    migration_version="${migration_file%%_*}"
    migration_name="${migration_file#*_}"; migration_name="${migration_name%.sql}"
    run_sql -v version="$migration_version" -v migration_name="$migration_name" <<'SQL'
insert into supabase_migrations.schema_migrations(version,name)
values (:'version', :'migration_name') on conflict(version) do nothing;
SQL
    printf '%s\t%s\n' "$migration_file" "$(sha256sum "$file" | cut -d' ' -f1)" >> "$execution_receipt"
    count=$((count + 1))
    if [[ "$attempt" = 1 && "$count" = "$checkpoint_count" && "$mode" != --resume-checkpoint ]]; then
      # Only archive a fully successful boundary, never a partially failed migration.
      checkpoint_identity
      if ! verify_checkpoint_prefix; then
        echo HV002_CHECKPOINT_VERIFICATION_FAILED=prefix_changed
        if [[ "$mode" = --checkpoint-only ]]; then return 1; fi
        checkpoint_failed=true
        if [[ "$mode" = restored-suffix ]]; then return 1; fi
        continue
      fi
      if bash tests/recovery/replay_checkpoint_archive.sh create "$name" "$work/checkpoint-identity-$attempt.json" "$archive_dir"; then
        if [[ "$mode" = --checkpoint-only ]]; then
          echo HV002_DEVELOPMENT_CHECKPOINT_ONLY=PASS
          return 0
        fi
        # Certification runs never use the restored prefix to skip migrations.
        # Exercise rejection and then a second independent restore of the same
        # retained local bundle, without changing the source database.
        cp "$work/checkpoint-identity-$attempt.json" "$work/incorrect-identity.json"
        printf '\n' >> "$work/incorrect-identity.json"
        if bash tests/recovery/replay_checkpoint_archive.sh restore "$name" "$work/incorrect-identity.json" "$archive_dir" >"$work/identity-negative.log" 2>&1; then
          echo HV002_CHECKPOINT_NEGATIVE_TEST_FAILED=identity_mismatch_accepted
          checkpoint_failed=true
        elif grep -qx 'HV002_CHECKPOINT_BLOCKED=checkpoint_identity_mismatch' "$work/identity-negative.log" && ! docker inspect "$source_name-restored" >/dev/null 2>&1; then
          echo HV002_CHECKPOINT_IDENTITY_REJECTION=PASS
        else
          echo HV002_CHECKPOINT_NEGATIVE_TEST_FAILED=unexpected_rejection
          checkpoint_failed=true
        fi
        if [[ "$checkpoint_failed" = false ]]; then
          if bash tests/recovery/replay_checkpoint_archive.sh restore "$name" "$work/checkpoint-identity-$attempt.json" "$archive_dir"; then
            if [[ "$mode" = restored-suffix ]]; then
              docker rm -f -v "$source_name" >/dev/null
              name="$source_name-restored"
              echo "HV002_DEVELOPMENT_PREFIX_RESTORED=$count"
            else
              docker rm -f -v "$source_name-restored" >/dev/null
            fi
          else
            echo HV002_CHECKPOINT_REUSE_TEST_FAILED=1
            checkpoint_failed=true
          fi
        fi
      else
        echo HV002_CHECKPOINT_VERIFICATION_FAILED=1
        if [[ "$mode" = --checkpoint-only ]]; then return 1; fi
        # Keep collecting migration failure evidence independently of backup tests.
        checkpoint_failed=true
      fi
      if [[ "$mode" = restored-suffix && "$checkpoint_failed" = true ]]; then return 1; fi
    fi
  done
  # Recheck the final governed matrix after all historical transitions.
  if ! run_sql -At -f - < "$ROOT/tests/recovery/replay_final_evaluator_integrity.sql" > "$work/final-evaluator-$attempt.txt" 2>"$work/final-evaluator-error.log"; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=final_evaluator_query
    grep -Eo 'ERROR: +[0-9A-Z]{5}' "$work/final-evaluator-error.log" | sort -u || true
    return 1
  fi
  grep '^HV002_FINAL_EVALUATOR_COUNTS=' "$work/final-evaluator-$attempt.txt"
  if ! node -e 'const fs=require("node:fs");const lines=fs.readFileSync(process.argv[1],"utf8").split(/\r?\n/).filter(l=>l.startsWith("HV002_FINAL_EVALUATOR_COUNTS="));if(lines.length!==1||JSON.parse(lines[0].slice("HV002_FINAL_EVALUATOR_COUNTS=".length)).passed!==true)process.exit(1)' "$work/final-evaluator-$attempt.txt"; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=final_evaluator_semantics
    return 1
  fi
  echo HV002_FINAL_EVALUATOR_SEMANTICS=PASS
  # Exercise exact app-facing read projections as both public roles.
  if ! run_sql -At -f - < "$ROOT/tests/recovery/replay_application_database_contract.sql" > "$work/application-contract-$attempt.txt" 2>"$work/application-contract-error.log"; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=application_database_contract
    grep -Eo 'ERROR: +[0-9A-Z]{5}' "$work/application-contract-error.log" | sort -u || true
    return 1
  fi
  if [[ "$(grep -cx HV002_APPLICATION_DATABASE_CONTRACT=PASS "$work/application-contract-$attempt.txt")" != 1 ]]; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=application_database_contract_receipt
    return 1
  fi
  grep '^HV002_APP.*=PASS$' "$work/application-contract-$attempt.txt"
  # Compile the actual committed Globe loader and SDK only after full SQL replay.
  # npm installation runs with no lifecycle scripts; the application runs with
  # network access limited to the disposable database's loopback namespace.
  if [[ ! -s "$work/globe-http-probe.cjs" ]]; then
    if ! npm ci --ignore-scripts > "$work/application-install.log" 2>&1 ||
       ! ./node_modules/.bin/esbuild tests/recovery/replay_globe_http_contract.ts --bundle --platform=node --target=node24 --format=cjs --outfile="$work/globe-http-probe.cjs" > "$work/application-bundle.log" 2>&1; then
      echo FULL_SCHEMA_REPLAY_BLOCKED=application_http_probe_build
      return 1
    fi
  fi
  if ! bash tests/recovery/run_globe_http_contract.sh "$name" "$work/globe-http-probe.cjs"; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=application_http_contract
    return 1
  fi
  # Reconcile actual successful execution receipts with exact prepared bytes and
  # every expected version/name in the resulting ledger. Extra historical guard
  # rows are separately fingerprinted and never counted as executed migrations.
  if ! run_sql -Atc "select coalesce(json_agg(json_build_object('version',version,'name',name) order by version),'[]'::json) from supabase_migrations.schema_migrations" > "$work/ledger-$attempt.json" ||
     ! node tests/recovery/replay_ledger_proof.mjs "$work/supabase/migrations" "$execution_receipt" "$work/ledger-$attempt.json" "$receipt_offset" "$attempt" "$proof_mode"; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=execution_ledger_reconciliation
    return 1
  fi
  rm -f "$work/ledger-$attempt.json" "$execution_receipt"
  if [[ "$mode" = --resume-checkpoint || "$mode" = restored-suffix ]]; then
    if [[ "$checkpoint_failed" = true ]]; then return 1; fi
    echo "HV002_DEVELOPMENT_SUFFIX_APPLIED=$count"
    return 0
  fi
  if [[ "$mode" = --checkpoint-only || "$checkpoint_failed" = true ]]; then
    echo FULL_SCHEMA_REPLAY_BLOCKED=checkpoint_verification
    return 1
  fi
  echo "FULL_SCHEMA_REPLAY_APPLIED attempt=$attempt count=$count"
  checkpoint_identity
  docker exec "$name" pg_dump -h 127.0.0.1 -U postgres -d postgres --schema-only \
    | sed '/^\\restrict /d; /^\\unrestrict /d' > "$work/schema-$attempt.sql"
  # Only attempt restoration after both independent replays produced equal schemas.
  if [[ "$attempt" = 2 ]]; then
    if ! cmp -s "$work/schema-1.sql" "$work/schema-2.sql"; then
      echo FULL_SCHEMA_REPLAY_BLOCKED=schema_repeatability
      return 1
    fi
    echo FULL_SCHEMA_REPLAY_SCHEMA_REPEATABILITY=PASS
    # The earlier checkpoint proves only the partial prefix. Require a separate
    # independently restored full reconstruction, including cluster globals,
    # full dumpable data, ledger, and catalog, before the logical restore.
    # The helper verifies a fresh network-none target and removes it after
    # creation; restore again from the verified bundle for read-only checks.
    local final_archive="$work/final-reconstruction"
    local final_identity="$work/checkpoint-identity-$attempt.json"
    if ! bash tests/recovery/replay_checkpoint_archive.sh create "$name" "$final_identity" "$final_archive"; then
      echo FULL_DATABASE_RESTORE_BLOCKED=final_cold_archive
      return 1
    fi
    if ! bash tests/recovery/replay_checkpoint_archive.sh restore "$name" "$final_identity" "$final_archive"; then
      echo FULL_DATABASE_RESTORE_BLOCKED=final_independent_restore
      return 1
    fi
    local restored_name="$name-restored"
    if ! docker exec -i "$restored_name" psql -X -h 127.0.0.1 -U postgres -d postgres -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -f - < "$ROOT/tests/recovery/replay_final_evaluator_integrity.sql" > "$work/final-restored-evaluator.txt" 2>"$work/final-evaluator-error.log"; then
      echo FULL_DATABASE_RESTORE_BLOCKED=restored_evaluator_query
      return 1
    fi
    if ! cmp -s "$work/final-evaluator-$attempt.txt" "$work/final-restored-evaluator.txt"; then
      echo FULL_DATABASE_RESTORE_BLOCKED=restored_evaluator_mismatch
      return 1
    fi
    if ! docker exec -i "$restored_name" psql -X -h 127.0.0.1 -U postgres -d postgres -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -f - < "$ROOT/tests/recovery/replay_application_database_contract.sql" > "$work/application-contract-restored.txt" 2>"$work/application-contract-error.log"; then
      echo FULL_DATABASE_RESTORE_BLOCKED=restored_application_database_contract
      return 1
    fi
    if ! cmp -s "$work/application-contract-$attempt.txt" "$work/application-contract-restored.txt"; then
      echo FULL_DATABASE_RESTORE_BLOCKED=restored_application_database_contract_mismatch
      return 1
    fi
    echo HV002_RESTORED_APPLICATION_DATABASE_CONTRACT=PASS
    if ! bash tests/recovery/run_globe_http_contract.sh "$restored_name" "$work/globe-http-probe.cjs"; then
      echo FULL_DATABASE_RESTORE_BLOCKED=restored_application_http_contract
      return 1
    fi
    echo HV002_RESTORED_GLOBE_HTTP_CONTRACT=PASS
    # Compare exact critical row fingerprints as an independent logical check
    # of the physically restored database, without exposing rows or credentials.
    for target in "$name" "$restored_name"; do
      if ! docker exec -i "$target" psql -X -h 127.0.0.1 -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -f - < "$ROOT/tests/recovery/reconstructed_database_fingerprint.sql" > "$work/critical-$target.txt" 2>"$work/final-evaluator-error.log"; then
        echo FULL_DATABASE_RESTORE_BLOCKED=final_independent_critical_fingerprint
        return 1
      fi
      test "$(wc -l < "$work/critical-$target.txt")" = 19
    done
    if ! cmp -s "$work/critical-$name.txt" "$work/critical-$restored_name.txt"; then
      echo FULL_DATABASE_RESTORE_BLOCKED=final_independent_critical_mismatch
      return 1
    fi
    docker rm -f -v "$restored_name" >/dev/null
    # The archive remains private to this disposable CI run.
    if ! node tests/recovery/final_restore_proof.mjs "$final_archive" "$expected_migrations" "$work/critical-$restored_name.txt" "$work/final-restored-evaluator.txt"; then
      echo FULL_DATABASE_RESTORE_BLOCKED=final_restore_receipt
      return 1
    fi
    rm -rf "$final_archive"
    echo FULL_DATABASE_INDEPENDENT_COLD_RESTORE=PASS
    bash tests/recovery/verify_reconstructed_database_restore.sh "$name" "$work"
  fi
  docker rm -f -v "$name" >/dev/null
}
run_replay 1
if [[ "$mode" != clean ]]; then
  git diff --exit-code -- supabase/migrations supabase/release-controls
  echo HV002_DEVELOPMENT_ONLY_NOT_CLEAN_ROOM_CERTIFICATION
  exit 0
fi
run_replay 2
cmp -s "$work/schema-1.sql" "$work/schema-2.sql"
git diff --exit-code -- supabase/migrations supabase/release-controls
echo FULL_SCHEMA_REPLAY_REPEATABLE=PASS
