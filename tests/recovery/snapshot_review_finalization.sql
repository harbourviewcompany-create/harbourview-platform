begin;
do $$ begin
  if current_setting('hv.recovery_test_isolated',true) is distinct from 'yes'
    or exists(select 1 from cron.job where active) then raise exception 'isolated database required'; end if;
  if has_function_privilege('anon','api.hv_finalize_snapshot_review(uuid,text,jsonb)','execute')
    or has_function_privilege('authenticated','api.hv_finalize_snapshot_review(uuid,text,jsonb)','execute')
    then raise exception 'client finalization grant'; end if;
end $$;
insert into public.source_registry(id,source_url) values
 ('10000000-0000-4000-8000-000000000010','https://fixture.invalid/review');
insert into public.source_snapshots(id,source_id,captured_url,captured_text,raw_html_hash,fetch_status,processing_status)
select ('20000000-0000-4000-8000-0000000000'||n)::uuid,
 '10000000-0000-4000-8000-000000000010','https://fixture.invalid/review','fixture evidence','fixture-hash','success','pending'
from generate_series(10,12) n;
set local role service_role;
do $$
declare c jsonb; r jsonb; task uuid; token text; stage uuid;
  candidate jsonb:='{"summary":"unverified fixture candidate"}';
  snap uuid:='20000000-0000-4000-8000-000000000010';
begin
  perform api.hv_enqueue_snapshot_extraction(snap);
  c:=api.hv_claim_snapshot_extraction(); task:=(c->>'task_id')::uuid; token:=c->>'claim_token';
  if task is null or token is null then raise exception 'fixture claim missing'; end if;
  begin
    perform api.hv_finalize_snapshot_review(task,'wrong-token',candidate);
    raise exception 'unexpected successful stale token';
  exception when raise_exception then
    if SQLERRM<>'claim_not_current' then raise; end if;
  end;
  update public.source_snapshots set captured_text='changed fixture' where id=snap;
  begin
    perform api.hv_finalize_snapshot_review(task,token,candidate);
    raise exception 'unexpected successful changed snapshot';
  exception when raise_exception then
    if SQLERRM<>'snapshot_identity_changed' then raise; end if;
  end;
  update public.source_snapshots set captured_text='fixture evidence' where id=snap;
  perform set_config('hv.fixture_fail_finalize','yes',true);
  begin
    perform api.hv_finalize_snapshot_review(task,token,candidate);
    raise exception 'injected failure did not occur';
  exception when raise_exception then
    if SQLERRM<>'injected_finalization_failure' then raise; end if;
  end;
  perform set_config('hv.fixture_fail_finalize','no',true);
  if exists(select 1 from public.hv_import_staging where source_record_id=snap::text)
    or not exists(select 1 from public.source_snapshots where id=snap and fetch_status='success' and processing_status='pending')
    or not exists(select 1 from public.pipeline_tasks where id=task and status='claimed')
    then raise exception 'partial transaction survived rollback'; end if;
  r:=api.hv_finalize_snapshot_review(task,token,candidate); stage:=(r->>'staging_id')::uuid;
  if r->>'status'<>'needs_review' or stage is null then raise exception 'finalization response incorrect'; end if;
  if not exists(select 1 from public.hv_import_staging where id=stage and source_record_id=snap::text
       and status='needs_review' and proposed_classification='internal'
       and normalized_payload->>'needs_review'='true' and promoted_artifact_id is null
       and raw_payload->>'snapshot_id'=snap::text and length(content_hash)=64)
    or not exists(select 1 from public.source_snapshots where id=snap and fetch_status='extracted' and processing_status='skipped')
    or not exists(select 1 from public.pipeline_tasks where id=task and status='done')
    then raise exception 'atomic held review contract failed'; end if;
  r:=api.hv_finalize_snapshot_review(task,token,candidate);
  if r->>'status'<>'already_finalized' or (r->>'staging_id')::uuid<>stage
    then raise exception 'response-loss replay incorrect'; end if;
  begin
    perform api.hv_finalize_snapshot_review(task,token,'{"summary":"changed"}');
    raise exception 'unexpected accepted different payload replay';
  exception when raise_exception then
    if SQLERRM<>'claim_not_current' then raise; end if;
  end;
  if (select count(*) from public.hv_import_staging where source_record_id=snap::text)<>1
    then raise exception 'duplicate review handoff'; end if;
  -- Generic staging mutations cannot promote, alter or delete a held candidate.
  begin
    update public.hv_import_staging set status='approved' where id=stage;
    raise exception 'hold allowed generic approval';
  exception when object_not_in_prerequisite_state then
    if SQLERRM<>'governed_snapshot_review_required' then raise; end if;
  end;
  begin
    update public.hv_import_staging set importer_version='legacy' where id=stage;
    raise exception 'hold allowed importer rewrite';
  exception when object_not_in_prerequisite_state then
    if SQLERRM<>'governed_snapshot_review_required' then raise; end if;
  end;
  begin
    delete from public.hv_import_staging where id=stage;
    raise exception 'hold allowed generic deletion';
  exception when object_not_in_prerequisite_state then
    if SQLERRM<>'governed_snapshot_review_required' then raise; end if;
  end;
  if not exists(select 1 from public.hv_import_staging where id=stage and status='needs_review'
    and importer_version='hv-extract-review-v1') then raise exception 'held candidate changed'; end if;
  -- Unrelated legacy rows retain existing behavior.
  insert into public.hv_import_staging(workspace_id,source_system,import_batch_id,raw_payload_hash,status)
    values('a85840b4-c522-4cb8-9097-2f6c30a78417','fixture_legacy',gen_random_uuid(),'fixture','pending');
  update public.hv_import_staging set status='approved' where source_system='fixture_legacy';
  if not exists(select 1 from public.hv_import_staging where source_system='fixture_legacy' and status='approved')
    then raise exception 'legacy staging unexpectedly blocked'; end if;
  snap:='20000000-0000-4000-8000-000000000011';
  perform api.hv_enqueue_snapshot_extraction(snap);
  c:=api.hv_claim_snapshot_extraction(); task:=(c->>'task_id')::uuid; token:=c->>'claim_token';
  update public.pipeline_tasks set claimed_at=clock_timestamp()-interval '6 minutes' where id=task;
  begin
    perform api.hv_finalize_snapshot_review(task,token,candidate);
    raise exception 'unexpected expired finalization';
  exception when raise_exception then
    if SQLERRM<>'claim_not_current' then raise; end if;
  end;
  if exists(select 1 from public.hv_import_staging where source_record_id=snap::text)
    then raise exception 'expired claim wrote candidate'; end if;
end $$;
reset role;
rollback;
