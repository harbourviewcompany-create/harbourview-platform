-- Synthetic PostgreSQL contract fixture. Not a copy of production.
-- Deliberately uses a no-network pg_net stand-in. Never run against a real project.
create role anon;
create role authenticated;
create role service_role;
create schema extensions;
create extension pgcrypto with schema extensions;
create schema cron;
create table cron.job(active boolean not null);
create schema net;
create sequence net.request_seq;
create table net.fixture_requests(id bigint primary key,url text not null,created timestamptz default clock_timestamp());
create table net._http_response(id bigint,status_code int,content_type text,headers jsonb,content text,error_msg text,timed_out boolean,created timestamptz not null default clock_timestamp());
create function net.http_get(url text,params jsonb,headers jsonb,timeout_milliseconds integer)
returns bigint language sql as $$
  insert into net.fixture_requests(id,url) values(nextval('net.request_seq'),url) returning id
$$;
create table public.source_registry(
  id uuid primary key default gen_random_uuid(), source_url text unique not null, source_name text,
  is_active boolean not null default true, crawl_allowed boolean not null default true,
  requires_auth boolean not null default false, requires_translation boolean, tier integer,
  next_crawl_at timestamptz, last_checked_at timestamptz, updated_at timestamptz not null default now(),
  consecutive_failures integer not null default 0, network_status text not null default 'online',
  last_error_log text
);
create table public.source_snapshots(
  id uuid primary key default gen_random_uuid(), source_id uuid references public.source_registry(id),
  captured_url text not null, captured_title text,captured_at timestamptz not null default now(),
  captured_text text, raw_html_hash text, previous_hash text, changed boolean, fetch_status text not null,
  error_message text,language_detected text,word_count integer,requires_translation boolean,
  processing_status text check (processing_status in ('pending','pending_extraction','processing','extracted','translated','promoted','failed','skipped'))
);
create function public.capture_source_snapshot_batch_v2(integer default 25) returns jsonb language sql security definer as $$ select '{}'::jsonb $$;
create function public.capture_one_source_now(uuid) returns jsonb language sql security definer as $$ select '{}'::jsonb $$;
create function public.capture_one_source_sync(uuid) returns jsonb language sql security definer as $$ select '{}'::jsonb $$;
create function public.reconcile_source_snapshot_depth() returns trigger language plpgsql security definer as $$ begin return new; end $$;
create function public.hv_title_dispatch_tick(integer) returns jsonb language sql security definer as $$ select '{}'::jsonb $$;
create function public.promote_accepted_full_depth_candidates(integer) returns jsonb language sql security definer as $$ select '{}'::jsonb $$;
grant execute on function public.capture_source_snapshot_batch_v2(integer),public.capture_one_source_now(uuid),
  public.capture_one_source_sync(uuid),public.reconcile_source_snapshot_depth(),public.hv_title_dispatch_tick(integer),
  public.promote_accepted_full_depth_candidates(integer) to service_role;
