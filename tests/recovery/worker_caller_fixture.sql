-- Synthetic fixtures only; no external HTTP, no production data.
create schema vault;
create table vault.decrypted_secrets(name text primary key, decrypted_secret text not null);
create table net.fixture_posts(id bigint generated always as identity primary key,url text,body jsonb,headers jsonb);
create function net.http_post(url text,body jsonb default '{}'::jsonb,params jsonb default '{}'::jsonb,headers jsonb default '{}'::jsonb,timeout_milliseconds integer default 1000)
returns bigint language sql as $$
 insert into net.fixture_posts(url,body,headers) values(url,body,headers) returning id
$$;
create schema api;
create table public.signals(id text primary key,title_en text,headline text,summary_en text,summary text,quality_label text,reviewed boolean,created_at timestamptz default now(),embedding_gemini_1024 text,content_type text,impact text,quality_confidence numeric,classifier_version text);
create table public.intel_classify_review_queue(signal_id text unique,headline text,summary text,reason text,resolved boolean default false);
create table public.hv_classify_jobs(request_id bigint,signal_id text,harvested boolean default false,outcome text);
create table public.intel_eval_set(signal_id text,quality_label text,lang_at_sample text);
create table public.hv_reclassify_jobs(request_id bigint,signal_id text,run_id text);
create table public.signal_classifications(signal_id text);
create function public.hv_local_classify_gate(text) returns table(quality_label text) language sql as $$ select null::text $$;
create function public.hv_consume_dispatch_budget(text,integer) returns integer language sql as $$ select $2 $$;
create function api.promote_classified_signals(numeric,boolean) returns void language plpgsql as $$ begin return; end $$;
create function public.dedup_promoted_feed() returns void language plpgsql as $$ begin return; end $$;
create table public.hv_alert_log(
 id bigint generated always as identity primary key,alert_key text,severity text,value text,detail text,
 delivery_status text default 'pending',delivery_request_id bigint,delivery_attempts int default 0,
 notified_at timestamptz,delivery_queued_at timestamptz,last_delivery_error text,next_delivery_attempt_at timestamptz,
 resolved_at timestamptz,last_seen_at timestamptz default now()
);
create unique index hv_alert_log_open_fixture on public.hv_alert_log(alert_key) where resolved_at is null;
create table public.fixture_alerts(alert_key text,severity text,value text,detail text);
create function public.hv_pipeline_alerts() returns setof public.fixture_alerts language sql as $$ select * from public.fixture_alerts $$;
create function public.hv_gemini_embed_backfill_tick(integer) returns text language sql as $$ select 'fixture'::text $$;
create function public.prune_net_http_response() returns void language plpgsql as $$ begin return; end $$;
grant execute on function public.hv_gemini_embed_backfill_tick(integer),public.prune_net_http_response() to service_role;
