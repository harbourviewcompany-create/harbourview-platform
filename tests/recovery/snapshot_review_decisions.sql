-- Run after the committed synthetic concurrency fixture, never hosted.
begin;
do $$ begin
  if current_setting('hv.recovery_test_isolated',true) is distinct from 'yes'
    or exists(select 1 from cron.job where active) then raise exception 'isolated database required'; end if;
  if has_function_privilege('anon','api.hv_decide_snapshot_review(uuid,text,text,text)','execute')
    or has_function_privilege('service_role','api.hv_decide_snapshot_review(uuid,text,text,text)','execute')
    or has_function_privilege('anon','api.hv_get_snapshot_review_evidence(uuid)','execute')
    or has_function_privilege('service_role','api.hv_get_snapshot_review_evidence(uuid)','execute')
    or has_table_privilege('authenticated','hv_review_internal.snapshot_decisions','insert')
    or has_table_privilege('service_role','hv_review_internal.snapshot_decisions','update')
    then raise exception 'unexpected review privilege'; end if;
end $$;
insert into auth.users(id) values
 ('30000000-0000-4000-8000-000000000001'),('30000000-0000-4000-8000-000000000002'),('30000000-0000-4000-8000-000000000003');
insert into public.user_roles values
 ('30000000-0000-4000-8000-000000000001','admin'),
 ('30000000-0000-4000-8000-000000000002','operator'),
 ('30000000-0000-4000-8000-000000000003','admin');
insert into public.workspace_members values
 ('a85840b4-c522-4cb8-9097-2f6c30a78417','30000000-0000-4000-8000-000000000001','admin','active'),
 ('a85840b4-c522-4cb8-9097-2f6c30a78417','30000000-0000-4000-8000-000000000002','operator','active'),
 ('a85840b4-c522-4cb8-9097-2f6c30a78417','30000000-0000-4000-8000-000000000003','admin','suspended');
select set_config('hv.fixture_stage_id',id::text,true),set_config('hv.fixture_stage_hash',normalized_hash,true)
from public.hv_import_staging where source_record_id='20000000-0000-4000-8000-000000000020';
set local role authenticated;
do $$
declare st uuid:=current_setting('hv.fixture_stage_id')::uuid;
  hash text:=current_setting('hv.fixture_stage_hash'); receipt jsonb; r text:='Reviewed original evidence and candidate.';
  actor text;
begin
  foreach actor in array array['','30000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003'] loop
    perform set_config('request.jwt.claim.sub',actor,true);
    begin
      perform api.hv_decide_snapshot_review(st,hash,'accept_internal',r);
      raise exception 'unauthorized reviewer accepted';
    exception when insufficient_privilege then
      if SQLERRM<>'review_authority_required' then raise; end if;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',true);
  receipt:=api.hv_get_snapshot_review_evidence(st);
  if receipt->>'captured_text' is distinct from 'fixture text'
    or receipt->>'normalized_hash' is distinct from hash
    or receipt->>'id' is distinct from st::text then raise exception 'original evidence unavailable'; end if;
  begin
    perform api.hv_decide_snapshot_review(st,repeat('0',64),'accept_internal',r);
    raise exception 'stale evidence accepted';
  exception when object_not_in_prerequisite_state then
    if SQLERRM<>'review_evidence_changed' then raise; end if;
  end;
  begin
    perform api.hv_decide_snapshot_review(st,hash,'publish',r);
    raise exception 'publication accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform api.hv_decide_snapshot_review(st,hash,'accept_internal','short');
    raise exception 'missing rationale accepted';
  exception when invalid_parameter_value then null;
  end;
  if api.hv_get_snapshot_review_decision(st) is not null then raise exception 'unexpected initial receipt'; end if;
  receipt:=api.hv_decide_snapshot_review(st,hash,'accept_internal',r);
  if receipt->>'status' is distinct from 'recorded' then raise exception 'review not recorded'; end if;
  receipt:=api.hv_get_snapshot_review_decision(st);
  if receipt->>'reviewer_id' is distinct from '30000000-0000-4000-8000-000000000001'
     or receipt->>'decision' is distinct from 'accept_internal' or receipt->>'reason' is distinct from r
     or receipt->>'evidence_hash' is distinct from hash then raise exception 'incorrect audit receipt'; end if;
  receipt:=api.hv_decide_snapshot_review(st,hash,'accept_internal',r);
  if receipt->>'status' is distinct from 'already_recorded' then raise exception 'replay not idempotent'; end if;
  begin
    perform api.hv_decide_snapshot_review(st,hash,'reject',r);
    raise exception 'decision overwrite accepted';
  exception when object_not_in_prerequisite_state then
    if SQLERRM<>'review_decision_already_recorded' then raise; end if;
  end;
end $$;
reset role;
do $$ begin
  if (select count(*) from hv_review_internal.snapshot_decisions)<>1
    or not exists(select 1 from public.hv_import_staging where id=current_setting('hv.fixture_stage_id')::uuid
      and status='needs_review' and promoted_artifact_id is null)
    then raise exception 'review mutated publication state or duplicate receipt'; end if;
end $$;
rollback;
