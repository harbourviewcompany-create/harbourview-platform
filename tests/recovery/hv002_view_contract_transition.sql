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
\echo HV002_VIEW_CONTRACT_TRANSITION=PASS

-- Exact historical integrity projection with only fixture object names changed.
create temp table hv002_integrity_contract (
  jurisdiction_key text, dimension_key text, applicability text, status text
);
insert into hv002_integrity_contract
select 'J'||j, 'D'||d, 'applicable', 'complete'
from generate_series(1,291) j cross join generate_series(1,32) d;
do $test$
begin
  begin
    execute $original$create temp view hv002_integrity
with (security_invoker = on) as
select
  count(distinct jurisdiction_key) as jurisdiction_count,
  count(*) as matrix_rows,
  count(distinct dimension_key) as dimension_count,
  count(*) filter (where applicability='unknown') as unknown_applicability_rows,
  count(*) filter (where status='unmeasured') as unmeasured_rows,
  count(*) filter (where status in ('blocked','stale','conflict')) as blocked_or_exception_rows,
  count(*) filter (where applicability='applicable' and status='complete') as applicable_complete_rows,
  count(*) filter (where applicability='not_applicable' and status='complete') as not_applicable_complete_rows,
  count(*) filter (where applicability='applicable' and status<>'complete') as applicable_incomplete_rows,
  (count(distinct jurisdiction_key)=291) as expected_jurisdiction_count,
  (count(distinct dimension_key)=32) as expected_dimension_count,
  (count(*)=291*32) as expected_matrix_size,
  (
    count(distinct jurisdiction_key)=291
    and count(distinct dimension_key)=32
    and count(*)=291*32
    and count(*) filter (where applicability='unknown')=0
    and count(*) filter (where status in ('missing','blocked','stale','conflict','unmeasured'))=0
  ) as full_depth_ready;$original$;
    raise exception 'expected undefined column in source-less integrity projection';
  exception when undefined_column then null;
  end;
end
$test$;
create temp view hv002_integrity
with (security_invoker = on) as
select
  count(distinct jurisdiction_key) as jurisdiction_count,
  count(*) as matrix_rows,
  count(distinct dimension_key) as dimension_count,
  count(*) filter (where applicability='unknown') as unknown_applicability_rows,
  count(*) filter (where status='unmeasured') as unmeasured_rows,
  count(*) filter (where status in ('blocked','stale','conflict')) as blocked_or_exception_rows,
  count(*) filter (where applicability='applicable' and status='complete') as applicable_complete_rows,
  count(*) filter (where applicability='not_applicable' and status='complete') as not_applicable_complete_rows,
  count(*) filter (where applicability='applicable' and status<>'complete') as applicable_incomplete_rows,
  (count(distinct jurisdiction_key)=291) as expected_jurisdiction_count,
  (count(distinct dimension_key)=32) as expected_dimension_count,
  (count(*)=291*32) as expected_matrix_size,
  (
    count(distinct jurisdiction_key)=291
    and count(distinct dimension_key)=32
    and count(*)=291*32
    and count(*) filter (where applicability='unknown')=0
    and count(*) filter (where status in ('missing','blocked','stale','conflict','unmeasured'))=0
  ) as full_depth_ready
from hv002_integrity_contract;
do $test$
begin
  if (select full_depth_ready from hv002_integrity) is distinct from true
     or (select matrix_rows from hv002_integrity) is distinct from 9312::bigint then
    raise exception 'complete matrix should satisfy original readiness predicates';
  end if;
  update hv002_integrity_contract set applicability='unknown',status='unmeasured'
    where jurisdiction_key='J1' and dimension_key='D1';
  if (select full_depth_ready from hv002_integrity) is distinct from false
     or (select unknown_applicability_rows from hv002_integrity) is distinct from 1::bigint
     or (select unmeasured_rows from hv002_integrity) is distinct from 1::bigint then
    raise exception 'unknown cell incorrectly certified';
  end if;
  update hv002_integrity_contract set applicability='applicable',status='stale'
    where jurisdiction_key='J1' and dimension_key='D1';
  if (select full_depth_ready from hv002_integrity) is distinct from false
     or (select blocked_or_exception_rows from hv002_integrity) is distinct from 1::bigint then
    raise exception 'stale cell incorrectly certified';
  end if;
  delete from hv002_integrity_contract where jurisdiction_key='J1' and dimension_key='D1';
  if (select full_depth_ready from hv002_integrity) is distinct from false
     or (select expected_matrix_size from hv002_integrity) is distinct from false then
    raise exception 'missing cell incorrectly certified';
  end if;
  truncate hv002_integrity_contract;
  if (select full_depth_ready from hv002_integrity) is distinct from false then
    raise exception 'empty matrix incorrectly certified';
  end if;
end
$test$;
\echo HV002_INTEGRITY_SOURCE=PASS
rollback;
