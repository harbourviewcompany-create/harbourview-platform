-- Postgres takes greediness from the first quantifier, so '[^>]*>...*?' matched from the
-- first <script> to the last </script> and removed most of each page.
do $patch$
declare def text := pg_get_functiondef('public.capture_source_snapshot_batch_v2(integer)'::regprocedure);
  s text := '<script[^>]*>[\s\S]*?</script>';
  y text := '<style[^>]*>[\s\S]*?</style>';
begin
  if position(s in def) = 0 and position('<script[^>]*?>.*?</script>' in def) > 0 then return; end if;
  if position(s in def) = 0 or position(y in def) = 0 then raise exception 'capture function does not match the expected shape'; end if;
  execute replace(replace(def, s, '<script[^>]*?>.*?</script>'), y, '<style[^>]*?>.*?</style>');
end $patch$;
