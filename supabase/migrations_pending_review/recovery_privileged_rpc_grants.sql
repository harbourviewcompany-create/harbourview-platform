-- Pending review only. Never apply automatically. Run as database owner.
-- Preserve explicit service_role and owner grants; remove inherited public access.
begin;
revoke execute on function public.capture_source_snapshot_batch_v2(integer) from PUBLIC, anon, authenticated;
revoke execute on function public.capture_one_source_now(uuid) from PUBLIC, anon, authenticated;
revoke execute on function public.capture_one_source_sync(uuid) from PUBLIC, anon, authenticated;
revoke execute on function public.reconcile_source_snapshot_depth() from PUBLIC, anon, authenticated;
revoke execute on function public.hv_title_dispatch_tick(integer) from PUBLIC, anon, authenticated;
revoke execute on function public.promote_accepted_full_depth_candidates(integer) from PUBLIC, anon, authenticated;

-- Fail closed if an inherited role still grants access or a trusted caller loses access.
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.capture_source_snapshot_batch_v2(integer)'::regprocedure,
    'public.capture_one_source_now(uuid)'::regprocedure,
    'public.capture_one_source_sync(uuid)'::regprocedure,
    'public.reconcile_source_snapshot_depth()'::regprocedure,
    'public.hv_title_dispatch_tick(integer)'::regprocedure,
    'public.promote_accepted_full_depth_candidates(integer)'::regprocedure
  ] loop
    if has_function_privilege('anon',f,'EXECUTE')
       or has_function_privilege('authenticated',f,'EXECUTE')
       or not has_function_privilege('service_role',f,'EXECUTE')
       or not has_function_privilege('postgres',f,'EXECUTE') then
      raise exception 'Unexpected function ACL: %', f;
    end if;
  end loop;
end $$;
commit;
