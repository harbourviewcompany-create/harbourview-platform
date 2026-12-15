-- Actual historical source is installed only in a disposable fixture.
-- Check role membership, effective privileges, actual operations, and RLS.
do $catalog$
declare t text; f text; p oid; role_name text; privilege_name text;
begin
 foreach t in array array['jurisdiction_data_depth_adjudication_runs','jurisdiction_data_depth_gate_results','jurisdiction_data_depth_extraction_candidates','jurisdiction_data_depth_adjudications'] loop
  if not (select relrowsecurity from pg_class where oid=format('public.%I',t)::regclass) then
   raise exception 'historical table RLS missing';
  end if;
  foreach role_name in array array['anon','authenticated','hv002_unprivileged_child'] loop
   foreach privilege_name in array array['SELECT','INSERT','UPDATE','DELETE'] loop
    if has_table_privilege(role_name,format('public.%I',t),privilege_name) then
     raise exception 'historical table grants unexpectedly permit client access';
    end if;
   end loop;
  end loop;
 end loop;
 foreach f in array array['public.get_full_depth_provider_secret(text)','public.get_full_depth_google_provider_keys()'] loop
  p:=f::regprocedure;
  if not exists(select 1 from pg_proc where oid=p and prosecdef)
   or not has_function_privilege('service_role',p,'EXECUTE') then
   raise exception 'historical accessor definition or service ACL missing';
  end if;
  foreach role_name in array array['anon','authenticated','hv002_unprivileged_child'] loop
   if has_function_privilege(role_name,p,'EXECUTE') then raise exception 'historical accessor client ACL exposed'; end if;
  end loop;
  if exists(select 1 from pg_proc q cross join lateral aclexplode(coalesce(q.proacl,acldefault('f',q.proowner))) a where q.oid=p and a.grantee=0 and a.privilege_type='EXECUTE') then
   raise exception 'historical accessor PUBLIC execution exposed';
  end if;
 end loop;
end
$catalog$;
-- Each client is tested under its actual restricted database role, not postgres.
do $roles$
declare role_name text; t text;
begin
 foreach role_name in array array['anon','authenticated','hv002_unprivileged_child'] loop
  execute format('set local role %I',role_name);
  if current_user<>role_name then raise exception 'test role not active'; end if;
  begin
   perform public.get_full_depth_provider_secret('google');
   raise exception 'client unexpectedly invoked provider accessor';
  exception when insufficient_privilege then null;
  end;
  begin
   perform public.get_full_depth_google_provider_keys();
   raise exception 'client unexpectedly invoked key-pool accessor';
  exception when insufficient_privilege then null;
  end;
  begin
   perform count(*) from vault.decrypted_secrets;
   raise exception 'client unexpectedly accessed fixture vault';
  exception when insufficient_privilege then null;
  end;
  foreach t in array array['jurisdiction_data_depth_adjudication_runs','jurisdiction_data_depth_gate_results','jurisdiction_data_depth_extraction_candidates','jurisdiction_data_depth_adjudications'] loop
   begin
    execute format('select count(*) from public.%I',t);
    raise exception 'client unexpectedly read internal table';
   exception when insufficient_privilege then null;
   end;
   begin
    execute format('insert into public.%I values (2)',t);
    raise exception 'client unexpectedly wrote internal table';
   exception when insufficient_privilege then null;
   end;
  end loop;
  reset role;
 end loop;
end
$roles$;
-- Demonstrate RLS still denies client rows when table privileges are mistakenly
-- granted, without persisting the deliberately weakened fixture ACL.
begin;
grant select,insert,update,delete on public.jurisdiction_data_depth_adjudication_runs,public.jurisdiction_data_depth_gate_results,public.jurisdiction_data_depth_extraction_candidates,public.jurisdiction_data_depth_adjudications to anon,authenticated;
do $rls$
declare role_name text; t text; n bigint;
begin
 foreach role_name in array array['anon','authenticated','hv002_unprivileged_child'] loop
  execute format('set local role %I',role_name);
  foreach t in array array['jurisdiction_data_depth_adjudication_runs','jurisdiction_data_depth_gate_results','jurisdiction_data_depth_extraction_candidates','jurisdiction_data_depth_adjudications'] loop
   execute format('select count(*) from public.%I',t) into n;
   if n<>0 then raise exception 'RLS leaked fixture rows'; end if;
   execute format('update public.%I set id=3 where id=1',t);
   get diagnostics n=row_count;
   if n<>0 then raise exception 'RLS allowed client update'; end if;
   execute format('delete from public.%I where id=1',t);
   get diagnostics n=row_count;
   if n<>0 then raise exception 'RLS allowed client deletion'; end if;
   begin
    execute format('insert into public.%I values (2)',t);
    raise exception 'RLS allowed client insert';
   exception when insufficient_privilege then null;
   end;
  end loop;
  reset role;
 end loop;
end
$rls$;
rollback;
-- Positive service role behavior is verified with artificial values only.
begin;
set local role service_role;
do $service$
declare t text; n bigint; pool jsonb;
begin
 if public.get_full_depth_provider_secret('google') is distinct from 'fixture-google-a'
 or public.get_full_depth_provider_secret('ANTHROPIC') is distinct from 'fixture-anthropic'
 or public.get_full_depth_provider_secret('openai') is distinct from 'fixture-openai'
 or public.get_full_depth_provider_secret('unknown-provider') is not null then
  raise exception 'fixture provider mapping changed';
 end if;
 pool:=public.get_full_depth_google_provider_keys();
 if jsonb_array_length(pool)<>3 or not (pool @> '["fixture-google-a","fixture-google-b","fixture-google-c"]'::jsonb) then
  raise exception 'fixture key pool selection changed';
 end if;
 begin
  perform count(*) from vault.decrypted_secrets;
  raise exception 'service unexpectedly has direct fixture vault access';
 exception when insufficient_privilege then null;
 end;
 foreach t in array array['jurisdiction_data_depth_adjudication_runs','jurisdiction_data_depth_gate_results','jurisdiction_data_depth_extraction_candidates','jurisdiction_data_depth_adjudications'] loop
  execute format('select count(*) from public.%I',t) into n;
  if n<>1 then raise exception 'service fixture read denied'; end if;
  execute format('insert into public.%I values (2)',t);
  execute format('update public.%I set id=3 where id=2',t);
  execute format('delete from public.%I where id=3',t);
  get diagnostics n=row_count;
  if n<>1 then raise exception 'service fixture write denied'; end if;
 end loop;
end
$service$;
rollback;
\echo HV002_HISTORICAL_AUTHORIZATION_FIXTURE=PASS
