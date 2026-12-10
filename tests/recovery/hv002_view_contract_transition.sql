-- Disposable PostgreSQL only: incompatible view replacement and dependency safety.
\set ON_ERROR_STOP on
-- Synthetic fixture only: emit assertion messages, not historical SQL details.
\set VERBOSITY default
begin;
create temp table hv002_view_state (jurisdiction_key text, status text, applicability text);
insert into hv002_view_state values ('CA','complete','applicable'),('US','unmeasured','unknown');
create temp view hv002_contract with (security_invoker=on) as
 select jurisdiction_key,status,'legacy'::text as evidence_state from hv002_view_state;
create temp view hv002_summary with (security_invoker=on) as
 select jurisdiction_key,count(*) as n from hv002_contract group by jurisdiction_key;
do $test$
begin
  begin
    execute 'create or replace temp view hv002_contract with (security_invoker=on) as
      select jurisdiction_key,applicability,status from hv002_view_state';
    raise exception 'expected incompatible view columns';
  exception when invalid_table_definition then null;
  end;
end
$test$;
create temp view hv002_unexpected_dependency as select * from hv002_contract;
do $test$
begin
  begin
    drop view hv002_summary restrict;
    drop view hv002_contract restrict;
    raise exception 'expected dependency refusal';
  exception when dependent_objects_still_exist then null;
  end;
  if to_regclass('pg_temp.hv002_summary') is null or to_regclass('pg_temp.hv002_contract') is null then
    raise exception 'failed transition did not roll back';
  end if;
end
$test$;
drop view hv002_unexpected_dependency restrict;
drop view hv002_summary restrict;
drop view hv002_contract restrict;
create temp view hv002_contract with (security_invoker=on) as
 select jurisdiction_key,applicability,status from hv002_view_state;
create temp view hv002_summary with (security_invoker=on) as
 select jurisdiction_key,count(*) filter (where applicability='unknown') unknown_count,
 count(*) filter (where status='complete') complete_count
 from hv002_contract group by jurisdiction_key;
do $test$
begin
  if (select count(*) from hv002_contract) <> 2 then
    raise exception 'transition row count mismatch';
  end if;
  if (select complete_count from hv002_summary where jurisdiction_key='CA') is distinct from 1::bigint then
    raise exception 'complete count mismatch';
  end if;
  if (select unknown_count from hv002_summary where jurisdiction_key='US') is distinct from 1::bigint
     or (select complete_count from hv002_summary where jurisdiction_key='US') is distinct from 0::bigint then
    raise exception 'unknown state incorrectly evaluated';
  end if;
  -- PostgreSQL Boolean reloptions may retain the spelling "on" rather than "true".
  -- Parse the actual option as a Boolean; absence and false both fail.
  if (select count(*) from pg_class c
      cross join lateral pg_options_to_table(c.reloptions) o
      where c.oid in ('pg_temp.hv002_contract'::regclass,'pg_temp.hv002_summary'::regclass)
        and o.option_name = 'security_invoker' and o.option_value::boolean is true) <> 2 then
    raise exception 'security_invoker not enabled on both views';
  end if;
end
$test$;
rollback;
\echo HV002_VIEW_CONTRACT_TRANSITION=PASS
