-- Pending review only. Reuse the existing artifact/job/attempt/vector tables.
-- No direct API views over private embedding or attempt rows; no backfill,
-- scheduler, paid inference, existing-vector replacement or publication.
begin;
create function api.hv_claim_artifact_embedding_v2()
returns jsonb language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare j public.hv_processing_jobs; a public.hv_artifacts; token text; chunks jsonb; fingerprint text;
begin
  select q.* into j from public.hv_processing_jobs q
  where q.job_type='embed' and q.status='pending' and q.scheduled_at<=clock_timestamp()
    and q.attempt_count<q.max_attempts and q.artifact_id is not null
    and not exists(select 1 from public.hv_embeddings e where e.artifact_id=q.artifact_id and e.is_current)
    and not exists(select 1 from public.hv_processing_jobs x where x.artifact_id=q.artifact_id
      and x.job_type='embed' and x.status in ('claimed','running'))
  order by q.priority,q.scheduled_at,q.id limit 1 for update of q skip locked;
  if not found then return null; end if;
  -- Artifact lock serializes distinct jobs targeting the same artifact.
  select * into a from public.hv_artifacts where id=j.artifact_id and workspace_id=j.workspace_id for update;
  if not found or exists(select 1 from public.hv_embeddings where artifact_id=j.artifact_id and is_current)
    or exists(select 1 from public.hv_processing_jobs where artifact_id=j.artifact_id and id<>j.id
      and job_type='embed' and status in ('claimed','running')) then return null; end if;
  chunks:='[]'::jsonb;
  if nullif(btrim(a.title),'') is not null then
    chunks:=chunks||jsonb_build_array(jsonb_build_object('field','title','text',left(btrim(a.title),8000)));
  end if;
  if nullif(btrim(a.body),'') is not null then
    chunks:=chunks||jsonb_build_array(jsonb_build_object('field','body','text',left(btrim(a.body),8000)));
  end if;
  if jsonb_array_length(chunks)=0 then
    update public.hv_processing_jobs set status='dead_letter',last_error='no_embeddable_text',
      dead_letter_reason='no_embeddable_text',dead_lettered_at=clock_timestamp() where id=j.id;
    return jsonb_build_object('status','reconciliation_required','job_id',j.id);
  end if;
  fingerprint:=encode(sha256(convert_to(jsonb_build_array(a.title,a.body)::text,'UTF8')),'hex');
  token:='hv-embed-v2:'||gen_random_uuid()::text;
  update public.hv_processing_jobs set status='running',claimed_by=token,worker_version='6.0.0',
    claimed_at=clock_timestamp(),started_at=clock_timestamp(),attempt_count=attempt_count+1,
    output_payload=jsonb_build_object('input_sha256',fingerprint)
    where id=j.id returning * into j;
  insert into public.hv_job_attempts(job_id,attempt_num,status,worker_id,worker_version)
    values(j.id,j.attempt_count,'started',token,'6.0.0');
  return jsonb_build_object('status','claimed','job_id',j.id,'artifact_id',a.id,'claim_token',token,
    'attempt',j.attempt_count,'input_sha256',fingerprint,'chunks',chunks,
    'expires_at',j.claimed_at+interval '5 minutes');
end $$;

