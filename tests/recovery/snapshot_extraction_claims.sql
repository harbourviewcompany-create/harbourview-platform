-- Disposable PostgreSQL only; uses historical queue table DDL and synthetic snapshot fixture.
begin;
do $$ begin
  if current_setting('hv.recovery_test_isolated',true) is distinct from 'yes'
     or exists(select 1 from cron.job where active) then raise exception 'isolated database required'; end if;
  if has_function_privilege('anon','api.hv_enqueue_snapshot_extraction(uuid)','execute')
     or has_function_privilege('authenticated','api.hv_claim_snapshot_extraction()','execute')
     or has_function_privilege('authenticated','api.hv_fail_snapshot_extraction(uuid,text,boolean)','execute')
     then raise exception 'client execution grant'; end if;
end $$;
insert into public.source_registry(id,source_url) values
 ('10000000-0000-4000-8000-000000000001','https://fixture.invalid/claim');
insert into public.source_snapshots(id,source_id,captured_url,captured_text,raw_html_hash,fetch_status,processing_status) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','https://fixture.invalid/claim','fixture evidence','fixture-hash','success','pending'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','https://fixture.invalid/claim',null,'fixture-hash','success','pending'),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','https://fixture.invalid/claim','fixture evidence','fixture-hash','extract_failed','pending'),
 ('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','https://fixture.invalid/claim','fixture evidence','fixture-hash','success','pending');
insert into public.pipeline_tasks(queue_name,task_type,payload,idempotency_key)
 values('unrelated','fixture','{}','unrelated');
set local role service_role;
do $$
declare c jsonb; d jsonb; task uuid; token text;
begin
  if not api.hv_enqueue_snapshot_extraction('20000000-0000-4000-8000-000000000001')
    or api.hv_enqueue_snapshot_extraction('20000000-0000-4000-8000-000000000001')
    or api.hv_enqueue_snapshot_extraction('20000000-0000-4000-8000-000000000002')
    or api.hv_enqueue_snapshot_extraction('20000000-0000-4000-8000-000000000003')
    then raise exception 'enqueue eligibility or deduplication failed'; end if;
  c:=api.hv_claim_snapshot_extraction();
  if c is null or (c->>'attempt')::int<>1 or api.hv_claim_snapshot_extraction() is not null
    then raise exception 'claim not exclusive'; end if;
  task:=(c->>'task_id')::uuid; token:=c->>'claim_token';
  if api.hv_fail_snapshot_extraction(task,'wrong-token',true)<>'claim_not_current'
    or api.hv_fail_snapshot_extraction(task,token,true)<>'retry_scheduled'
    or api.hv_claim_snapshot_extraction() is not null
    then raise exception 'fencing or retry backoff failed'; end if;
  update public.pipeline_tasks set available_at=now()-interval '1 second' where id=task;
  d:=api.hv_claim_snapshot_extraction();
  if d is null or d->>'claim_token'=token or (d->>'attempt')::int<>2
    or api.hv_fail_snapshot_extraction(task,token,false)<>'claim_not_current'
    then raise exception 'new token or attempt failed'; end if;
  if api.hv_fail_snapshot_extraction(task,d->>'claim_token',true)<>'retry_scheduled' then raise exception 'second retry failed'; end if;
  update public.pipeline_tasks set available_at=now()-interval '1 second' where id=task;
  d:=api.hv_claim_snapshot_extraction();
  if d is null or (d->>'attempt')::int<>3
    or api.hv_fail_snapshot_extraction(task,d->>'claim_token',true)<>'reconciliation_required'
    or api.hv_fail_snapshot_extraction(task,d->>'claim_token',true)<>'claim_not_current'
    then raise exception 'attempt ceiling or repeated settlement failed'; end if;
  if (select count(*) from public.dead_letter_tasks where original_task_id=task and failure_reason='attempts_exhausted')<>1
    then raise exception 'dead letter missing or duplicated'; end if;
  if not api.hv_enqueue_snapshot_extraction('20000000-0000-4000-8000-000000000004') then raise exception 'second snapshot enqueue failed'; end if;
  d:=api.hv_claim_snapshot_extraction(); task:=(d->>'task_id')::uuid;
  update public.pipeline_tasks set claimed_at=now()-interval '6 minutes' where id=task;
  if api.hv_fail_snapshot_extraction(task,d->>'claim_token',true)<>'reconciliation_required'
    then raise exception 'expired claim not routed to reconciliation'; end if;
  -- Separate the mutating function call from the visibility assertion. SQL
  -- subexpressions may be evaluated in a different order and under the prior snapshot.
  if not exists(select 1 from public.dead_letter_tasks where original_task_id=task and failure_reason='lease_expired')
    then raise exception 'expired claim dead letter missing'; end if;
  if not exists(select 1 from public.pipeline_tasks where queue_name='unrelated' and status='queued')
    then raise exception 'unrelated queue modified'; end if;
