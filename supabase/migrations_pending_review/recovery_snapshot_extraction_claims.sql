-- Pending review only. Reuse existing pipeline_tasks/dead_letter_tasks.
-- No scheduler, worker activation, or historical backfill. Success finalization
-- is deliberately absent until the staging/publication transaction is certified.
begin;
create function api.hv_enqueue_snapshot_extraction(p_snapshot_id uuid)
returns boolean language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
begin
  insert into public.pipeline_tasks(queue_name,task_type,payload,idempotency_key,max_attempts)
  select 'snapshot_extraction_v1','extract_snapshot',jsonb_build_object('snapshot_id',s.id,'source_id',s.source_id,'source_url',s.captured_url,'raw_html_hash',s.raw_html_hash,'text_sha256',encode(sha256(convert_to(s.captured_text,'UTF8')),'hex')),
    s.id::text,3
  from public.source_snapshots s
  where s.id=p_snapshot_id and s.fetch_status='success'
    and s.source_id is not null and s.processing_status='pending'
    and nullif(btrim(s.captured_text),'') is not null
    and nullif(btrim(s.raw_html_hash),'') is not null
  on conflict(queue_name,idempotency_key) do nothing;
  return found;
end $$;

create function api.hv_claim_snapshot_extraction()
returns jsonb language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare t public.pipeline_tasks;
begin
  select q.* into t from public.pipeline_tasks q
  join public.source_snapshots s on s.id::text=q.idempotency_key
  where q.queue_name='snapshot_extraction_v1' and q.task_type='extract_snapshot'
    and q.status='queued' and q.available_at<=clock_timestamp()
    and q.attempts<q.max_attempts and q.payload=jsonb_build_object('snapshot_id',s.id,'source_id',s.source_id,'source_url',s.captured_url,'raw_html_hash',s.raw_html_hash,'text_sha256',encode(sha256(convert_to(s.captured_text,'UTF8')),'hex'))
    and s.fetch_status='success' and s.processing_status='pending'
    and nullif(btrim(s.captured_text),'') is not null
    and nullif(btrim(s.raw_html_hash),'') is not null
  order by q.priority desc,q.available_at,q.created_at,q.id
  limit 1 for update of q skip locked;
  if not found then return null; end if;
  update public.pipeline_tasks set status='claimed',claimed_at=clock_timestamp(),
    claimed_by=gen_random_uuid()::text,attempts=attempts+1
    where id=t.id returning * into t;
  return jsonb_build_object('task_id',t.id,'snapshot_id',t.idempotency_key,
    'claim_token',t.claimed_by,'attempt',t.attempts,'expires_at',t.claimed_at+interval '5 minutes','source_identity',t.payload);
end $$;

-- Only an explicit pre-write failure can request retry. Ambiguous effects or
-- expired claims go to the existing dead-letter table, not automatic replay.
create function api.hv_fail_snapshot_extraction(p_task_id uuid,p_claim_token text,p_safe_to_retry boolean)
returns text language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare t public.pipeline_tasks; reason text;
begin
  select * into t from public.pipeline_tasks
    where id=p_task_id and queue_name='snapshot_extraction_v1' and task_type='extract_snapshot'
      and status='claimed' and claimed_by=p_claim_token for update;
  if not found then return 'claim_not_current'; end if;
  if p_safe_to_retry is true and t.claimed_at>clock_timestamp()-interval '5 minutes'
     and t.attempts<t.max_attempts then
    update public.pipeline_tasks set status='queued',claimed_at=null,claimed_by=null,
      available_at=clock_timestamp()+make_interval(secs=>60*t.attempts),
      last_error='confirmed_pre_write_failure' where id=t.id;
    return 'retry_scheduled';
  end if;
  reason:=case when t.claimed_at<=clock_timestamp()-interval '5 minutes' then 'lease_expired'
    when p_safe_to_retry is not true then 'ambiguous_handoff'
    else 'attempts_exhausted' end;
  insert into public.dead_letter_tasks(original_task_id,queue_name,task_type,payload,failure_reason,attempts)
    values(t.id,t.queue_name,t.task_type,t.payload,reason,t.attempts);
  update public.pipeline_tasks set status='dead',last_error=reason,finished_at=clock_timestamp()
    where id=t.id;
  return 'reconciliation_required';
end $$;

-- Expired claims are ambiguous, never automatically re-extracted. The bounded
-- sweep locks only this queue, reuses the same fenced failure transaction,
-- and preserves unrelated task state. No scheduler is installed.
create function api.hv_reconcile_expired_snapshot_claims(p_limit integer default 25)
returns integer language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare t record; settled integer:=0; outcome text;
begin
  if p_limit is null or p_limit<1 or p_limit>100 then
    raise exception 'invalid_reconciliation_limit' using errcode='22023';
  end if;
  for t in select id,claimed_by from public.pipeline_tasks
    where queue_name='snapshot_extraction_v1' and task_type='extract_snapshot'
      and status='claimed' and claimed_at<=clock_timestamp()-interval '5 minutes'
    order by claimed_at,id limit p_limit for update skip locked
  loop
    outcome:=api.hv_fail_snapshot_extraction(t.id,t.claimed_by,false);
    if outcome='reconciliation_required' then settled:=settled+1; end if;
  end loop;
  return settled;
end $$;

revoke all on function api.hv_reconcile_expired_snapshot_claims(integer) from public,anon,authenticated;
grant execute on function api.hv_reconcile_expired_snapshot_claims(integer) to service_role;

revoke all on function api.hv_enqueue_snapshot_extraction(uuid),
  api.hv_claim_snapshot_extraction(),api.hv_fail_snapshot_extraction(uuid,text,boolean)
  from public,anon,authenticated;
grant execute on function api.hv_enqueue_snapshot_extraction(uuid),
  api.hv_claim_snapshot_extraction(),api.hv_fail_snapshot_extraction(uuid,text,boolean) to service_role;
commit;
