-- Requires budget migration plus auth.role() fixture; disposable database only.
set role service_role;
set request.jwt.claim.role='service_role';
do $$ declare r jsonb; i int; begin
 for i in 1..10 loop
 r:=api.consume_source_search_budget(repeat('a',64));
 if not (r->>'allowed')::boolean then raise exception 'early denial'; end if;
 end loop;
 r:=api.consume_source_search_budget(repeat('a',64));
 if (r->>'allowed')::boolean or r->>'reason'<>'client_minute_limit' then raise exception 'client limit bypass'; end if;
 if (select used from public.source_search_budget_windows where bucket='global:minute')<>10 then raise exception 'denied request charged'; end if;
 update public.source_search_budget_windows set used=120 where bucket='global:minute';
 r:=api.consume_source_search_budget(repeat('b',64));
 if (r->>'allowed')::boolean or r->>'reason'<>'global_minute_limit' then raise exception 'global minute bypass'; end if;
 update public.source_search_budget_windows set used=10000 where bucket='global:day';
 r:=api.consume_source_search_budget(repeat('c',64));
 if (r->>'allowed')::boolean or r->>'reason'<>'global_daily_limit' then raise exception 'daily bypass'; end if;
 begin perform api.consume_source_search_budget('raw-ip'); raise exception 'malformed accepted'; exception when raise_exception then if sqlerrm<>'Invalid client hash' then raise; end if; end;
end $$;
reset role;
select 'source budget SQL assertions passed' as result;