end $$;
reset role;

-- Abandoned claims are reconciled in bounded batches; do not resubmit work
-- whose side effects are unknown. Separate writes and assertions.
insert into public.source_snapshots(id,source_id,captured_url,captured_text,raw_html_hash,fetch_status,processing_status)
select ('20000000-0000-4000-8000-00000000000'||n)::uuid,
 '10000000-0000-4000-8000-000000000001','https://fixture.invalid/claim','fixture evidence','fixture-hash','success','pending'
from generate_series(5,7) n;
set local role service_role;
do $$
declare c jsonb; a uuid; b uuid; live uuid; n integer;
begin
  if has_function_privilege('anon','api.hv_reconcile_expired_snapshot_claims(integer)','execute')
     or has_function_privilege('authenticated','api.hv_reconcile_expired_snapshot_claims(integer)','execute')
     then raise exception 'client reconciliation grant'; end if;
  begin
    perform api.hv_reconcile_expired_snapshot_claims(101);
    raise exception 'unbounded reconciliation accepted';
  exception when invalid_parameter_value then null;
  end;
  perform api.hv_enqueue_snapshot_extraction('20000000-0000-4000-8000-000000000005');
  perform api.hv_enqueue_snapshot_extraction('20000000-0000-4000-8000-000000000006');
  perform api.hv_enqueue_snapshot_extraction('20000000-0000-4000-8000-000000000007');
  c:=api.hv_claim_snapshot_extraction(); a:=(c->>'task_id')::uuid;
  c:=api.hv_claim_snapshot_extraction(); b:=(c->>'task_id')::uuid;
  c:=api.hv_claim_snapshot_extraction(); live:=(c->>'task_id')::uuid;
  if a is null or b is null or live is null then raise exception 'fixture claim missing'; end if;
  update public.pipeline_tasks set claimed_at=clock_timestamp()-interval '7 minutes' where id=a;
  update public.pipeline_tasks set claimed_at=clock_timestamp()-interval '6 minutes' where id=b;
  n:=api.hv_reconcile_expired_snapshot_claims(1);
  if n<>1 then raise exception 'bounded sweep count wrong'; end if;
  if not exists(select 1 from public.pipeline_tasks where id=a and status='dead')
     or not exists(select 1 from public.pipeline_tasks where id=b and status='claimed')
     then raise exception 'oldest-first sweep incorrect'; end if;
  n:=api.hv_reconcile_expired_snapshot_claims(25);
  if n<>1 then raise exception 'remaining expired claim not settled'; end if;
  n:=api.hv_reconcile_expired_snapshot_claims(25);
  if n<>0 then raise exception 'repeated sweep produced side effects'; end if;
  if (select count(*) from public.dead_letter_tasks where original_task_id in (a,b) and failure_reason='lease_expired')<>2
    or not exists(select 1 from public.pipeline_tasks where id=live and status='claimed')
    then raise exception 'dead-letter or active claim preservation failed'; end if;
end $$;
reset role;
rollback;
