-- One malformed source URL aborted every capture run.
do $patch$
declare def text := pg_get_functiondef('public.capture_source_snapshot_batch_v2(integer)'::regprocedure);
  a text := E'  loop\n    insert into public.source_capture_requests';
  b text := E'    queued := queued + 1;\n';
begin
  if position('unqueueable_url' in def) > 0 then return; end if;
  if position(a in def) = 0 or position(b in def) = 0 then raise exception 'capture function does not match the expected shape'; end if;
  def := replace(def, a, E'  loop\n    begin\n    insert into public.source_capture_requests');
  def := replace(def, b, b || E'    exception when others then\n      update public.source_registry set last_checked_at = now(), next_crawl_at = now() + interval ''7 days'',\n        last_error_log = left(''unqueueable_url: '' || sqlerrm, 500), updated_at = now() where id = src.id;\n      error_count := error_count + 1;\n    end;\n');
  execute def;
end $patch$;
