-- MANUAL integration test: disposable isolated database only.
-- Run after installing both pending-review SQL candidates, with all cron jobs disabled.
-- Explicitly opt in per session: SET hv.recovery_test_isolated = 'yes';
-- No outbound HTTP calls. All fixtures and collector effects roll back.
begin;
do $$
begin
  if current_setting('hv.recovery_test_isolated', true) is distinct from 'yes' then
    raise exception 'Disposable isolated database required';
  end if;
  if exists (select 1 from cron.job where active) then
    raise exception 'Disable all cron jobs in the isolated database first';
  end if;
  if exists (select 1 from hv_capture_internal.requests) then
    raise exception 'Use an empty isolated capture queue';
  end if;
end $$;

do $$
declare
  good uuid;
  timeout_source uuid;
  expired uuid;
  pending uuid;
  pdf uuid;
  result jsonb;
  f regprocedure;
begin
  foreach f in array array[
    'public.capture_source_snapshot_batch_v2(integer)'::regprocedure,
    'public.capture_one_source_now(uuid)'::regprocedure,
    'public.capture_one_source_sync(uuid)'::regprocedure,
    'public.reconcile_source_snapshot_depth()'::regprocedure,
    'public.hv_title_dispatch_tick(integer)'::regprocedure,
    'public.promote_accepted_full_depth_candidates(integer)'::regprocedure,
    'hv_capture_internal.collect(integer)'::regprocedure
  ] loop
    if has_function_privilege('anon',f,'EXECUTE')
       or has_function_privilege('authenticated',f,'EXECUTE') then
      raise exception 'Public RPC access remains: %', f;
    end if;
  end loop;
  if has_schema_privilege('anon','hv_capture_internal','USAGE')
     or has_schema_privilege('authenticated','hv_capture_internal','USAGE') then
    raise exception 'Internal queue schema exposed';
  end if;
  insert into public.source_registry(source_url) values ('https://fixture.invalid/good') returning id into good;
  insert into public.source_registry(source_url) values ('https://fixture.invalid/timeout') returning id into timeout_source;
  insert into public.source_registry(source_url) values ('https://fixture.invalid/expired') returning id into expired;
  insert into public.source_registry(source_url) values ('https://fixture.invalid/pending') returning id into pending;
  insert into public.source_registry(source_url) values ('https://fixture.invalid/pdf') returning id into pdf;
  insert into hv_capture_internal.approved_sources(source_id,approved_url)
    select id,source_url from public.source_registry where id in (good,timeout_source,expired,pending,pdf);
  insert into hv_capture_internal.requests(source_id,request_id,source_url,dispatched_at,expires_at)
    values
      (good,-900001,'https://fixture.invalid/good',now()-interval '1 minute',now()+interval '30 minutes'),
      (timeout_source,-900002,'https://fixture.invalid/timeout',now()-interval '1 minute',now()+interval '30 minutes'),
      (expired,-900003,'https://fixture.invalid/expired',now()-interval '31 minutes',now()-interval '1 minute'),
      (pending,-900004,'https://fixture.invalid/pending',now()-interval '1 minute',now()+interval '30 minutes'),
      (pdf,-900005,'https://fixture.invalid/pdf',now()-interval '1 minute',now()+interval '30 minutes');
  insert into net._http_response(id,status_code,content_type,content,timed_out)
    values (-900001,200,'text/html','<p>Verified fixture</p><script>remove me</script>',false),
           (-900002,null,null,null,true),
           (-900005,200,'application/pdf','unsupported fixture',false);
  result:=hv_capture_internal.collect(10);
  if (result->>'collected')::integer <> 4 or (result->>'success')::integer <> 1
     or (result->>'errors')::integer <> 3 then
    raise exception 'Unexpected collector result: %',result;
  end if;
  if not exists (select 1 from public.source_snapshots where source_id=good and fetch_status='success'
     and processing_status='pending' and captured_text='Verified fixture' and raw_html_hash is not null) then
    raise exception 'Successful capture missing or malformed';
  end if;
  if (select count(*) from public.source_snapshots where source_id in (timeout_source,expired,pdf)
      and processing_status='skipped' and fetch_status<>'success') <> 3 then
    raise exception 'Failed captures incorrectly processed';
  end if;
  if not exists (select 1 from public.source_registry where id=timeout_source
      and consecutive_failures=1 and next_crawl_at>now()) then
    raise exception 'Retry backoff missing';
  end if;
  if (select count(*) from hv_capture_internal.requests) <> 1
      or not exists (select 1 from hv_capture_internal.requests where source_id=pending) then
    raise exception 'Pending request was prematurely acknowledged';
  end if;
  result:=hv_capture_internal.collect(10);
  if (result->>'collected')::integer <> 0 then raise exception 'Collector replay duplicated work'; end if;
  if (select count(*) from public.source_snapshots where source_id in (good,timeout_source,expired,pdf))<>4 then
    raise exception 'Duplicate or missing snapshots';
  end if;
