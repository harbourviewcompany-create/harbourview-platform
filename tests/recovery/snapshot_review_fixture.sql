-- Synthetic reference tables for the exact historical staging foundation DDL.
-- No production data or service connections.
create schema if not exists auth;
create table if not exists auth.users(id uuid primary key);
create table public.workspaces(id uuid primary key);
create table public.hv_artifacts(id uuid primary key);
create type public.hv_object_class as enum ('source_document');
create type public.hv_classification as enum ('internal');
create table public.editorial_items(id uuid primary key default gen_random_uuid(),snapshot_id uuid);
insert into public.workspaces(id) values ('a85840b4-c522-4cb8-9097-2f6c30a78417');
-- Live role metadata independently confirmed service_role BYPASSRLS=true,
-- anon/authenticated BYPASSRLS=false. Mirror only in this disposable fixture
-- after the earlier RLS tests, without weakening the historical staging DDL.
alter role service_role bypassrls;
grant select,update on public.source_snapshots to service_role;
grant select on public.editorial_items to service_role;
-- Sentinel models the observed legacy trigger boundary, not its full behavior.
create function public.fixture_no_auto_promotion() returns trigger language plpgsql as $$
begin
  if new.processing_status='extracted' then raise exception 'unexpected automatic promotion'; end if;
  return new;
end $$;
create trigger fixture_no_auto_promotion after update of processing_status on public.source_snapshots
for each row execute function public.fixture_no_auto_promotion();
-- Inject a late transaction failure after candidate insertion and snapshot update.
create function public.fixture_fail_task_finalization() returns trigger language plpgsql as $$
begin
  if new.status='done' and current_setting('hv.fixture_fail_finalize',true)='yes'
    then raise exception 'injected_finalization_failure'; end if;
  return new;
end $$;
create trigger fixture_fail_task_finalization before update on public.pipeline_tasks
for each row execute function public.fixture_fail_task_finalization();

-- Synthetic JWT-subject and authority fixture, not an Auth service emulator.
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table public.user_roles(user_id uuid references auth.users(id),role text not null);
create table public.workspace_members(workspace_id uuid references public.workspaces(id),
  user_id uuid references auth.users(id),role text not null,status text not null);
grant usage on schema api to authenticated,anon;
