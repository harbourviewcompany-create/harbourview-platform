-- Synthetic shape-matched fixture: real pgvector, existing managed roles,
-- no production rows or hosted endpoints. Not a substitute for full replay.
create schema if not exists extensions;
create schema if not exists api;
create extension if not exists vector with schema extensions;
do $$ begin
  if current_setting('cron.launch_active_jobs',true) is distinct from 'off'
    or not exists(select 1 from pg_extension e join pg_namespace n on n.oid=e.extnamespace
      where e.extname='vector' and n.nspname='extensions') then raise exception 'invalid isolated vector fixture'; end if;
end $$;
create type public.hv_job_type as enum ('embed','classify');
create type public.hv_job_status as enum ('pending','claimed','running','completed','failed','dead_letter');
create table public.workspaces(id uuid primary key);
create table public.hv_artifacts(id uuid primary key,workspace_id uuid not null references public.workspaces(id),
 title text,body text,lifecycle_stage text not null default 'normalized');
create table public.hv_processing_jobs(
 id uuid primary key,workspace_id uuid not null references public.workspaces(id),
 artifact_id uuid references public.hv_artifacts(id),job_type public.hv_job_type not null,job_key text unique not null,
 priority integer not null default 5,scheduled_at timestamptz not null default now(),
 status public.hv_job_status not null default 'pending',attempt_count integer not null default 0,max_attempts integer not null default 3,
 claimed_at timestamptz,claimed_by text,worker_version text,started_at timestamptz,completed_at timestamptz,
 failed_at timestamptz,dead_lettered_at timestamptz,last_error text,dead_letter_reason text,output_payload jsonb);
create table public.hv_job_attempts(id uuid primary key default gen_random_uuid(),job_id uuid not null references public.hv_processing_jobs(id),
 attempt_num integer not null,status text not null,worker_id text,worker_version text,started_at timestamptz not null default now(),
 ended_at timestamptz,duration_ms integer,error text,output_hash text);
create table public.hv_embeddings(id uuid primary key default gen_random_uuid(),artifact_id uuid not null references public.hv_artifacts(id),
 workspace_id uuid not null references public.workspaces(id),model_id text not null,model_provider text not null,
 model_version text,dimensions integer not null,chunk_index integer not null,chunk_text text not null,chunk_tokens integer,
 source_field text,content_hash text not null,is_current boolean not null default true,embedding_384 extensions.vector(384));
alter table public.hv_artifacts enable row level security;
alter table public.hv_processing_jobs enable row level security;
alter table public.hv_job_attempts enable row level security;
alter table public.hv_embeddings enable row level security;
grant usage on schema api,extensions to service_role;
grant select,insert,update on public.hv_artifacts,public.hv_processing_jobs,public.hv_job_attempts,public.hv_embeddings to service_role;
create function public.fixture_embedding_finalize_failure() returns trigger language plpgsql as $$
begin
  if new.status='completed' and current_setting('hv.fixture_embed_fail',true)='yes' then
    raise exception 'injected_embedding_finalize_failure'; end if;
  return new;
end $$;
create trigger fixture_embedding_finalize_failure before update on public.hv_processing_jobs
for each row execute function public.fixture_embedding_finalize_failure();
