-- Disposable PostgreSQL only: incompatible view replacement and dependency safety.
\set ON_ERROR_STOP on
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
  if (select count(*) from hv002_contract) <> 2
     or (select complete_count from hv002_summary where jurisdiction_key='CA') is distinct from 1::bigint
     or (select unknown_count from hv002_summary where jurisdiction_key='US') is distinct from 1::bigint
     or (select complete_count from hv002_summary where jurisdiction_key='US') is distinct from 0::bigint
     or (select count(*) from pg_class where oid in ('pg_temp.hv002_contract'::regclass,'pg_temp.hv002_summary'::regclass)
       and reloptions @> array['security_invoker=true']) <> 2 then
    raise exception 'transition contract failed';
  end if;
end
$test$;
rollback;
\echo HV002_VIEW_CONTRACT_TRANSITION=PASS
