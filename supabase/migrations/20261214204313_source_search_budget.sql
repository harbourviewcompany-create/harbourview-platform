-- Atomic cost budget, no raw IPs. Fixed UTC windows; rejected requests consume no counters.
begin;
create table public.source_search_budget_windows (
 bucket text not null, window_start timestamptz not null, used integer not null check(used>=0),
 primary key(bucket,window_start)
);
alter table public.source_search_budget_windows enable row level security;
revoke all on public.source_search_budget_windows from public,anon,authenticated;
grant select,insert,update,delete on public.source_search_budget_windows to service_role;
create function api.consume_source_search_budget(p_client_hash text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare ts timestamptz:=clock_timestamp(); minute_start timestamptz; day_start timestamptz; c int; g int; d int; retry int; begin
 if (select auth.role()) is distinct from 'service_role' then raise insufficient_privilege using message='Service role required'; end if;
 if p_client_hash is null or p_client_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid client hash'; end if;
 -- All global and client checks/charges are one serialized transaction.
 perform pg_advisory_xact_lock(683492171);
 minute_start:=date_trunc('minute',ts,'UTC'); day_start:=date_trunc('day',ts,'UTC');
 select used into c from public.source_search_budget_windows where bucket='client:'||p_client_hash and window_start=minute_start;
 select used into g from public.source_search_budget_windows where bucket='global:minute' and window_start=minute_start;
 select used into d from public.source_search_budget_windows where bucket='global:day' and window_start=day_start;
 if coalesce(d,0)>=10000 then retry:=greatest(1,ceil(extract(epoch from day_start+interval '1 day'-ts))::int); return jsonb_build_object('allowed',false,'retry_after_seconds',retry,'reason','global_daily_limit'); end if;
 if coalesce(c,0)>=10 or coalesce(g,0)>=120 then retry:=greatest(1,ceil(extract(epoch from minute_start+interval '1 minute'-ts))::int); return jsonb_build_object('allowed',false,'retry_after_seconds',retry,'reason',case when coalesce(c,0)>=10 then 'client_minute_limit' else 'global_minute_limit' end); end if;
 insert into public.source_search_budget_windows(bucket,window_start,used)
 values('client:'||p_client_hash,minute_start,1),('global:minute',minute_start,1),('global:day',day_start,1)
 on conflict(bucket,window_start) do update set used=source_search_budget_windows.used+1;
 -- Bound retained hashed client identifiers to 48 hours; no request logs are stored.
 delete from public.source_search_budget_windows where window_start<day_start-interval '1 day';
 return jsonb_build_object('allowed',true,'retry_after_seconds',0,'reason','allowed');
end $$;
revoke all on function api.consume_source_search_budget(text) from public,anon,authenticated;
grant execute on function api.consume_source_search_budget(text) to service_role;
commit;