end $$;

-- A source can lose approval or change between dispatch and collection.
-- Assert no snapshot, no freshness mutation, and no retained request.
do $$
declare
  item record;
  result jsonb;
begin
  insert into public.source_registry(source_url) values
    ('https://fixture.invalid/withdrawn'),('https://fixture.invalid/changed'),
    ('https://fixture.invalid/disabled'),('https://fixture.invalid/now-auth');
  insert into hv_capture_internal.approved_sources(source_id,approved_url)
    select id,source_url from public.source_registry where source_url in
      ('https://fixture.invalid/withdrawn','https://fixture.invalid/changed',
       'https://fixture.invalid/disabled','https://fixture.invalid/now-auth');
  for item in select id,source_url,row_number() over(order by source_url) as n
    from public.source_registry where source_url in
      ('https://fixture.invalid/withdrawn','https://fixture.invalid/changed',
       'https://fixture.invalid/disabled','https://fixture.invalid/now-auth')
  loop
    insert into hv_capture_internal.requests(source_id,request_id,source_url,dispatched_at,expires_at)
      values(item.id,-910000-item.n,item.source_url,now()-interval '1 minute',now()+interval '30 minutes');
    insert into net._http_response(id,status_code,content_type,content,timed_out)
      values(-910000-item.n,200,'text/plain','must not publish',false);
  end loop;
  delete from hv_capture_internal.approved_sources where approved_url='https://fixture.invalid/withdrawn';
  update public.source_registry set source_url='https://fixture.invalid/changed-new'
    where source_url='https://fixture.invalid/changed';
  update public.source_registry set is_active=false where source_url='https://fixture.invalid/disabled';
  update public.source_registry set requires_auth=true where source_url='https://fixture.invalid/now-auth';
  result:=hv_capture_internal.collect(10);
  if exists(select 1 from hv_capture_internal.requests where request_id between -910004 and -910001)
    then raise exception 'Ineligible in-flight requests were retained'; end if;
  if exists(select 1 from public.source_snapshots where captured_text='must not publish')
    then raise exception 'Ineligible source response was published'; end if;
  if exists(select 1 from public.source_registry where source_url in
    ('https://fixture.invalid/withdrawn','https://fixture.invalid/changed-new',
     'https://fixture.invalid/disabled','https://fixture.invalid/now-auth')
     and (last_checked_at is not null or consecutive_failures<>0))
    then raise exception 'Ineligible response changed freshness or failure counters'; end if;
end $$;

-- MIME type matching must allow parameters/case, not lookalike prefixes.
do $$
declare
  item record;
  result jsonb;
