-- Pending review only. A review decision is an immutable internal record,
-- never an automatic publication or a generic update of the held candidate.
begin;
create schema hv_review_internal;
revoke all on schema hv_review_internal from public,anon,authenticated,service_role;
create table hv_review_internal.snapshot_decisions (
  staging_id uuid primary key references public.hv_import_staging(id),
  snapshot_id uuid not null references public.source_snapshots(id),
  workspace_id uuid not null references public.workspaces(id),
  reviewer_id uuid not null references auth.users(id),
  decision text not null check(decision in ('accept_internal','reject')),
  reason text not null check(length(btrim(reason)) between 20 and 2000),
  evidence_hash text not null,
  decided_at timestamptz not null default clock_timestamp()
);
alter table hv_review_internal.snapshot_decisions enable row level security;
revoke all on table hv_review_internal.snapshot_decisions from public,anon,authenticated,service_role;
-- No supplied actor ID, no caller-supplied workspace. JWT identity and current
-- membership are independently checked; no dynamic SQL or ambient search path.
create function api.hv_decide_snapshot_review(p_staging_id uuid,p_expected_hash text,p_decision text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=auth.uid(); w constant uuid:='a85840b4-c522-4cb8-9097-2f6c30a78417';
  st public.hv_import_staging; s public.source_snapshots; t public.pipeline_tasks;
  existing hv_review_internal.snapshot_decisions; recorded hv_review_internal.snapshot_decisions;
  normalized_reason text:=btrim(p_reason);
begin
  if actor is null or not exists(select 1 from public.user_roles where user_id=actor and role='admin')
     or not exists(select 1 from public.workspace_members where user_id=actor and workspace_id=w and role='admin' and status='active')
    then raise exception 'review_authority_required' using errcode='42501'; end if;
  if p_decision is null or p_decision not in ('accept_internal','reject')
    or normalized_reason is null or length(normalized_reason) not between 20 and 2000
    or p_expected_hash is null or p_expected_hash !~ '^[0-9a-f]{64}$'
    then raise exception 'invalid_review_decision' using errcode='22023'; end if;
  select * into st from public.hv_import_staging
    where id=p_staging_id and workspace_id=w and importer_version='hv-extract-review-v1'
      and source_system='source_engine' and status='needs_review' for update;
  if not found then raise exception 'review_candidate_not_found' using errcode='22023'; end if;
  if st.normalized_hash is distinct from p_expected_hash
    or st.normalized_hash is distinct from encode(sha256(convert_to(st.normalized_payload::text,'UTF8')),'hex')
    or st.raw_payload_hash is distinct from encode(sha256(convert_to(st.raw_payload::text,'UTF8')),'hex')
    or st.normalized_payload->>'needs_review' is distinct from 'true'
    or st.proposed_classification::text is distinct from 'internal'
    or st.promoted_artifact_id is not null
    then raise exception 'review_evidence_changed' using errcode='55000'; end if;
  select * into t from public.pipeline_tasks where id=st.import_batch_id
    and queue_name='snapshot_extraction_v1' and task_type='extract_snapshot' and status='done'
    and metadata->>'staging_id'=st.id::text and idempotency_key=st.source_record_id;
  if not found or t.metadata->>'candidate_sha256' is distinct from
      encode(sha256(convert_to((st.normalized_payload->'candidate')::text,'UTF8')),'hex')
    then raise exception 'review_receipt_missing' using errcode='55000'; end if;
  select * into s from public.source_snapshots where id::text=st.source_record_id for share;
  if not found or s.fetch_status is distinct from 'extracted' or s.processing_status is distinct from 'skipped'
    or t.payload is distinct from jsonb_build_object('snapshot_id',s.id,'source_id',s.source_id,
      'source_url',s.captured_url,'raw_html_hash',s.raw_html_hash,
      'text_sha256',encode(sha256(convert_to(s.captured_text,'UTF8')),'hex'))
    or st.raw_payload is distinct from (t.payload||jsonb_build_object('captured_at',s.captured_at,'captured_title',s.captured_title))
    or st.content_hash is distinct from t.payload->>'text_sha256'
    or st.normalized_payload->>'snapshot_id' is distinct from s.id::text
    then raise exception 'review_evidence_changed' using errcode='55000'; end if;
  select * into existing from hv_review_internal.snapshot_decisions where staging_id=st.id;
  if found then
    if existing.reviewer_id=actor and existing.decision=p_decision
      and existing.reason=normalized_reason and existing.evidence_hash=p_expected_hash
      then return jsonb_build_object('status','already_recorded','decision',existing.decision,'decided_at',existing.decided_at); end if;
    raise exception 'review_decision_already_recorded' using errcode='55000';
  end if;
  insert into hv_review_internal.snapshot_decisions(staging_id,snapshot_id,workspace_id,reviewer_id,decision,reason,evidence_hash)
    values(st.id,s.id,w,actor,p_decision,normalized_reason,p_expected_hash) returning * into recorded;
  return jsonb_build_object('status','recorded','decision',recorded.decision,'decided_at',recorded.decided_at);
end $$;
revoke all on function api.hv_decide_snapshot_review(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function api.hv_decide_snapshot_review(uuid,text,text,text) to authenticated;
-- A read-only receipt for the authorized reviewer UI. Never expose source text
-- or a private decision to arbitrary authenticated users or the generic proxy.
create function api.hv_get_snapshot_review_decision(p_staging_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=auth.uid(); w constant uuid:='a85840b4-c522-4cb8-9097-2f6c30a78417'; d hv_review_internal.snapshot_decisions;
begin
  if actor is null or not exists(select 1 from public.user_roles where user_id=actor and role='admin')
     or not exists(select 1 from public.workspace_members where user_id=actor and workspace_id=w and role='admin' and status='active')
    then raise exception 'review_authority_required' using errcode='42501'; end if;
  select * into d from hv_review_internal.snapshot_decisions where staging_id=p_staging_id and workspace_id=w;
  if not found then return null; end if;
  return jsonb_build_object('decision',d.decision,'reason',d.reason,'reviewer_id',d.reviewer_id,'evidence_hash',d.evidence_hash,'decided_at',d.decided_at);
end $$;
revoke all on function api.hv_get_snapshot_review_decision(uuid) from public,anon,authenticated,service_role;
grant execute on function api.hv_get_snapshot_review_decision(uuid) to authenticated;

-- Inspect the actual stored source text, not a model summary or a mutable
-- live URL. The decision transaction independently rechecks these fingerprints.
create function api.hv_get_snapshot_review_evidence(p_staging_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=auth.uid(); w constant uuid:='a85840b4-c522-4cb8-9097-2f6c30a78417';
  st public.hv_import_staging; s public.source_snapshots;
begin
  if actor is null or not exists(select 1 from public.user_roles where user_id=actor and role='admin')
     or not exists(select 1 from public.workspace_members where user_id=actor and workspace_id=w and role='admin' and status='active')
    then raise exception 'review_authority_required' using errcode='42501'; end if;
  select * into st from public.hv_import_staging where id=p_staging_id and workspace_id=w
    and source_system='source_engine' and importer_version='hv-extract-review-v1' and status='needs_review';
  if not found then raise exception 'review_candidate_not_found' using errcode='22023'; end if;
  select * into s from public.source_snapshots where id::text=st.source_record_id;
  if not found or s.captured_text is null or octet_length(s.captured_text)>2097152
    or st.raw_payload->>'text_sha256' is distinct from encode(sha256(convert_to(s.captured_text,'UTF8')),'hex')
    or st.raw_payload->>'source_id' is distinct from s.source_id::text
    or st.raw_payload->>'source_url' is distinct from s.captured_url
    or st.raw_payload->>'raw_html_hash' is distinct from s.raw_html_hash
    or st.normalized_hash is distinct from encode(sha256(convert_to(st.normalized_payload::text,'UTF8')),'hex')
    then raise exception 'review_evidence_changed' using errcode='55000'; end if;
  return jsonb_build_object('id',st.id,'source_record_id',st.source_record_id,'source_url',st.source_url,
    'captured_at',s.captured_at,'captured_title',s.captured_title,'captured_text',s.captured_text,
    'raw_payload',st.raw_payload,'normalized_payload',st.normalized_payload,'normalized_hash',st.normalized_hash,
    'review_note',st.review_note,'receipt',api.hv_get_snapshot_review_decision(st.id));
end $$;
revoke all on function api.hv_get_snapshot_review_evidence(uuid) from public,anon,authenticated,service_role;
grant execute on function api.hv_get_snapshot_review_evidence(uuid) to authenticated;
commit;
