-- Pending review only. Requires recovery_privileged_rpc_grants.sql first.
-- Install in an isolated database. Do not schedule collector or deploy to production
-- before the release gate. Preserve existing snapshots and source registry records.
begin;
create schema hv_capture_internal;
revoke all on schema hv_capture_internal from public, anon, authenticated, service_role;

-- Empty by default: an operator must independently review exact HTTPS URLs and egress.
-- This allowlist does not establish redirect/DNS/private-network safety; release remains gated.
create table hv_capture_internal.approved_sources (
  source_id uuid primary key references public.source_registry(id) on delete restrict,
  approved_url text not null check (approved_url ~ '^https://[^/@?#:]+([/?#]|$)'),
  approved_at timestamptz not null default clock_timestamp()
);
alter table hv_capture_internal.approved_sources enable row level security;
revoke all on table hv_capture_internal.approved_sources from public, anon, authenticated, service_role;

create table hv_capture_internal.requests (
  source_id uuid primary key references public.source_registry(id) on delete restrict,
  request_id bigint not null unique,
  source_url text not null,
  source_name text,
  dispatched_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  check (expires_at > dispatched_at)
);
alter table hv_capture_internal.requests enable row level security;
revoke all on table hv_capture_internal.requests from public, anon, authenticated, service_role;

-- A scheduler tick only dispatches; pg_net starts network work after commit.
-- Preserve the old signature; explicitly report queued rather than captured rows.
create or replace function public.capture_source_snapshot_batch_v2(p_limit integer default 25)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  src record;
  queued integer := 0;
  outstanding integer;
  started_at timestamptz;
begin
  if p_limit is null or p_limit < 1 or p_limit > 25 then
    raise exception 'p_limit must be between 1 and 25';
  end if;
  -- Serialize dispatch calls, not network operations. Bound total outstanding work.
  if not pg_try_advisory_xact_lock(742615, 1) then
    return jsonb_build_object('queued',0,'state','dispatch_busy');
  end if;
  select count(*) into outstanding from hv_capture_internal.requests;
  for src in
    select sr.id, sr.source_url, sr.source_name
    from public.source_registry sr
    where sr.is_active and sr.crawl_allowed and not sr.requires_auth
      and exists (select 1 from hv_capture_internal.approved_sources a where a.source_id=sr.id and a.approved_url=sr.source_url)
      and sr.next_crawl_at <= now()
      and not exists (select 1 from hv_capture_internal.requests q where q.source_id=sr.id)
      and not exists (
        select 1 from public.source_snapshots ss
        where ss.source_id=sr.id and ss.fetch_status='success'
          and ss.captured_at >= now()-interval '24 hours'
      )
    order by sr.tier asc nulls last, sr.next_crawl_at asc, sr.id
    limit least(p_limit,greatest(0,100-outstanding))
    for update of sr skip locked
  loop
    started_at := clock_timestamp();
    insert into hv_capture_internal.requests(source_id,request_id,source_url,source_name,dispatched_at,expires_at)
    values (src.id,net.http_get(src.source_url,'{}'::jsonb,
      jsonb_build_object('User-Agent','Harbourview-Regulatory-Source-Capture/3.0',
        'Accept','text/html,application/xhtml+xml,text/plain,application/pdf;q=0.9'),5000),
      src.source_url,src.source_name,started_at,started_at+interval '30 minutes');
    queued := queued+1;
  end loop;
  return jsonb_build_object('queued',queued,'state','awaiting_commit');
end;
$$;
revoke execute on function public.capture_source_snapshot_batch_v2(integer) from public, anon, authenticated;

