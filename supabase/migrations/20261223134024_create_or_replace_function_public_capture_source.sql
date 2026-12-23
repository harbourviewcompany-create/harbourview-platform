-- Reconciled from live supabase_migrations.schema_migrations
-- Version: 20261223134024
-- Source: production-applied statements (byte-for-byte). Do not invent SQL.
-- This file does not change production; it only records what already ran.

create or replace function public.capture_source_snapshot_batch_v2(p_limit integer default 25)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions', 'net', 'pg_catalog'
as $function$
declare
  req record; src record;
  text_content text; content_hash text; previous_hash text; ok boolean; failure text;
  success_count integer := 0; error_count integer := 0; queued integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 25 then
    raise exception 'p_limit must be between 1 and 25';
  end if;

  for req in
    select q.*, r.id as response_id, r.status_code, r.content_type, r.content, r.error_msg, r.timed_out
    from public.source_capture_requests q
    left join net._http_response r on r.id = q.request_id
    where r.id is not null or q.requested_at < now() - interval '10 minutes'
    for update of q skip locked
  loop
    begin
    ok := coalesce(req.status_code between 200 and 299, false);
    failure := case when ok then null else coalesce(req.error_msg,
      case when req.response_id is null then 'no_response'
           when req.timed_out then 'request_timed_out'
           else 'HTTP ' || coalesce(req.status_code::text, 'unknown') end) end;
    text_content := case
      when req.content_type ilike 'text/html%' or req.content_type ilike 'application/xhtml+xml%'
      then regexp_replace(regexp_replace(regexp_replace(coalesce(req.content, ''),
             '<script[^>]*>[\s\S]*?</script>', ' ', 'gi'),
             '<style[^>]*>[\s\S]*?</style>', ' ', 'gi'),
             '<[^>]+>', ' ', 'g')
      else null end;
    text_content := nullif(trim(regexp_replace(
      replace(replace(replace(replace(coalesce(text_content, ''), '&nbsp;', ' '), '&amp;', '&'), '&lt;', '<'), '&gt;', '>'),
      '\s+', ' ', 'g')), '');
    content_hash := case when req.content is null then null
      else encode(digest(convert_to(req.content, 'UTF8'), 'sha256'), 'hex') end;

    select ss.raw_html_hash into previous_hash from public.source_snapshots ss
    where ss.source_id = req.source_id and ss.fetch_status = 'success'
    order by ss.captured_at desc limit 1;

    insert into public.source_snapshots(
      source_id, captured_url, captured_title, captured_text, raw_html_hash, captured_at,
      fetch_status, error_message, language_detected, word_count, requires_translation,
      previous_hash, changed, processing_status)
    values (
      req.source_id, req.source_url, req.source_name, text_content, content_hash, req.requested_at,
      case when ok then 'success' when req.status_code is null then 'error' else 'http_error' end,
      failure, 'unknown',
      case when text_content is null then null else array_length(regexp_split_to_array(text_content, '\s+'), 1) end,
      false, previous_hash, ok and previous_hash is distinct from content_hash, 'pending');

    update public.source_registry set
      last_checked_at = req.requested_at,
      next_crawl_at = req.requested_at + interval '1 day',
      network_status = case when ok then 'online' when req.status_code is null then network_status else 'http_error' end,
      consecutive_failures = case when ok then 0 else least(coalesce(consecutive_failures, 0) + 1, 100) end,
      last_error_log = failure,
      updated_at = now()
    where id = req.source_id;

    if ok then success_count := success_count + 1; else error_count := error_count + 1; end if;
    exception when others then
      insert into public.source_snapshots(source_id, captured_url, captured_title, captured_at, fetch_status, error_message, processing_status)
      values (req.source_id, req.source_url, req.source_name, req.requested_at, 'error', left('unreadable_content: ' || sqlerrm, 500), 'pending');
      update public.source_registry set last_checked_at = req.requested_at,
        next_crawl_at = req.requested_at + interval '1 day', last_error_log = 'unreadable_content', updated_at = now()
      where id = req.source_id;
      error_count := error_count + 1;
    end;
    delete from public.source_capture_requests where request_id = req.request_id;
  end loop;

  for src in
    select sr.id, sr.source_url, sr.source_name from public.source_registry sr
    where sr.is_active and sr.crawl_allowed and sr.source_url is not null
      and sr.next_crawl_at <= now()
      and not exists (select 1 from public.source_capture_requests q where q.source_id = sr.id)
      and not exists (select 1 from public.source_snapshots ss where ss.source_id = sr.id
                      and ss.fetch_status = 'success' and ss.captured_at >= now() - interval '24 hours')
    order by sr.tier asc nulls last, sr.next_crawl_at asc nulls first, sr.id
    limit p_limit
  loop
    insert into public.source_capture_requests(request_id, source_id, source_url, source_name)
    values (net.http_get(src.source_url, '{}'::jsonb, jsonb_build_object(
        'User-Agent', 'Harbourview-Regulatory-Source-Capture/2.0',
        'Accept', 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5'), 5000),
      src.id, src.source_url, src.source_name);
    queued := queued + 1;
  end loop;

  return jsonb_build_object('queued', queued, 'success', success_count, 'errors', error_count, 'captured_at', now());
end;
$function$;
