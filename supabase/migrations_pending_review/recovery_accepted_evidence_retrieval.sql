-- Pending review: bounded, read-only retrieval over the existing held evidence
-- and immutable review decisions. No new knowledge store, external embeddings,
-- public artifacts, or automated publication.
begin;
create function api.hv_search_accepted_snapshot_evidence(
  p_query text default '',p_after uuid default null,p_limit integer default 10
) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=auth.uid(); w constant uuid:='a85840b4-c522-4cb8-9097-2f6c30a78417';
  r record; items jsonb:='[]'::jsonb; cursor_id uuid; n integer:=0; has_more boolean:=false;
begin
  if actor is null or not exists(select 1 from public.user_roles where user_id=actor and role='admin')
     or not exists(select 1 from public.workspace_members where user_id=actor and workspace_id=w and role='admin' and status='active')
    then raise exception 'review_authority_required' using errcode='42501'; end if;
  if p_query is null or length(p_query)>200 or p_limit is null or p_limit not between 1 and 20
    then raise exception 'invalid_evidence_search' using errcode='22023'; end if;
  -- Literal substring matching is an explicit first baseline, not semantic
  -- ranking. Search only title and candidate summary, not arbitrary raw text.
  for r in
    select d.staging_id,d.snapshot_id,d.evidence_hash,d.decided_at,d.reviewer_id,
      st.proposed_title,st.source_url,st.content_hash,st.normalized_payload,st.normalized_hash,
      st.raw_payload,st.raw_payload_hash,st.status,st.importer_version,st.source_system,
      st.workspace_id,st.proposed_classification,st.promoted_artifact_id,st.source_record_id,
      s.source_id,s.captured_at,s.captured_title,s.captured_url,s.captured_text,s.raw_html_hash,
      s.fetch_status,s.processing_status,t.id as task_id,t.payload,t.metadata
    from hv_review_internal.snapshot_decisions d
    join public.hv_import_staging st on st.id=d.staging_id
    join public.source_snapshots s on s.id=d.snapshot_id
    left join public.pipeline_tasks t on t.id=st.import_batch_id
      and t.queue_name='snapshot_extraction_v1' and t.task_type='extract_snapshot'
      and t.status='done' and t.idempotency_key=d.snapshot_id::text
    where d.workspace_id=w and d.decision='accept_internal'
      and (p_after is null or d.staging_id>p_after)
      and (btrim(p_query)='' or strpos(lower(coalesce(st.proposed_title,'')||' '||
        coalesce(st.normalized_payload->'candidate'->>'summary','')),lower(btrim(p_query)))>0)
    order by d.staging_id limit p_limit+1
  loop
    if n=p_limit then has_more:=true; exit; end if;
    -- Revalidate against current source and extraction receipt in the same
    -- statement snapshot. Any selected stale/tampered row fails the page.
    if r.workspace_id is distinct from w or r.status is distinct from 'needs_review'
      or r.importer_version is distinct from 'hv-extract-review-v1'
      or r.source_system is distinct from 'source_engine'
      or r.proposed_classification::text is distinct from 'internal'
      or r.promoted_artifact_id is not null or r.source_record_id is distinct from r.snapshot_id::text
      or r.source_id is null or r.source_url is distinct from r.captured_url
      or r.fetch_status is distinct from 'extracted' or r.processing_status is distinct from 'skipped'
      or nullif(btrim(r.captured_text),'') is null or octet_length(r.captured_text)>2097152
      or r.task_id is null or r.metadata->>'staging_id' is distinct from r.staging_id::text
      or r.normalized_payload->>'needs_review' is distinct from 'true'
      or r.normalized_payload->>'snapshot_id' is distinct from r.snapshot_id::text
      or r.normalized_hash is distinct from r.evidence_hash
      or r.normalized_hash is distinct from encode(sha256(convert_to(r.normalized_payload::text,'UTF8')),'hex')
      or r.raw_payload_hash is distinct from encode(sha256(convert_to(r.raw_payload::text,'UTF8')),'hex')
      or r.metadata->>'candidate_sha256' is distinct from encode(sha256(convert_to((r.normalized_payload->'candidate')::text,'UTF8')),'hex')
      or r.payload is distinct from jsonb_build_object('snapshot_id',r.snapshot_id,'source_id',r.source_id,
        'source_url',r.captured_url,'raw_html_hash',r.raw_html_hash,
        'text_sha256',encode(sha256(convert_to(r.captured_text,'UTF8')),'hex'))
      or r.raw_payload is distinct from (r.payload||jsonb_build_object('captured_at',r.captured_at,'captured_title',r.captured_title))
      or r.content_hash is distinct from r.payload->>'text_sha256'
      then raise exception 'accepted_evidence_integrity_conflict' using errcode='55000'; end if;
    items:=items||jsonb_build_array(jsonb_build_object(
      'staging_id',r.staging_id,'snapshot_id',r.snapshot_id,'source_id',r.source_id,
      'title',r.proposed_title,'source_url',r.captured_url,'captured_at',r.captured_at,
      'summary',left(coalesce(r.normalized_payload->'candidate'->>'summary',''),1000),
      'content_sha256',r.content_hash,'evidence_hash',r.evidence_hash,
      'reviewed_at',r.decided_at,'reviewer_id',r.reviewer_id,
      'review_status','accepted_internal','publication_status','held',
      'factual_verification','not_independently_certified'));
    cursor_id:=r.staging_id; n:=n+1;
  end loop;
  return jsonb_build_object('items',items,'next_cursor',case when has_more then cursor_id else null end,
    'matching','literal_title_or_summary','scope','internal_review_only');
end $$;
revoke all on function api.hv_search_accepted_snapshot_evidence(text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function api.hv_search_accepted_snapshot_evidence(text,uuid,integer) to authenticated;
commit;
