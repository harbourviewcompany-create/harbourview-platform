-- HV-002 isolated regression: target alias scope and unchanged match semantics.
-- Run ONLY in a disposable PostgreSQL database; never against production.
\set ON_ERROR_STOP on
begin;
create temporary table hv002_state (
  jurisdiction_key text, dimension_key text, contract_version text,
  evidence_count integer not null default 0,
  primary key (jurisdiction_key, dimension_key, contract_version)
);
create temporary table hv002_dimensions (dimension_key text, contract_version text,
  primary key (dimension_key, contract_version));
create temporary table hv002_depth (jurisdiction_key text primary key, evidence_count integer);
insert into hv002_state values
 ('CA','claims','2026-09-22.v1',0), ('US','claims','2026-09-22.v1',0),
 ('CA','claims','v2',91), ('CA','unmatched','2026-09-22.v1',92),
 ('XX','claims','2026-09-22.v1',93);
insert into hv002_dimensions values ('claims','2026-09-22.v1'), ('claims','v2');
insert into hv002_depth values ('CA',7), ('US',11);
do $test$
begin
  begin
    execute 'update hv002_state s set evidence_count = v.evidence_count
      from hv002_dimensions d join hv002_depth v on v.jurisdiction_key = s.jurisdiction_key
      where d.dimension_key = s.dimension_key and d.contract_version = s.contract_version
      and s.contract_version = ''2026-09-22.v1''';
    raise exception 'expected SQLSTATE 42P01';
  exception when undefined_table then
    null;
  end;
  if exists (select 1 from hv002_state where evidence_count in (7,11)) then
    raise exception 'failed update changed data';
  end if;
end
$test$;
-- Execute twice to check the same deterministic fixture result.
do $test$
begin
  for i in 1..2 loop
    update hv002_state s set evidence_count = v.evidence_count
      from hv002_dimensions d cross join hv002_depth v
      where v.jurisdiction_key = s.jurisdiction_key
        and d.dimension_key = s.dimension_key
        and d.contract_version = s.contract_version
        and s.contract_version = '2026-09-22.v1';
    if (select count(*) from hv002_state) <> 5 or exists (
      (select * from hv002_state except values
        ('CA','claims','2026-09-22.v1',7), ('US','claims','2026-09-22.v1',11),
        ('CA','claims','v2',91), ('CA','unmatched','2026-09-22.v1',92),
        ('XX','claims','2026-09-22.v1',93))
    ) then raise exception 'corrected update altered matching semantics'; end if;
  end loop;
end
$test$;
rollback;
\echo HV002_MATRIX_TARGET_SCOPE=PASS
