-- Final governed evaluator integrity, not factual completeness.
-- Read-only aggregate evidence; no jurisdiction identifiers or evidence rows.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='90s';
with registry as materialized (
 select dimension_key,contract_version from public.jurisdiction_data_depth_dimensions
), expected as materialized (
 select c.iso_alpha2 jurisdiction_key,r.dimension_key,r.contract_version
 from public.countries c cross join registry r
), evaluated as materialized (
 select jurisdiction_key,dimension_key,contract_version,applicability,evaluated_status
 from public.v_jurisdiction_data_depth_evaluator
), missing as (
 select jurisdiction_key,dimension_key,contract_version from expected
 except select jurisdiction_key,dimension_key,contract_version from evaluated
), unexpected as (
 select jurisdiction_key,dimension_key,contract_version from evaluated
 except select jurisdiction_key,dimension_key,contract_version from expected
), counts as (
 select
  (select count(*) from registry) dimensions,
  (select count(distinct contract_version) from registry) versions,
  (select count(*) from public.countries) jurisdictions,
  (select count(*) from expected) expected_cells,
  (select count(*) from evaluated) evaluated_cells,
  (select count(distinct (jurisdiction_key,dimension_key)) from evaluated) distinct_cells,
  (select count(*) from missing) missing_cells,
  (select count(*) from unexpected) unexpected_cells,
  (select count(*) from evaluated where applicability is null or evaluated_status is null
    or (applicability='unknown' and evaluated_status is distinct from 'unmeasured')) unsafe_cells,
  (select count(*) from pg_class c cross join lateral pg_options_to_table(c.reloptions) o
    where c.oid in ('public.v_jurisdiction_data_depth_evaluator'::regclass,
     'public.v_jurisdiction_data_depth_evaluator_ungated'::regclass)
    and o.option_name='security_invoker' and o.option_value::boolean) invoker_views
), decision as (
 select *, dimensions=32 and versions=1 and jurisdictions=291 and expected_cells=9312
  and evaluated_cells=expected_cells and distinct_cells=expected_cells
  and missing_cells=0 and unexpected_cells=0 and unsafe_cells=0 and invoker_views=2 as passed
 from counts
)
select 'HV002_FINAL_EVALUATOR_COUNTS=' || row_to_json(decision)::text from decision;
commit;