-- The only supported v2 model is the existing local 384-dimensional runtime.
-- Derive identity and chunk text from locked source rows, never caller fields.
create function api.hv_finalize_artifact_embedding_v2(p_job_id uuid,p_claim_token text,p_vectors jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare j public.hv_processing_jobs; a public.hv_artifacts; chunks jsonb:='[]'::jsonb;
  v extensions.vector; idx integer; chunk jsonb; receipt_hash text; fingerprint text; changed integer;
begin
  if p_vectors is null or jsonb_typeof(p_vectors)<>'array' or octet_length(p_vectors::text)>131072 then
    raise exception 'invalid_embedding_vectors' using errcode='22023'; end if;
  if jsonb_array_length(p_vectors) not between 1 and 2 then
    raise exception 'invalid_embedding_vectors' using errcode='22023'; end if;
  receipt_hash:=encode(sha256(convert_to(p_vectors::text,'UTF8')),'hex');
  select * into j from public.hv_processing_jobs where id=p_job_id and job_type='embed'
    and worker_version='6.0.0' and claimed_by=p_claim_token for update;
  if not found then raise exception 'embedding_claim_not_current' using errcode='55000'; end if;
  if j.status='completed' and j.output_payload->>'vector_sha256'=receipt_hash then
    return jsonb_build_object('status','already_completed','job_id',j.id,'chunks_embedded',j.output_payload->'chunks_embedded');
  end if;
  if j.status<>'running' or j.claimed_at is null or j.claimed_at<=clock_timestamp()-interval '5 minutes' then
    raise exception 'embedding_claim_not_current' using errcode='55000'; end if;
  select * into a from public.hv_artifacts where id=j.artifact_id and workspace_id=j.workspace_id for update;
  if not found then raise exception 'embedding_source_missing' using errcode='55000'; end if;
  fingerprint:=encode(sha256(convert_to(jsonb_build_array(a.title,a.body)::text,'UTF8')),'hex');
  if fingerprint is distinct from j.output_payload->>'input_sha256' then
    raise exception 'embedding_source_changed' using errcode='55000'; end if;
  if exists(select 1 from public.hv_embeddings where artifact_id=a.id and is_current) then
    raise exception 'embedding_reconciliation_required' using errcode='55000'; end if;
  if nullif(btrim(a.title),'') is not null then
    chunks:=chunks||jsonb_build_array(jsonb_build_object('field','title','text',left(btrim(a.title),8000)));
  end if;
  if nullif(btrim(a.body),'') is not null then
    chunks:=chunks||jsonb_build_array(jsonb_build_object('field','body','text',left(btrim(a.body),8000)));
  end if;
  if jsonb_array_length(chunks)<>jsonb_array_length(p_vectors) then
    raise exception 'invalid_embedding_vectors' using errcode='22023'; end if;
  for idx in 0..jsonb_array_length(chunks)-1 loop
    if jsonb_typeof(p_vectors->idx)<>'array' then raise exception 'invalid_embedding_vectors' using errcode='22023'; end if;
    if jsonb_array_length(p_vectors->idx)<>384 or exists(
      select 1 from jsonb_array_elements(p_vectors->idx) x where jsonb_typeof(x)<>'number'
    ) then raise exception 'invalid_embedding_vectors' using errcode='22023'; end if;
    -- pgvector rejects non-finite/out-of-range values at cast time.
    v:=(p_vectors->idx)::text::extensions.vector;
    if extensions.vector_dims(v)<>384 or extensions.vector_norm(v)<=0 then
      raise exception 'invalid_embedding_vectors' using errcode='22023'; end if;
    chunk:=chunks->idx;
    insert into public.hv_embeddings(artifact_id,workspace_id,model_id,model_provider,model_version,
      dimensions,chunk_index,chunk_text,chunk_tokens,source_field,content_hash,is_current,embedding_384)
      values(a.id,a.workspace_id,'gte-small','supabase_onnx','gte-small-onnx-quantized',384,
        idx,chunk->>'text',ceil(length(chunk->>'text')/4.0)::integer,chunk->>'field',
        encode(sha256(convert_to(chunk->>'text','UTF8')),'hex'),true,v);
  end loop;
  update public.hv_job_attempts set status='completed',ended_at=clock_timestamp(),
    duration_ms=least(2147483647,greatest(0,extract(epoch from (clock_timestamp()-started_at))*1000))::integer,
    output_hash=receipt_hash
    where job_id=j.id and attempt_num=j.attempt_count and status='started' and worker_id=p_claim_token;
  get diagnostics changed=row_count;
  if changed<>1 then raise exception 'embedding_attempt_unconfirmed' using errcode='55000'; end if;
  update public.hv_processing_jobs set status='completed',completed_at=clock_timestamp(),
    output_payload=jsonb_build_object('input_sha256',fingerprint,'vector_sha256',receipt_hash,
      'chunks_embedded',jsonb_array_length(chunks),'model','gte-small','provider','supabase_onnx','dimensions',384)
    where id=j.id and status='running' and claimed_by=p_claim_token
      and claimed_at>clock_timestamp()-interval '5 minutes';
  if not found then raise exception 'embedding_claim_expired' using errcode='55000'; end if;
  -- Deliberately no artifact lifecycle advancement: evidence/release is separate.
  return jsonb_build_object('status','completed','job_id',j.id,'chunks_embedded',jsonb_array_length(chunks));
end $$;

-- Explicit reconciliation, not automatic requeue. Ambiguous outcomes cannot
-- overwrite a completed job or its audit record.
create function api.hv_fail_artifact_embedding_v2(p_job_id uuid,p_claim_token text,p_reason text)
returns text language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare j public.hv_processing_jobs; changed integer;
begin
  if p_reason is null or p_reason not in ('provider_failure','invalid_vectors','finalization_unconfirmed','lease_expired') then
    raise exception 'invalid_embedding_failure_reason' using errcode='22023'; end if;
  select * into j from public.hv_processing_jobs where id=p_job_id and job_type='embed'
    and worker_version='6.0.0' and claimed_by=p_claim_token for update;
  if not found or j.status<>'running' then return 'claim_not_current'; end if;
  update public.hv_job_attempts set status='failed',ended_at=clock_timestamp(),error=p_reason
    where job_id=j.id and attempt_num=j.attempt_count and worker_id=p_claim_token and status='started';
  get diagnostics changed=row_count;
  if changed<>1 then raise exception 'embedding_attempt_unconfirmed' using errcode='55000'; end if;
  update public.hv_processing_jobs set status='dead_letter',failed_at=clock_timestamp(),last_error=p_reason,
    dead_lettered_at=clock_timestamp(),dead_letter_reason=p_reason where id=j.id;
  return 'reconciliation_required';
end $$;

-- Abandoned v2 claims require explicit bounded settlement. Legacy claims
-- are left untouched for separate historical reconciliation.
create function api.hv_reconcile_expired_artifact_embeddings_v2(p_limit integer default 25)
returns integer language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare j record; settled integer:=0;
begin
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'invalid_embedding_reconciliation_limit' using errcode='22023'; end if;
  for j in select id,claimed_by from public.hv_processing_jobs
    where job_type='embed' and status='running' and worker_version='6.0.0'
      and claimed_by like 'hv-embed-v2:%' and claimed_at<=clock_timestamp()-interval '5 minutes'
    order by claimed_at,id limit p_limit for update skip locked
  loop
    if api.hv_fail_artifact_embedding_v2(j.id,j.claimed_by,'lease_expired')='reconciliation_required'
      then settled:=settled+1; end if;
  end loop;
  return settled;
end $$;
revoke all on function api.hv_reconcile_expired_artifact_embeddings_v2(integer) from public,anon,authenticated;
grant execute on function api.hv_reconcile_expired_artifact_embeddings_v2(integer) to service_role;

revoke all on function api.hv_claim_artifact_embedding_v2(),
 api.hv_finalize_artifact_embedding_v2(uuid,text,jsonb),api.hv_fail_artifact_embedding_v2(uuid,text,text)
 from public,anon,authenticated;
grant execute on function api.hv_claim_artifact_embedding_v2(),
 api.hv_finalize_artifact_embedding_v2(uuid,text,jsonb),api.hv_fail_artifact_embedding_v2(uuid,text,text)
 to service_role;

-- Outcome reconciliation is intentionally read-only. A current embedding row
-- is a persistence indicator, not proof of vector completeness or retrieval quality.
create function api.hv_artifact_embedding_integrity_v2()
returns jsonb language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
  with completed as (
    select j.id, j.artifact_id, j.workspace_id,
      exists(select 1 from public.hv_embeddings e
        where e.artifact_id=j.artifact_id and e.workspace_id=j.workspace_id
          and e.is_current) as has_current_row
    from public.hv_processing_jobs j
    where j.job_type='embed' and j.status='completed'
  ), totals as (
    select count(*) as completed_jobs,
      count(*) filter(where not has_current_row) as completed_without_current_row,
      count(distinct artifact_id) filter(where not has_current_row) as distinct_artifacts_missing_current_row
    from completed
  )
  select jsonb_build_object(
    'checked_at',statement_timestamp(),
    'status',case when completed_without_current_row>0 then 'critical'
      when completed_jobs=0 then 'unknown' else 'no_missing_current_rows_observed' end,
    'completed_jobs',completed_jobs,
    'completed_without_current_row',completed_without_current_row,
    'distinct_artifacts_missing_current_row',distinct_artifacts_missing_current_row
  ) from totals
$$;
revoke all on function api.hv_artifact_embedding_integrity_v2() from public,anon,authenticated;
grant execute on function api.hv_artifact_embedding_integrity_v2() to service_role;

commit;