begin
  insert into public.source_registry(source_url) values
    ('https://fixture.invalid/mime-valid'),('https://fixture.invalid/mime-invalid'),
    ('https://fixture.invalid/mime-xhtml-invalid');
  insert into hv_capture_internal.approved_sources(source_id,approved_url)
    select id,source_url from public.source_registry where source_url like 'https://fixture.invalid/mime-%';
  for item in select id,source_url,row_number() over(order by source_url) as n
    from public.source_registry where source_url like 'https://fixture.invalid/mime-%'
  loop
    insert into hv_capture_internal.requests(source_id,request_id,source_url,dispatched_at,expires_at)
      values(item.id,-920000-item.n,item.source_url,now()-interval '1 minute',now()+interval '30 minutes');
    insert into net._http_response(id,status_code,content_type,content,timed_out)
      values(-920000-item.n,200,case
        when item.source_url like '%/mime-valid' then 'Text/Plain; charset=UTF-8'
        when item.source_url like '%/mime-invalid' then 'text/plain-not-valid'
        else 'application/xhtml+xml-extra' end,'MIME fixture content',false);
  end loop;
  result:=hv_capture_internal.collect(10);
  if (result->>'collected')::integer<>3 or (result->>'success')::integer<>1
     or (result->>'errors')::integer<>2 then raise exception 'Unexpected MIME classification: %',result; end if;
  if not exists(select 1 from public.source_snapshots where captured_url='https://fixture.invalid/mime-valid'
    and fetch_status='success' and processing_status='pending' and raw_html_hash is not null)
    then raise exception 'Valid parameterized MIME type rejected'; end if;
  if (select count(*) from public.source_snapshots where captured_url in
    ('https://fixture.invalid/mime-invalid','https://fixture.invalid/mime-xhtml-invalid')
    and fetch_status='extract_failed' and processing_status='skipped'
    and error_message='unsupported_content_type' and captured_text is null and raw_html_hash is null)<>2
    then raise exception 'Lookalike MIME types were accepted or retained as evidence'; end if;
end $$;

-- Only complete, non-empty HTTP representations may enter evidence processing.
do $$
declare
  item record;
  result jsonb;
begin
  insert into public.source_registry(source_url) values
    ('https://fixture.invalid/representation-full'),
    ('https://fixture.invalid/representation-partial'),
    ('https://fixture.invalid/representation-empty'),
    ('https://fixture.invalid/representation-null'),
    ('https://fixture.invalid/representation-no-content');
  insert into hv_capture_internal.approved_sources(source_id,approved_url)
    select id,source_url from public.source_registry where source_url like 'https://fixture.invalid/representation-%';
  for item in select id,source_url,row_number() over(order by source_url) as n
    from public.source_registry where source_url like 'https://fixture.invalid/representation-%'
  loop
    insert into hv_capture_internal.requests(source_id,request_id,source_url,dispatched_at,expires_at)
      values(item.id,-930000-item.n,item.source_url,now()-interval '1 minute',now()+interval '30 minutes');
    insert into net._http_response(id,status_code,content_type,content,timed_out)
      values(-930000-item.n,case when item.source_url like '%/representation-partial' then 206
        when item.source_url like '%/representation-no-content' then 204 else 200 end,'text/plain',
        case when item.source_url like '%/representation-null' then null
          when item.source_url like '%/representation-empty' then '   '
          else 'Representation fixture' end,false);
  end loop;
  result:=hv_capture_internal.collect(10);
  if (result->>'collected')::integer<>5 or (result->>'success')::integer<>1
     or (result->>'errors')::integer<>4 then raise exception 'Unexpected representation classification: %',result; end if;
  if not exists(select 1 from public.source_snapshots where captured_url='https://fixture.invalid/representation-full'
    and fetch_status='success' and processing_status='pending' and raw_html_hash is not null)
    then raise exception 'Complete representation rejected'; end if;
  if (select count(*) from public.source_snapshots where captured_url like 'https://fixture.invalid/representation-%'
    and captured_url<>'https://fixture.invalid/representation-full'
    and fetch_status='extract_failed' and processing_status='skipped'
    and captured_text is null and raw_html_hash is null)<>4
    then raise exception 'Incomplete representations entered evidence processing'; end if;
  if not exists(select 1 from public.source_snapshots where captured_url='https://fixture.invalid/representation-partial'
    and error_message='unexpected_success_status_206')
    or not exists(select 1 from public.source_snapshots where captured_url='https://fixture.invalid/representation-no-content'
    and error_message='unexpected_success_status_204')
    or (select count(*) from public.source_snapshots where captured_url in
      ('https://fixture.invalid/representation-empty','https://fixture.invalid/representation-null')
      and error_message='empty_extracted_text')<>2
    then raise exception 'Incomplete representation failure reason missing'; end if;
end $$;
rollback;
