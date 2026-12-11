begin;
do $$ begin
  if current_setting('hv.recovery_test_isolated',true) is distinct from 'yes'
    or current_setting('cron.launch_active_jobs',true) is distinct from 'off' then raise exception 'isolated database required'; end if;
  if has_function_privilege('anon','api.hv_claim_artifact_embedding_v2()','execute')
    or has_function_privilege('authenticated','api.hv_claim_artifact_embedding_v2()','execute')
    or has_function_privilege('anon','api.hv_finalize_artifact_embedding_v2(uuid,text,jsonb)','execute')
    or has_function_privilege('authenticated','api.hv_finalize_artifact_embedding_v2(uuid,text,jsonb)','execute')
    or has_function_privilege('authenticated','api.hv_fail_artifact_embedding_v2(uuid,text,text)','execute')
    or has_function_privilege('authenticated','api.hv_reconcile_expired_artifact_embeddings_v2(integer)','execute')
    then raise exception 'unexpected embedding execution grant'; end if;
end $$;
insert into public.workspaces values ('10000000-0000-4000-8000-000000000001');
insert into public.hv_artifacts(id,workspace_id,title,body) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Fixture title','Fixture evidence body'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Second fixture','Second evidence');
insert into public.hv_processing_jobs(id,workspace_id,artifact_id,job_type,job_key,priority,scheduled_at) values
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','embed','fixture:1',1,now()),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','embed','fixture:duplicate',2,now()),
 ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','embed','fixture:2',3,now()+interval '1 hour'),
 ('30000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','classify','fixture:other',1,now());
set local role service_role;
do $$
declare c jsonb; r jsonb; v jsonb; vectors jsonb; task uuid; token text;
  artifact uuid:='20000000-0000-4000-8000-000000000001';
begin
  select jsonb_agg(0.5::numeric) into v from generate_series(1,384);
  vectors:=jsonb_build_array(v,v);
  c:=api.hv_claim_artifact_embedding_v2();
  task:=(c->>'job_id')::uuid; token:=c->>'claim_token';
  if c->>'status' is distinct from 'claimed' or task is distinct from '30000000-0000-4000-8000-000000000001'::uuid
    or c->>'artifact_id' is distinct from artifact::text or jsonb_array_length(c->'chunks')<>2
    then raise exception 'incorrect claim'; end if;
  c:=api.hv_claim_artifact_embedding_v2();
  if c is not null then raise exception 'duplicate artifact or future/unrelated job claimed'; end if;
  begin
    perform api.hv_finalize_artifact_embedding_v2(task,'wrong-token',vectors);
    raise exception 'stale token accepted';
  exception when object_not_in_prerequisite_state then
    if SQLERRM<>'embedding_claim_not_current' then raise; end if;
  end;
  begin
    perform api.hv_finalize_artifact_embedding_v2(task,token,jsonb_build_array(v,'[1]'::jsonb));
    raise exception 'wrong dimensions accepted';
  exception when invalid_parameter_value then null; end;
  if exists(select 1 from public.hv_embeddings where artifact_id=artifact) then raise exception 'partial vector write after malformed second vector'; end if;
  update public.hv_artifacts set body='changed source' where id=artifact;
  begin
    perform api.hv_finalize_artifact_embedding_v2(task,token,vectors);
    raise exception 'changed source accepted';
  exception when object_not_in_prerequisite_state then
    if SQLERRM<>'embedding_source_changed' then raise; end if;
  end;
  update public.hv_artifacts set body='Fixture evidence body' where id=artifact;
  perform set_config('hv.fixture_embed_fail','yes',true);
  begin
    perform api.hv_finalize_artifact_embedding_v2(task,token,vectors);
    raise exception 'expected finalization failure missing';
  exception when raise_exception then
    if SQLERRM<>'injected_embedding_finalize_failure' then raise; end if;
  end;
  perform set_config('hv.fixture_embed_fail','no',true);
  if exists(select 1 from public.hv_embeddings where artifact_id=artifact)
    or not exists(select 1 from public.hv_job_attempts where job_id=task and status='started')
    or not exists(select 1 from public.hv_processing_jobs where id=task and status='running')
    then raise exception 'partial completion after rollback'; end if;
  r:=api.hv_finalize_artifact_embedding_v2(task,token,vectors);
  if r->>'status' is distinct from 'completed' or (r->>'chunks_embedded')::int<>2 then raise exception 'completion receipt missing'; end if;
  if (select count(*) from public.hv_embeddings where artifact_id=artifact and is_current
     and model_id='gte-small' and extensions.vector_dims(embedding_384)=384 and length(content_hash)=64)<>2
    or not exists(select 1 from public.hv_job_attempts where job_id=task and status='completed' and length(output_hash)=64)
    or not exists(select 1 from public.hv_processing_jobs where id=task and status='completed')
    or not exists(select 1 from public.hv_artifacts where id=artifact and lifecycle_stage='normalized')
    then raise exception 'atomic embedding persistence or publication isolation failed'; end if;
  r:=api.hv_finalize_artifact_embedding_v2(task,token,vectors);
  if r->>'status' is distinct from 'already_completed' then raise exception 'identical replay failed'; end if;
  if (select count(*) from public.hv_embeddings where artifact_id=artifact)<>2 then raise exception 'duplicate vector replay'; end if;
  begin
    perform api.hv_finalize_artifact_embedding_v2(task,token,jsonb_build_array(v));
    raise exception 'different replay accepted';
  exception when object_not_in_prerequisite_state then
    if SQLERRM<>'embedding_claim_not_current' then raise; end if;
  end;
  if api.hv_fail_artifact_embedding_v2(task,token,'finalization_unconfirmed')<>'claim_not_current'
    then raise exception 'completed job overwritten'; end if;
  c:=api.hv_claim_artifact_embedding_v2();
  if c is not null then raise exception 'current vector replacement allowed'; end if;
  update public.hv_processing_jobs set scheduled_at=now()-interval '1 second'
    where id='30000000-0000-4000-8000-000000000003';
  c:=api.hv_claim_artifact_embedding_v2();task:=(c->>'job_id')::uuid;token:=c->>'claim_token';
  if task is distinct from '30000000-0000-4000-8000-000000000003'::uuid then raise exception 'second claim missing'; end if;
  update public.hv_processing_jobs set claimed_at=now()-interval '6 minutes' where id=task;
  begin
    perform api.hv_finalize_artifact_embedding_v2(task,token,vectors);
    raise exception 'expired claim accepted';
  exception when object_not_in_prerequisite_state then
    if SQLERRM<>'embedding_claim_not_current' then raise; end if;
  end;
  begin
    perform api.hv_reconcile_expired_artifact_embeddings_v2(101);
    raise exception 'unbounded settlement accepted';
  exception when invalid_parameter_value then null; end;
  if api.hv_reconcile_expired_artifact_embeddings_v2(1)<>1 then raise exception 'expired settlement missing'; end if;
  if api.hv_reconcile_expired_artifact_embeddings_v2(1)<>0 then raise exception 'duplicate expiry settlement'; end if;
  if api.hv_fail_artifact_embedding_v2(task,token,'lease_expired')<>'claim_not_current'
    then raise exception 'duplicate failure settlement accepted'; end if;
  if not exists(select 1 from public.hv_processing_jobs where id=task and status='dead_letter')
    or not exists(select 1 from public.hv_job_attempts where job_id=task and status='failed')
    or exists(select 1 from public.hv_embeddings where artifact_id='20000000-0000-4000-8000-000000000002')
    or not exists(select 1 from public.hv_processing_jobs where job_key='fixture:other' and status='pending')
    then raise exception 'failure settlement or queue isolation incorrect'; end if;
