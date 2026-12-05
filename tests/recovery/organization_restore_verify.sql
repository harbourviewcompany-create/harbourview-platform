-- Execute after restoring the synthetic onboarding database into a new DB.
do $$
declare alpha uuid; beta uuid;
begin
  select id into alpha from public.workspaces where legal_name='Fixture Alpha';
  select id into beta from public.workspaces where legal_name='Fixture Beta';
  if alpha is null or beta is null or (select count(*) from public.workspaces)<>2 then raise exception 'workspace restore mismatch'; end if;
  if (select count(*) from public.workspace_members)<>3 or (select count(*) from public.hv_passports)<>2
     or (select count(*) from public.workspace_invitations where status='accepted')<>2
     or (select count(*) from public.workspace_invitations where status='expired')<>1
     or (select active_workspace_id from public.user_dashboard_preferences where user_id='00000000-0000-4000-8000-000000000001') is distinct from beta
     or not exists(select 1 from public.user_dashboard_preferences where user_id='00000000-0000-4000-8000-000000000002' and active_workspace_id is null)
     then raise exception 'restored membership, passport, invitation or preference mismatch'; end if;
  if not (select relrowsecurity from pg_class where oid='public.workspace_invitations'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.user_dashboard_preferences'::regclass)
     or has_function_privilege('authenticated','api.create_workspace_for_user(uuid,text,text,text,text,text)','EXECUTE')
     or has_function_privilege('anon','api.accept_workspace_invitation(text,uuid,text)','EXECUTE')
     or has_table_privilege('authenticated','api.workspace_invitations','SELECT')
     or not has_function_privilege('service_role','api.create_workspace_for_user(uuid,text,text,text,text,text)','EXECUTE')
     then raise exception 'restored ACL/RLS mismatch'; end if;
end $$;
\echo ORGANIZATION_FIXTURE_RESTORE=PASS
