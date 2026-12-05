-- Actual production onboarding migrations run against disposable fixtures.
-- All identities and tokens below are synthetic. No production calls.
begin;
do $$
declare r text;
begin
  foreach r in array array['anon','authenticated'] loop
    if has_function_privilege(r,'api.create_workspace_for_user(uuid,text,text,text,text,text)','EXECUTE')
       or has_function_privilege(r,'api.accept_workspace_invitation(text,uuid,text)','EXECUTE')
       or has_table_privilege(r,'api.workspace_invitations','SELECT')
       or has_table_privilege(r,'public.workspace_invitations','SELECT') then
      raise exception 'client role % has privileged onboarding access',r;
    end if;
  end loop;
  if not has_function_privilege('service_role','api.create_workspace_for_user(uuid,text,text,text,text,text)','EXECUTE')
     or not has_function_privilege('service_role','api.accept_workspace_invitation(text,uuid,text)','EXECUTE') then
    raise exception 'service role cannot execute required onboarding operations';
  end if;
end $$;

set local role service_role;
do $$
declare
  owner_id uuid := '00000000-0000-4000-8000-000000000001';
  invitee_id uuid := '00000000-0000-4000-8000-000000000002';
  outsider_id uuid := '00000000-0000-4000-8000-000000000003';
  w1 uuid; w2 uuid; result jsonb; before_count bigint;
begin
  result := api.create_workspace_for_user(owner_id,'Fixture Alpha',null,'buyer','CA',null);
  w1 := (result->>'org_id')::uuid;
  if result->>'active_workspace_id' is distinct from w1::text or result->>'role' is distinct from 'admin' then
    raise exception 'atomic onboarding response missing active context';
  end if;
  result := api.create_workspace_for_user(owner_id,'Fixture Beta',null,'exporter','DE',null);
  w2 := (result->>'org_id')::uuid;
  if w1 is null or w2 is null or w1=w2 then raise exception 'multiple organizations not created'; end if;
  if (select count(*) from public.workspace_members where user_id=owner_id and role='admin' and status='active') <> 2
     or (select count(*) from public.hv_passports where org_id in(w1,w2) and public_snapshot->>'created_via'='org.create')<>2
     or (select active_workspace_id from public.user_dashboard_preferences where user_id=owner_id) is distinct from w2 then
    raise exception 'workspace, membership, passport and active context were not committed together';
  end if;
  select count(*) into before_count from public.workspaces;
  begin
    perform api.create_workspace_for_user('00000000-0000-4000-8000-000000000099','Fixture Orphan',null,'buyer','CA',null);
    raise exception 'nonexistent user unexpectedly accepted';
  exception when foreign_key_violation then null;
  end;
  if (select count(*) from public.workspaces) <> before_count then raise exception 'failed onboarding left orphan workspace'; end if;
  insert into public.workspace_invitations(workspace_id,email,role,token_hash,invited_by,expires_at)
  values(w1,'invitee@fixture.invalid','viewer',repeat('a',64),owner_id,now()+interval '1 hour'),
        (w2,'invitee@fixture.invalid','viewer',repeat('b',64),owner_id,now()-interval '1 hour');
  result := api.accept_workspace_invitation(repeat('a',64),outsider_id,'outsider@fixture.invalid');
  if result->>'outcome' is distinct from 'email_mismatch' then raise exception 'wrong invitation email accepted'; end if;
  result := api.accept_workspace_invitation(repeat('b',64),invitee_id,'invitee@fixture.invalid');
  if result->>'outcome' is distinct from 'expired' then raise exception 'expired invitation accepted'; end if;
  result := api.accept_workspace_invitation(repeat('a',64),invitee_id,'invitee@fixture.invalid');
  if result->>'outcome' is distinct from 'accepted' or result->>'role' is distinct from 'viewer' then raise exception 'valid invitation failed'; end if;
  result := api.accept_workspace_invitation(repeat('a',64),invitee_id,'invitee@fixture.invalid');
  if result->>'outcome' is distinct from 'already_accepted' then raise exception 'invitation replay not idempotent'; end if;
  insert into public.workspace_invitations(workspace_id,email,role,token_hash,invited_by,expires_at)
  values(w1,'owner@fixture.invalid','viewer',repeat('c',64),owner_id,now()+interval '1 hour');
  result := api.accept_workspace_invitation(repeat('c',64),owner_id,'owner@fixture.invalid');
  if result->>'outcome' is distinct from 'already_member' or result->>'role' is distinct from 'admin' then raise exception 'existing membership role altered'; end if;
  if exists(select 1 from public.workspace_members where user_id=outsider_id) then raise exception 'unauthorized membership created'; end if;
end $$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$
declare alpha uuid; beta uuid;
begin
  select id into alpha from public.workspaces where legal_name='Fixture Alpha';
  select id into beta from public.workspaces where legal_name='Fixture Beta';
  insert into api.user_dashboard_preferences(user_id,active_workspace_id)
    values('00000000-0000-4000-8000-000000000002',alpha);
  begin
    update api.user_dashboard_preferences set active_workspace_id=beta
      where user_id='00000000-0000-4000-8000-000000000002';
    raise exception 'nonmember workspace selection unexpectedly allowed';
  exception when insufficient_privilege then null;
  end;
  if (select active_workspace_id from api.user_dashboard_preferences where user_id='00000000-0000-4000-8000-000000000002') is distinct from alpha then
    raise exception 'valid workspace preference lost';
  end if;
  if exists(select 1 from api.user_dashboard_preferences where user_id='00000000-0000-4000-8000-000000000001') then
    raise exception 'another user preference leaked';
  end if;
  update api.user_dashboard_preferences set active_workspace_id=null
    where user_id='00000000-0000-4000-8000-000000000002';
end $$;
reset role;
commit;
\echo ORGANIZATION_ATOMIC_CONTRACT=PASS