-- Collector is private, invoker-rights, and run by the database owner.
-- Never invoke it within the transaction that dispatches requests.
create function hv_capture_internal.collect(p_limit integer default 25)
returns jsonb language plpgsql security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  req record;
  response record;
  source record;
  text_content text;
  media_type text;
  content_hash text;
  previous_hash text;
  outcome text;
  error_code text;
  collected integer := 0;
  succeeded integer := 0;
  failed integer := 0;
  completed_at timestamptz;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'p_limit must be between 1 and 100';
  end if;
  if not pg_try_advisory_xact_lock(742615,2) then
    return jsonb_build_object('collected',0,'state','collector_busy');
  end if;
  for req in
    select q.* from hv_capture_internal.requests q
    where q.expires_at <= clock_timestamp()
       or exists (select 1 from net._http_response r where r.id=q.request_id and r.created>=q.dispatched_at)
    order by q.dispatched_at, q.source_id limit p_limit
    for update of q skip locked
  loop
    completed_at := clock_timestamp();
    select * into source from public.source_registry where id=req.source_id for update;
    -- A disabled, changed or withdrawn source must not be promoted by an in-flight request.
    if not found or not source.is_active or not source.crawl_allowed or source.requires_auth
       or source.source_url is distinct from req.source_url
       or not exists (select 1 from hv_capture_internal.approved_sources a where a.source_id=req.source_id and a.approved_url=req.source_url) then
      delete from hv_capture_internal.requests where source_id=req.source_id;
      continue;
    end if;
    select r.status_code,r.content_type,r.content,r.error_msg,r.timed_out
      into response from net._http_response r where r.id=req.request_id and r.created>=req.dispatched_at order by r.created desc limit 1;
    text_content:=null; content_hash:=null; previous_hash:=null;
    outcome:='error'; error_code:='response_missing_or_expired';
    if found then
      media_type:=lower(btrim(split_part(coalesce(response.content_type,''),';',1)));
      if response.timed_out is true then
        error_code:='request_timed_out';
      elsif response.error_msg is not null then
        error_code:='network_error';
      elsif response.status_code is null or response.status_code not between 200 and 299 then
        outcome:='http_error'; error_code:='http_status_'||coalesce(response.status_code::text,'unknown');
      elsif response.status_code <> 200 then
        -- This collector has no range assembly or alternate success contract.
        outcome:='extract_failed'; error_code:='unexpected_success_status_'||response.status_code::text;
      elsif response.content is null or btrim(response.content)='' then
        outcome:='extract_failed'; error_code:='empty_extracted_text';
      elsif octet_length(coalesce(response.content,'')) > 2097152 then
        outcome:='extract_failed'; error_code:='response_too_large';
      elsif media_type in ('text/html','application/xhtml+xml') then
        text_content:=regexp_replace(regexp_replace(regexp_replace(coalesce(response.content,''),
          '<script[^>]*>.*?</script>',' ','gis'),'<style[^>]*>.*?</style>',' ','gis'),'<[^>]+>',' ','g');
        error_code:='empty_extracted_text';
      elsif media_type='text/plain' then
        text_content:=response.content; error_code:='empty_extracted_text';
      else
        -- Do not misrepresent binary/PDF content as usable text.
        outcome:='extract_failed'; error_code:='unsupported_content_type';
      end if;
      if text_content is not null then
        text_content:=nullif(trim(regexp_replace(replace(replace(replace(replace(text_content,'&nbsp;',' '),
          '&amp;','&'),'&lt;','<'),'&gt;','>'),'[[:space:]]+',' ','g')),'');
        if text_content is not null then
          outcome:='success'; error_code:=null;
          content_hash:=encode(extensions.digest(convert_to(response.content,'UTF8'),'sha256'),'hex');
        else
          outcome:='extract_failed';
        end if;
      end if;
    end if;
    select ss.raw_html_hash into previous_hash
      from public.source_snapshots ss where ss.source_id=req.source_id and ss.fetch_status='success'
      order by ss.captured_at desc limit 1;
    insert into public.source_snapshots(source_id,captured_url,captured_title,captured_at,captured_text,
      raw_html_hash,previous_hash,changed,fetch_status,error_message,language_detected,word_count,
      requires_translation,processing_status)
    values(req.source_id,req.source_url,req.source_name,completed_at,text_content,content_hash,previous_hash,
      case when outcome='success' then previous_hash is distinct from content_hash else null end,
      outcome,error_code,'unknown',
      case when text_content is not null then cardinality(regexp_split_to_array(text_content,'[[:space:]]+')) else null end,
      source.requires_translation,case when outcome='success' then 'pending' else 'skipped' end);
    update public.source_registry set
      last_checked_at=completed_at, updated_at=completed_at,
      next_crawl_at=completed_at+case when outcome='success' then interval '1 day'
        else least(interval '1 day', interval '15 minutes' * power(2,least(source.consecutive_failures,7))) end,
      network_status=case when outcome='success' then 'online' else 'http_error' end,
      consecutive_failures=case when outcome='success' then 0 else least(source.consecutive_failures+1,100) end,
      last_error_log=error_code
    where id=req.source_id;
    -- The snapshot write and queue acknowledgement commit together, preventing double collection.
    delete from hv_capture_internal.requests where source_id=req.source_id;
    collected:=collected+1;
    if outcome='success' then succeeded:=succeeded+1; else failed:=failed+1; end if;
  end loop;
  return jsonb_build_object('collected',collected,'success',succeeded,'errors',failed);
end;
$$;
revoke all on function hv_capture_internal.collect(integer) from public, anon, authenticated, service_role;
commit;

-- ACTIVATION NOT INCLUDED. Only after staging acceptance and explicit release approval:
-- Existing dispatcher schedule retains its function signature. Enable a separate
-- collector cron (as postgres) with a one-minute cadence in the approved cutover.
-- Do not activate dispatch without collector; pause existing dispatch during cutover.
