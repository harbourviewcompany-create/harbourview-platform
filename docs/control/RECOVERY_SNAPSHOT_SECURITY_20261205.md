# Recovery candidate — privileged RPCs and source snapshot engine

Status: DEVELOPMENT ONLY. Production release is not approved.

Base: 157768d6fb57482580bc2ab55ed43470c131a964 (main). Registry impact: canonical Harbourview Platform and existing production Supabase mapping remain unchanged. No new hosted service.

## Implemented candidate

1. `supabase/migrations_pending_review/recovery_privileged_rpc_grants.sql`: revoke inherited PUBLIC/anon/authenticated execution on six audited RPCs; assert existing owner/service_role access survives.
2. `supabase/migrations_pending_review/recovery_source_snapshot_async.sql`: private RLS-enabled durable in-flight queue; one request per source; bounded dispatch; separate collector; atomic snapshot/ack; retry backoff; no failed/empty document promotion. The old public dispatcher signature is retained, but the result now reports queued work rather than synchronous capture totals.
3. `tests/recovery/source_snapshot_contract.test.mjs`: standalone static contract checks.
4. `tests/recovery/source_snapshot_async_smoke.sql`: isolated transactional fixtures for successful, timed-out, expired, unreturned, unsupported and repeated collection plus privilege checks.

Affected data: source_registry, source_snapshots and new hv_capture_internal.requests. No historical rows are deleted. Existing snapshot insert triggers remain in place; the coverage-reconciliation trigger must be reviewed for overstatement of verified coverage. Existing public source promotion paths and other Edge Functions are not certified by this patch.

## Evidence and limitations

The original SQL uses net.http_get then net._await_response in the same transaction. pg_net dispatches after commit. Existing scheduler runs as postgres every five minutes. Live schema metadata and RPC ACLs were inspected read-only. Static checks of committed SQL passed; PostgreSQL integration, actual asynchronous dispatch, cross-transaction concurrency, trigger behavior, dependency callers and migration replay are not yet tested. No live SQL changes. Local environment lacks PostgreSQL/Supabase CLI and repository network access. No backup restore verified.

## Mandatory release gates

- Obtain an isolated PostgreSQL/Supabase test environment with matching schema/extensions, no production secrets or network routes. Verify backups/restore before production cutover.
- Review all existing RPC callers and role inheritance, including authenticated UI/API clients and scheduled jobs. Verify source URL allowlisting, redirect/DNS/private-network restrictions, content size bounds and source registry write authorization; scheme checks alone are not SSRF protection. Do not enable the collector against production until these are resolved.
- In isolation disable all schedules. Apply the two draft SQL files in order, then run the SQL fixture with explicit session opt-in. Run node --test tests/recovery/source_snapshot_contract.test.mjs and full repository checks. Separately exercise actual pg_net requests to a controlled fixture endpoint across commits; prove no wait before commit, leases, restart/expiry, concurrency, response TTL and rollback behavior. Validate PDF processing in the existing document pipeline; do not report unsupported documents as captured. Verify downstream extraction and provenance.
- Review migration drift and assign real migration versions using the supported repository/CLI process. Keep drafts outside automatic migration discovery until approved.
- Before installing the async candidate in production, pause the existing dispatcher and any competing capture workers, preserve ACL hardening, verify no in-flight work, install reviewed schema changes, and enable a separately scheduled collector as the database owner. Only then resume the bounded dispatcher. Confirm scheduling, permissions, audit logs, storage, data quality and seven-day reliability.
- If rollback is required, pause dispatch, drain or explicitly reconcile pending request IDs, preserve all snapshots and grants hardening, and forward-fix the collector. Do not reactivate the known-defective synchronous loop as an operational rollback. Never delete pending or historical data without an approved recovery plan.

Approval boundary: no merge, production database apply, cron changes, deployment, credential rotation, infrastructure deletion or additional spend without explicit approval. No automatic preview requested.
