-- Run with psql autocommit enabled against the synthetic fixture only.
-- Each statement commits independently; net.http_get is a no-network stand-in.
\set ON_ERROR_STOP on
insert into public.source_registry(source_url,next_crawl_at,requires_auth) values
 ('https://fixture.invalid/dispatch-approved',now()-interval '1 day',false),
 ('https://fixture.invalid/dispatch-unapproved',now()-interval '1 day',false),
 ('https://fixture.invalid/dispatch-auth',now()-interval '1 day',true);
insert into hv_capture_internal.approved_sources(source_id,approved_url)
 select id,source_url from public.source_registry
 where source_url in ('https://fixture.invalid/dispatch-approved','https://fixture.invalid/dispatch-auth');

-- The dispatcher must create exactly one in-flight request; a second call cannot duplicate it.
do $$ begin
 if (public.capture_source_snapshot_batch_v2(10)->>'queued')::int <> 1 then
   raise exception 'expected one approved dispatch';
 end if;
 if (public.capture_source_snapshot_batch_v2(10)->>'queued')::int <> 0 then
   raise exception 'duplicate dispatch';
 end if;
 if (select count(*) from net.fixture_requests) <> 1 then raise exception 'unapproved network work'; end if;
end $$;

-- No response yet: the collector must return promptly and preserve pending work.
do $$ begin
 if (hv_capture_internal.collect(10)->>'collected')::int <> 0 then raise exception 'premature collection'; end if;
 if (select count(*) from hv_capture_internal.requests) <> 1 then raise exception 'lost lease'; end if;
end $$;

-- Insert a stale response first: it cannot satisfy the current request.
insert into net._http_response(id,status_code,content_type,content,timed_out,created)
 select request_id,200,'text/plain','stale',false,dispatched_at-interval '1 second'
 from hv_capture_internal.requests;
do $$ begin
 if (hv_capture_internal.collect(10)->>'collected')::int <> 0 then raise exception 'stale response accepted'; end if;
end $$;

-- Simulated response becomes visible in a later committed transaction.
insert into net._http_response(id,status_code,content_type,content,timed_out,created)
 select request_id,200,'text/plain','current fixture',false,clock_timestamp()
 from hv_capture_internal.requests;

-- A transaction rollback must preserve the request and remove the tentative snapshot.
begin;
select hv_capture_internal.collect(10);
rollback;
do $$ begin
 if (select count(*) from hv_capture_internal.requests) <> 1 then raise exception 'rollback lost request'; end if;
 if exists(select 1 from public.source_snapshots where captured_url='https://fixture.invalid/dispatch-approved') then raise exception 'rollback leaked snapshot'; end if;
end $$;

do $$ begin
 if (hv_capture_internal.collect(10)->>'success')::int <> 1 then raise exception 'expected one successful collection'; end if;
 if (hv_capture_internal.collect(10)->>'collected')::int <> 0 then raise exception 'collector replay'; end if;
 if (select count(*) from public.source_snapshots where captured_url='https://fixture.invalid/dispatch-approved' and captured_text='current fixture') <> 1 then raise exception 'wrong snapshot'; end if;
 if exists(select 1 from hv_capture_internal.requests) then raise exception 'queue not drained'; end if;
end $$;
