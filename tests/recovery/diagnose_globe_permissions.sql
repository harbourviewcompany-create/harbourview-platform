-- Disposable diagnostic clone only. Never run on a hosted project.
begin;
set local search_path=pg_catalog;
set local lock_timeout='5s';
do $probe$
declare
  client text;
  relation text;
begin
  if current_setting('cron.launch_active_jobs') <> 'off'
    or exists(select from supabase_migrations.schema_migrations where version='20260924162000')
    or not exists(select from pg_class where oid='api.signals'::regclass and relkind='v'
      and exists(select from pg_options_to_table(reloptions) where option_name='security_invoker' and option_value in ('true','on')))
    or not exists(select from pg_class where oid='public.signals'::regclass and relrowsecurity)
    or not exists(select from pg_policy where polrelid='public.signals'::regclass and polname='signals_select')
  then raise exception 'unexpected diagnostic state'; end if;
  foreach client in array array['anon','authenticated'] loop
    foreach relation in array array['api.countries','api.signals','public.countries','public.signals','public.user_roles'] loop
      if not has_table_privilege(client,relation,'select') then
        raise notice 'HV002_MISSING_TABLE_SELECT=%/%',client,relation;
      end if;
    end loop;
    if exists(select from unnest(array['id','headline','score','cat','country','country_iso2','created_at']) col
              where not has_column_privilege(client,'api.signals',col,'select')) then
      execute format('grant select (id,headline,score,cat,country,country_iso2,created_at) on api.signals to %I',client);
      raise notice 'HV002_DIAGNOSTIC_SIGNAL_COLUMNS=%',client;
    end if;
  end loop;
end
$probe$;
commit;
