-- Live 2026-12-14 inspection confirmed authenticated INSERT/UPDATE of tier.
-- Keep profile reads and safe display edits; billing and role fields are service-only.
begin;
revoke insert, update, delete on public.user_profiles from public, anon, authenticated;
-- Remove column grants too: table revocation does not revoke independent column grants.
do $$ declare c record; begin
  for c in select column_name from information_schema.columns where table_schema='public' and table_name='user_profiles' loop
    execute format('revoke insert (%I), update (%I) on public.user_profiles from public, anon, authenticated', c.column_name,c.column_name);
    if c.column_name in ('full_name','company') then
      execute format('grant update (%I) on public.user_profiles to authenticated',c.column_name);
    end if;
  end loop;
end $$;
-- Auth signup trigger and server service role remain responsible for profile creation.
drop policy if exists "user_profiles_service_insert" on public.user_profiles;
create policy "user_profiles_service_insert" on public.user_profiles for insert to service_role with check (true);
alter policy "Users can update own profile" on public.user_profiles to authenticated
using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
commit;
