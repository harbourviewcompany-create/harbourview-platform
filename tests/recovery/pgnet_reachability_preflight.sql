-- Read-only release preflight for managed Supabase pg_net.
-- Platform ACLs are intentionally not modified. Run in addition to, not instead of,
-- manual verification of Management API db_schema, direct-credential custody,
-- indirect RPC/view dependencies, and externally reachable API boundaries.
do $$
declare
  r record;
  found_config boolean := false;
  exposed text[] := array[]::text[];
  role_name text;
begin
  foreach role_name in array array['anon','authenticated','service_role'] loop
    if not exists(select 1 from pg_roles where rolname=role_name and not rolcanlogin) then
      raise exception 'Release blocked: % may log in directly or is absent',role_name;
    end if;
  end loop;
  for r in
    select substring(cfg from length('pgrst.db_schemas=')+1) as value
    from pg_db_role_setting s
    join pg_roles p on p.oid=s.setrole and p.rolname='authenticator'
    cross join lateral unnest(s.setconfig) cfg
    where cfg like 'pgrst.db_schemas=%'
  loop
    found_config:=true;
    exposed:=exposed || regexp_split_to_array(trim(r.value),'[[:space:]]*,[[:space:]]*');
  end loop;
  if not found_config or cardinality(exposed)=0 then
    raise exception 'Release blocked: authenticator Data API schema configuration unavailable';
  end if;
  if exposed && array['net','vault','hv_worker_internal','hv_capture_internal'] then
    raise exception 'Release blocked: private network or credential schema exposed';
  end if;
  for r in select rolname from pg_roles where rolcanlogin
    and has_schema_privilege(oid,'net','USAGE')
    and rolname not in ('authenticator','cli_login_postgres','pgbouncer','postgres',
      'supabase_admin','supabase_auth_admin','supabase_etl_admin','supabase_functions_admin',
      'supabase_read_only_user','supabase_replication_admin','supabase_storage_admin')
  loop
    raise exception 'Release blocked: unreviewed direct login role: %',r.rolname;
  end loop;
  for r in
    select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname=any(exposed) and p.prokind='f'
      and p.prorettype<>'trigger'::regtype
      and p.prosrc ~* '(net[.]|vault[.]|hv_worker_internal[.]|hv_capture_internal[.])'
      and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE'))
  loop
    raise exception 'Release blocked: network/credential RPC requires review: %.%',r.nspname,r.proname;
  end loop;
  for r in select schemaname,viewname from pg_views
    where schemaname=any(exposed) and definition ~* '(net[.]|vault[.]|hv_worker_internal[.]|hv_capture_internal[.])'
  loop
    raise exception 'Release blocked: network/credential view requires review: %.%',r.schemaname,r.viewname;
  end loop;
  raise notice 'Catalog reachability checks passed. External exposure and credential custody remain separate release gates.';
end $$;
