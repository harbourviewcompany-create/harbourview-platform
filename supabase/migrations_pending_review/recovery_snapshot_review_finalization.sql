-- Pending review only. One transactional review-only finalizer. Do not enable
-- workers or publication until full schema, reviewer workflow and legacy caller
-- exclusion are certified. The existing auto-promote trigger fires on extracted
-- processing_status; skipped explicitly bypasses that automated publication path.
begin;
create function api.hv_finalize_snapshot_review(p_task_id uuid,p_claim_token text,p_candidate jsonb)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare t public.pipeline_tasks; s public.source_snapshots; stage_id uuid;
  candidate_hash text; raw_record jsonb; normalized_record jsonb;
  target_workspace constant uuid:='a85840b4-c522-4cb8-9097-2f6c30a78417';
begin
  if p_candidate is null or jsonb_typeof(p_candidate)<>'object'
    or octet_length(p_candidate::text)>32768 then
    raise exception 'invalid_review_candidate' using errcode='22023';
  end if;
  candidate_hash:=encode(sha256(convert_to(p_candidate::text,'UTF8')),'hex');
  select * into t from public.pipeline_tasks
    where id=p_task_id and queue_name='snapshot_extraction_v1' and task_type='extract_snapshot'
      and claimed_by=p_claim_token for update;
  if not found then raise exception 'claim_not_current'; end if;
  if t.status='done' and t.metadata->>'candidate_sha256'=candidate_hash
    and t.metadata->>'staging_id' is not null then
    return jsonb_build_object('status','already_finalized','staging_id',t.metadata->>'staging_id');
  end if;
  if t.status<>'claimed' or t.claimed_at is null
    or t.claimed_at<=clock_timestamp()-interval '5 minutes' then
    raise exception 'claim_not_current';
  end if;
  select * into s from public.source_snapshots where id::text=t.idempotency_key for update;
  if not found or s.source_id is null or s.fetch_status is distinct from 'success'
    or s.processing_status is distinct from 'pending'
    or nullif(btrim(s.captured_text),'') is null or nullif(btrim(s.raw_html_hash),'') is null
    or t.payload is distinct from jsonb_build_object('snapshot_id',s.id,'source_id',s.source_id,
      'source_url',s.captured_url,'raw_html_hash',s.raw_html_hash,
      'text_sha256',encode(sha256(convert_to(s.captured_text,'UTF8')),'hex')) then
    raise exception 'snapshot_identity_changed';
  end if;
  if exists(select 1 from public.hv_import_staging
    where workspace_id=target_workspace and source_system='source_engine' and source_record_id=s.id::text)
    or exists(select 1 from public.editorial_items where snapshot_id=s.id) then
    raise exception 'existing_handoff_requires_reconciliation';
  end if;
  raw_record:=t.payload||jsonb_build_object('captured_at',s.captured_at,'captured_title',s.captured_title);
  normalized_record:=jsonb_build_object('needs_review',true,'candidate',p_candidate,'snapshot_id',s.id);
  insert into public.hv_import_staging(workspace_id,source_system,source_record_id,source_url,
    import_batch_id,importer_version,transform_version,raw_payload,raw_payload_hash,
    normalized_payload,normalized_hash,proposed_object_class,proposed_classification,
    proposed_title,content_hash,status,review_note)
  values(target_workspace,'source_engine',s.id::text,s.captured_url,t.id,'hv-extract-review-v1','unverified',
    raw_record,encode(sha256(convert_to(raw_record::text,'UTF8')),'hex'),
    normalized_record,encode(sha256(convert_to(normalized_record::text,'UTF8')),'hex'),
    'source_document','internal',left(coalesce(s.captured_title,'Untitled source'),500),
    t.payload->>'text_sha256','needs_review','Unverified extraction candidate; automated publication bypassed.')
  returning id into stage_id;
  update public.source_snapshots set fetch_status='extracted',processing_status='skipped'
    where id=s.id and fetch_status='success' and processing_status='pending';
  if not found then raise exception 'snapshot_acknowledgement_failed'; end if;
  update public.pipeline_tasks set status='done',finished_at=clock_timestamp(),
    metadata=metadata||jsonb_build_object('staging_id',stage_id,'candidate_sha256',candidate_hash)
    where id=t.id and status='claimed' and claimed_by=p_claim_token
      and claimed_at>clock_timestamp()-interval '5 minutes';
  if not found then raise exception 'claim_expired_during_finalization'; end if;
  return jsonb_build_object('status','needs_review','staging_id',stage_id);
end $$;
-- Prevent generic administrative patch/delete or legacy promotion from
-- releasing an unverified v1 candidate. A separately reviewed decision RPC
-- must replace this conservative hold contract before governed release.
create function public.hv_guard_snapshot_review_hold()
returns trigger language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op<>'INSERT' then
    if old.importer_version='hv-extract-review-v1' then
      raise exception 'governed_snapshot_review_required' using errcode='55000';
    end if;
  end if;
  if tg_op<>'DELETE' then
    if new.importer_version='hv-extract-review-v1' and (
      tg_op<>'INSERT' or new.status is distinct from 'needs_review'
      or new.proposed_classification::text is distinct from 'internal'
      or new.promoted_artifact_id is not null or new.reviewed_at is not null
      or new.reviewed_by is not null or new.normalized_payload->>'needs_review' is distinct from 'true'
    ) then
      raise exception 'invalid_snapshot_review_hold' using errcode='55000';
    end if;
    return new;
  end if;
  return old;
end $$;
revoke all on function public.hv_guard_snapshot_review_hold() from public,anon,authenticated;
create trigger hv_snapshot_review_hold_guard
before insert or update or delete on public.hv_import_staging
for each row execute function public.hv_guard_snapshot_review_hold();

revoke all on function api.hv_finalize_snapshot_review(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function api.hv_finalize_snapshot_review(uuid,text,jsonb) to service_role;
commit;
