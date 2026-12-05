begin;
do $$ begin
  if current_setting('hv.recovery_test_isolated',true) is distinct from 'yes'
    or exists(select 1 from cron.job where active) then raise exception 'isolated database required'; end if;
  if has_function_privilege('anon','api.hv_search_accepted_snapshot_evidence(text,uuid,integer)','execute')
    or has_function_privilege('service_role','api.hv_search_accepted_snapshot_evidence(text,uuid,integer)','execute')
    then raise exception 'unexpected retrieval grant'; end if;
end $$;
insert into auth.users(id) values ('30000000-0000-4000-8000-000000000010'),('30000000-0000-4000-8000-000000000011');
insert into public.user_roles values ('30000000-0000-4000-8000-000000000010','admin'),('30000000-0000-4000-8000-000000000011','operator');
insert into public.workspace_members values
 ('a85840b4-c522-4cb8-9097-2f6c30a78417','30000000-0000-4000-8000-000000000010','admin','active'),
 ('a85840b4-c522-4cb8-9097-2f6c30a78417','30000000-0000-4000-8000-000000000011','operator','active');
insert into public.source_registry(id,source_url) values
 ('10000000-0000-4000-8000-000000000030','https://fixture.invalid/retrieval');
insert into public.source_snapshots(id,source_id,captured_url,captured_title,captured_text,raw_html_hash,fetch_status,processing_status)
select ('20000000-0000-4000-8000-0000000000'||n)::uuid,
 '10000000-0000-4000-8000-000000000030','https://fixture.invalid/retrieval','Knowledge fixture '||n,
 'stored source evidence '||n,'fixture-hash','success','pending' from generate_series(30,33) n;
set local role service_role;
do $$
declare n int; c jsonb; r jsonb; snap uuid;
begin
  for n in 30..33 loop
    snap:=('20000000-0000-4000-8000-0000000000'||n)::uuid;
    if not api.hv_enqueue_snapshot_extraction(snap) then raise exception 'enqueue failed'; end if;
    c:=api.hv_claim_snapshot_extraction();
    if c->>'snapshot_id' is distinct from snap::text then raise exception 'wrong claim'; end if;
    r:=api.hv_finalize_snapshot_review((c->>'task_id')::uuid,c->>'claim_token',jsonb_build_object('summary','Common term fixture '||n));
    perform set_config('hv.fixture_stage_'||n,r->>'staging_id',true);
    perform set_config('hv.fixture_hash_'||n,(select normalized_hash from public.hv_import_staging where id=(r->>'staging_id')::uuid),true);
  end loop;
end $$;
reset role;
set local role authenticated;
do $$
declare r jsonb; a jsonb; b jsonb; n int; st uuid; h text; reason text:='Reviewed original source and candidate.';
begin
  perform set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000011',true);
  begin
    perform api.hv_search_accepted_snapshot_evidence('',null,10);
    raise exception 'unauthorized retrieval';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000010',true);
  r:=api.hv_search_accepted_snapshot_evidence('',null,10);
  if jsonb_array_length(r->'items')<>0 then raise exception 'unreviewed evidence exposed'; end if;
  for n in 30..32 loop
    st:=current_setting('hv.fixture_stage_'||n)::uuid; h:=current_setting('hv.fixture_hash_'||n);
    r:=api.hv_decide_snapshot_review(st,h,case when n=32 then 'reject' else 'accept_internal' end,reason);
    if r->>'status' is distinct from 'recorded' then raise exception 'decision missing'; end if;
  end loop;
  r:=api.hv_search_accepted_snapshot_evidence('COMMON TERM',null,10);
  if jsonb_array_length(r->'items')<>2 or r->>'next_cursor' is not null
    or exists(select 1 from jsonb_array_elements(r->'items') x where
      x->>'review_status' is distinct from 'accepted_internal' or x->>'publication_status' is distinct from 'held'
      or x ? 'captured_text' or x->>'evidence_hash' is null)
    then raise exception 'accepted-only scope or projection failed'; end if;
  r:=api.hv_search_accepted_snapshot_evidence('fixture 32',null,10);
  if jsonb_array_length(r->'items')<>0 then raise exception 'rejected evidence exposed'; end if;
  r:=api.hv_search_accepted_snapshot_evidence('fixture 33',null,10);
  if jsonb_array_length(r->'items')<>0 then raise exception 'unreviewed evidence exposed'; end if;
  a:=api.hv_search_accepted_snapshot_evidence('common term',null,1);
  b:=api.hv_search_accepted_snapshot_evidence('common term',(a->>'next_cursor')::uuid,1);
  if jsonb_array_length(a->'items')<>1 or jsonb_array_length(b->'items')<>1
    or a->'items'->0->>'staging_id'=b->'items'->0->>'staging_id'
    or a->>'next_cursor' is null or b->>'next_cursor' is not null then raise exception 'keyset pagination failed'; end if;
  begin
    perform api.hv_search_accepted_snapshot_evidence('',null,21);
    raise exception 'invalid limit accepted';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
update public.source_snapshots set captured_text='changed after review' where id='20000000-0000-4000-8000-000000000030';
set local role authenticated;
do $$ begin
  begin
    perform api.hv_search_accepted_snapshot_evidence('fixture 30',null,10);
    raise exception 'changed evidence exposed';
  exception when object_not_in_prerequisite_state then
    if SQLERRM<>'accepted_evidence_integrity_conflict' then raise; end if;
  end;
end $$;
reset role;
rollback;