end $$;

-- The monitoring contract must report real persisted outcomes, not job labels.
reset role;
do $$ begin
  if has_function_privilege('anon','api.hv_artifact_embedding_integrity_v2()','execute')
    or has_function_privilege('authenticated','api.hv_artifact_embedding_integrity_v2()','execute')
    or not has_function_privilege('service_role','api.hv_artifact_embedding_integrity_v2()','execute')
    then raise exception 'embedding monitor grant mismatch'; end if;
end $$;
set local role service_role;
do $monitor$
declare m jsonb; before_count bigint;
begin
  m:=api.hv_artifact_embedding_integrity_v2();
  if m->>'status' is distinct from 'no_missing_current_rows_observed'
    or (m->>'completed_jobs')::int is distinct from 1
    or (m->>'completed_without_current_row')::int is distinct from 0
    then raise exception 'valid completion not observed'; end if;
  select count(*) into before_count from public.hv_embeddings;
  insert into public.hv_processing_jobs(id,workspace_id,artifact_id,job_type,job_key,status)
    values ('30000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000002','embed','fixture:legacy-false-completion','completed');
  m:=api.hv_artifact_embedding_integrity_v2();
  if m->>'status' is distinct from 'critical'
    or (m->>'completed_jobs')::int is distinct from 2
    or (m->>'completed_without_current_row')::int is distinct from 1
    or (m->>'distinct_artifacts_missing_current_row')::int is distinct from 1
    then raise exception 'false completion not detected'; end if;
  if (select count(*) from public.hv_embeddings) is distinct from before_count
    or not exists(select 1 from public.hv_processing_jobs where job_key='fixture:legacy-false-completion' and status='completed')
    then raise exception 'monitor modified data'; end if;
end
$monitor$;
reset role;
rollback;
