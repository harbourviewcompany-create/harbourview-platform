// Standalone static checks: node --test tests/recovery/source_snapshot_contract.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../../supabase/migrations_pending_review/'+name,import.meta.url),'utf8');
const security=read('recovery_privileged_rpc_grants.sql');
const recovery=read('recovery_source_snapshot_async.sql');
test('all six privileged RPCs explicitly lose untrusted execute grants',()=>{
  assert.equal((security.match(/^revoke execute on function .* from PUBLIC, anon, authenticated;/gm)||[]).length,6);
  for(const role of ['anon','authenticated','service_role','postgres'])
    assert.ok(security.includes("has_function_privilege('"+role+"'"));
});
test('dispatcher queues and collector never waits for an uncommitted response',()=>{
  const [dispatch,collector]=recovery.split('create function hv_capture_internal.collect');
  assert.ok(dispatch.includes('net.http_get('));
  assert.ok(!dispatch.includes('net._http_response'));
  assert.ok(collector.includes('net._http_response'));
  assert.ok(!recovery.includes('net._await_response'));
  assert.ok(!collector.includes('net.http_get('));
});
test('private queue, bounded concurrency, restricted sources',()=>{
  assert.match(recovery,/source_id uuid primary key/);
  assert.match(recovery,/request_id bigint not null unique/);
  assert.match(recovery,/enable row level security/);
  assert.match(recovery,/revoke all on schema hv_capture_internal from public, anon, authenticated, service_role/);
  assert.match(recovery,/100-outstanding/);
  assert.match(recovery,/for update of sr skip locked/);
  assert.match(recovery,/not sr.requires_auth/);
  assert.match(recovery,/or source.requires_auth/);
});
test('failure handling and release isolation',()=>{
  for(const s of ['response_missing_or_expired','request_timed_out','unsupported_content_type','consecutive_failures','then \'pending\' else \'skipped\''])
    assert.ok(recovery.includes(s),s);
  assert.ok(!/^\s*select\s+cron\./mi.test(recovery));
  assert.ok(recovery.indexOf('insert into public.source_snapshots') < recovery.lastIndexOf('delete from hv_capture_internal.requests'));
});
