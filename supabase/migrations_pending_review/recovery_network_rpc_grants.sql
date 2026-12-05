-- Pending review only; application-owned RPCs, not managed extension objects.
begin;
revoke execute on function public.hv_gemini_embed_backfill_tick(integer),
  public.prune_net_http_response() from public, anon, authenticated;
do $$
declare f regprocedure;
begin
  foreach f in array array['public.hv_gemini_embed_backfill_tick(integer)'::regprocedure,
    'public.prune_net_http_response()'::regprocedure] loop
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      raise exception 'Untrusted network-related RPC grant remains: %',f;
    end if;
    if not has_function_privilege('postgres', f, 'EXECUTE') or not has_function_privilege('service_role', f, 'EXECUTE') then
      raise exception 'Expected trusted caller grant missing: %',f;
    end if;
  end loop;
end $$;
commit;
