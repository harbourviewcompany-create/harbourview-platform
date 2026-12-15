-- Disposable PostgreSQL only. Exact historical DDL/seed except fixture names and FK.
\set ON_ERROR_STOP on
\set VERBOSITY default
begin;
create temp table hv002_registry (
  dimension_key text not null,
  contract_version text not null default '2026-09-22.v1',
  source_kind text not null check (source_kind in ('table','view','derived','queue','schema_gap')),
  relation_name text,
  evidence_gate text not null,
  implementation_status text not null check (implementation_status in ('wired','partial','schema_gap')),
  notes text,
  primary key (dimension_key, contract_version)
);
do $test$
begin
  begin
    execute $original$insert into hv002_registry
(dimension_key,contract_version,source_kind,relation_name,evidence_gate,implementation_status,notes)
values
('identity','2026-09-22.v1','table','public.countries','Canonical jurisdiction exists with stable key and required identity fields.','wired',null),
('hierarchy','2026-09-22.v1','derived','public.countries','Parent/level must be explicit; no regex-only inference accepted as final authority.','partial','Existing country table does not yet persist a canonical parent key for every subnational jurisdiction.'),
('regulatory_status','2026-09-22.v1','table','public.regulatory_market_access_evidence','Current verified evidence with valid source snapshot and non-expired verification.','wired',null),
('regulatory_tier','2026-09-22.v1','table','public.countries + regulatory evidence','Tier must be supported by structured regulatory evidence; free-text/regex classification cannot complete the gate.','partial','Existing verified tier is present, but the full evidence-to-tier contract remains to be wired.'),
('source_registry','2026-09-22.v1','table','public.source_registry','Active authoritative source registered for jurisdiction.','wired',null),
('source_snapshot','2026-09-22.v1','table','public.source_snapshots','Successful snapshot tied to a registered source and jurisdiction.','wired',null),
('claims','2026-09-22.v1','table','public.regulatory_market_access_claims','Verified claim backed by qualifying evidence.','wired',null),
('pathways','2026-09-22.v1','table','public.regulatory_pathways','Verified pathway with legal basis and provenance.','wired',null),
('format_rules','2026-09-22.v1','table','public.pathway_format_rules','Verified product-format rule attached to a verified pathway.','wired',null),
('access_rules','2026-09-22.v1','schema_gap',null,'Structured eligibility, licensing and access requirements with authoritative evidence.','schema_gap','No dedicated jurisdiction-level access-rule relation was identified in the current contract wiring.'),
('commercial_activity','2026-09-22.v1','schema_gap',null,'Structured commercial activity status and authorized activities with evidence.','schema_gap','Requires dedicated structured evidence model.'),
('import','2026-09-22.v1','partial','public.regulatory_market_access_claims','Explicit import authorization/restriction claim with primary provenance.','partial','Existing claims can carry evidence but lack a dedicated import-rule contract.'),
('export','2026-09-22.v1','partial','public.regulatory_market_access_claims','Explicit export authorization/restriction claim with primary provenance.','partial','Existing claims can carry evidence but lack a dedicated export-rule contract.'),
('distribution','2026-09-22.v1','schema_gap',null,'Structured distribution channel and licensing rules with evidence.','schema_gap','Requires dedicated structured distribution model.'),
('testing','2026-09-22.v1','schema_gap',null,'Structured testing requirements, authority and applicability with evidence.','schema_gap','Requires dedicated structured testing model.'),
('packaging_labeling','2026-09-22.v1','schema_gap',null,'Structured packaging/labeling requirements with evidence and effective dates.','schema_gap','Requires dedicated structured packaging/labeling model.'),
('tax_fees','2026-09-22.v1','schema_gap',null,'Structured tax, fee and levy requirements with effective dates and source evidence.','schema_gap','Requires dedicated structured tax/fee model.'),
('regulator','2026-09-22.v1','partial','public.regulatory_pathways + public.source_registry','Named authority must be explicitly tied to jurisdiction and source provenance.','partial','Regulator information exists in pathways/sources but lacks a dedicated jurisdiction regulator registry.'),
('calendar','2026-09-22.v1','table','public.regulatory_calendar','Current/relevant event has source, effective/expected date and status.','wired',null),
('change_history','2026-09-22.v1','schema_gap',null,'Versioned before/after regulatory change with source snapshot and effective date.','schema_gap','Requires dedicated immutable change-event history.'),
('market_metrics','2026-09-22.v1','table','public.market_metrics','Metric has jurisdiction, period, definition and provenance.','wired',null),
('trade_flows','2026-09-22.v1','table','public.trade_flows','Trade observation has origin/destination, product category, period and verification.','wired',null),
('participants','2026-09-22.v1','schema_gap',null,'Verified market participant record tied to jurisdiction and source.','schema_gap','Existing operator/company data is not yet normalized into the full jurisdiction-depth contract.'),
('buyers','2026-09-22.v1','schema_gap',null,'Verified buyer/demand-side participant with jurisdiction and provenance.','schema_gap','Requires dedicated buyer evidence model.'),
('sellers','2026-09-22.v1','schema_gap',null,'Verified seller/supply-side participant with jurisdiction and provenance.','schema_gap','Requires dedicated seller evidence model.'),
('counterparties','2026-09-22.v1','schema_gap',null,'Verified counterparty relationship with role, jurisdiction and provenance.','schema_gap','Requires dedicated counterparty evidence model.'),
('relationships','2026-09-22.v1','schema_gap',null,'Verified relationship edge with evidence, date and confidence.','schema_gap','Requires dedicated relationship graph model.'),
('opportunities','2026-09-22.v1','partial','public.countries + intelligence/network data','Opportunity must derive only from evidence-complete inputs and preserve provenance.','partial','Existing opportunity fields are not sufficient as an evidence contract.'),
('signals','2026-09-22.v1','table','public.signals','Signal has source, jurisdiction, date and review/verification state.','wired',null),
('freshness','2026-09-22.v1','derived','public.source_snapshots + evidence tables','Latest qualifying verification must be within dimension freshness window.','partial','Freshness state is now tracked in the matrix but not every dimension has a dedicated verification timestamp.'),
('uncertainty','2026-09-22.v1','schema_gap',null,'Explicit confidence, conflict and unresolved uncertainty tied to evidence.','schema_gap','Requires dedicated depth uncertainty/conflict fields or normalized evidence state.'),
('research_queue','2026-09-22.v1','queue','public.jurisdiction_data_depth_tasks','Every incomplete cell has a deterministic research reason/task.','partial','Existing queue covers legacy dimensions; it must be expanded to all 32 contract dimensions.')
on conflict (dimension_key,contract_version) do update set
 source_kind=excluded.source_kind,
 relation_name=excluded.relation_name,
 evidence_gate=excluded.evidence_gate,
 implementation_status=excluded.implementation_status,
 notes=excluded.notes;$original$;
    raise exception 'expected invalid source_kind check violation';
  exception when check_violation then null;
  end;
  if exists(select 1 from hv002_registry) then
    raise exception 'failed registry seed changed rows';
  end if;
end
$test$;
insert into hv002_registry
(dimension_key,contract_version,source_kind,relation_name,evidence_gate,implementation_status,notes)
values
('identity','2026-09-22.v1','table','public.countries','Canonical jurisdiction exists with stable key and required identity fields.','wired',null),
('hierarchy','2026-09-22.v1','derived','public.countries','Parent/level must be explicit; no regex-only inference accepted as final authority.','partial','Existing country table does not yet persist a canonical parent key for every subnational jurisdiction.'),
('regulatory_status','2026-09-22.v1','table','public.regulatory_market_access_evidence','Current verified evidence with valid source snapshot and non-expired verification.','wired',null),
('regulatory_tier','2026-09-22.v1','table','public.countries + regulatory evidence','Tier must be supported by structured regulatory evidence; free-text/regex classification cannot complete the gate.','partial','Existing verified tier is present, but the full evidence-to-tier contract remains to be wired.'),
('source_registry','2026-09-22.v1','table','public.source_registry','Active authoritative source registered for jurisdiction.','wired',null),
('source_snapshot','2026-09-22.v1','table','public.source_snapshots','Successful snapshot tied to a registered source and jurisdiction.','wired',null),
('claims','2026-09-22.v1','table','public.regulatory_market_access_claims','Verified claim backed by qualifying evidence.','wired',null),
('pathways','2026-09-22.v1','table','public.regulatory_pathways','Verified pathway with legal basis and provenance.','wired',null),
('format_rules','2026-09-22.v1','table','public.pathway_format_rules','Verified product-format rule attached to a verified pathway.','wired',null),
('access_rules','2026-09-22.v1','schema_gap',null,'Structured eligibility, licensing and access requirements with authoritative evidence.','schema_gap','No dedicated jurisdiction-level access-rule relation was identified in the current contract wiring.'),
('commercial_activity','2026-09-22.v1','schema_gap',null,'Structured commercial activity status and authorized activities with evidence.','schema_gap','Requires dedicated structured evidence model.'),
('import','2026-09-22.v1','table','public.regulatory_market_access_claims','Explicit import authorization/restriction claim with primary provenance.','partial','Existing claims can carry evidence but lack a dedicated import-rule contract.'),
('export','2026-09-22.v1','table','public.regulatory_market_access_claims','Explicit export authorization/restriction claim with primary provenance.','partial','Existing claims can carry evidence but lack a dedicated export-rule contract.'),
('distribution','2026-09-22.v1','schema_gap',null,'Structured distribution channel and licensing rules with evidence.','schema_gap','Requires dedicated structured distribution model.'),
('testing','2026-09-22.v1','schema_gap',null,'Structured testing requirements, authority and applicability with evidence.','schema_gap','Requires dedicated structured testing model.'),
('packaging_labeling','2026-09-22.v1','schema_gap',null,'Structured packaging/labeling requirements with evidence and effective dates.','schema_gap','Requires dedicated structured packaging/labeling model.'),
('tax_fees','2026-09-22.v1','schema_gap',null,'Structured tax, fee and levy requirements with effective dates and source evidence.','schema_gap','Requires dedicated structured tax/fee model.'),
('regulator','2026-09-22.v1','derived','public.regulatory_pathways + public.source_registry','Named authority must be explicitly tied to jurisdiction and source provenance.','partial','Regulator information exists in pathways/sources but lacks a dedicated jurisdiction regulator registry.'),
('calendar','2026-09-22.v1','table','public.regulatory_calendar','Current/relevant event has source, effective/expected date and status.','wired',null),
('change_history','2026-09-22.v1','schema_gap',null,'Versioned before/after regulatory change with source snapshot and effective date.','schema_gap','Requires dedicated immutable change-event history.'),
('market_metrics','2026-09-22.v1','table','public.market_metrics','Metric has jurisdiction, period, definition and provenance.','wired',null),
('trade_flows','2026-09-22.v1','table','public.trade_flows','Trade observation has origin/destination, product category, period and verification.','wired',null),
('participants','2026-09-22.v1','schema_gap',null,'Verified market participant record tied to jurisdiction and source.','schema_gap','Existing operator/company data is not yet normalized into the full jurisdiction-depth contract.'),
('buyers','2026-09-22.v1','schema_gap',null,'Verified buyer/demand-side participant with jurisdiction and provenance.','schema_gap','Requires dedicated buyer evidence model.'),
('sellers','2026-09-22.v1','schema_gap',null,'Verified seller/supply-side participant with jurisdiction and provenance.','schema_gap','Requires dedicated seller evidence model.'),
('counterparties','2026-09-22.v1','schema_gap',null,'Verified counterparty relationship with role, jurisdiction and provenance.','schema_gap','Requires dedicated counterparty evidence model.'),
('relationships','2026-09-22.v1','schema_gap',null,'Verified relationship edge with evidence, date and confidence.','schema_gap','Requires dedicated relationship graph model.'),
('opportunities','2026-09-22.v1','derived','public.countries + intelligence/network data','Opportunity must derive only from evidence-complete inputs and preserve provenance.','partial','Existing opportunity fields are not sufficient as an evidence contract.'),
('signals','2026-09-22.v1','table','public.signals','Signal has source, jurisdiction, date and review/verification state.','wired',null),
('freshness','2026-09-22.v1','derived','public.source_snapshots + evidence tables','Latest qualifying verification must be within dimension freshness window.','partial','Freshness state is now tracked in the matrix but not every dimension has a dedicated verification timestamp.'),
('uncertainty','2026-09-22.v1','schema_gap',null,'Explicit confidence, conflict and unresolved uncertainty tied to evidence.','schema_gap','Requires dedicated depth uncertainty/conflict fields or normalized evidence state.'),
('research_queue','2026-09-22.v1','queue','public.jurisdiction_data_depth_tasks','Every incomplete cell has a deterministic research reason/task.','partial','Existing queue covers legacy dimensions; it must be expanded to all 32 contract dimensions.')
on conflict (dimension_key,contract_version) do update set
 source_kind=excluded.source_kind,
 relation_name=excluded.relation_name,
 evidence_gate=excluded.evidence_gate,
 implementation_status=excluded.implementation_status,
 notes=excluded.notes;
insert into hv002_registry
(dimension_key,contract_version,source_kind,relation_name,evidence_gate,implementation_status,notes)
values
('identity','2026-09-22.v1','table','public.countries','Canonical jurisdiction exists with stable key and required identity fields.','wired',null),
('hierarchy','2026-09-22.v1','derived','public.countries','Parent/level must be explicit; no regex-only inference accepted as final authority.','partial','Existing country table does not yet persist a canonical parent key for every subnational jurisdiction.'),
('regulatory_status','2026-09-22.v1','table','public.regulatory_market_access_evidence','Current verified evidence with valid source snapshot and non-expired verification.','wired',null),
('regulatory_tier','2026-09-22.v1','table','public.countries + regulatory evidence','Tier must be supported by structured regulatory evidence; free-text/regex classification cannot complete the gate.','partial','Existing verified tier is present, but the full evidence-to-tier contract remains to be wired.'),
('source_registry','2026-09-22.v1','table','public.source_registry','Active authoritative source registered for jurisdiction.','wired',null),
('source_snapshot','2026-09-22.v1','table','public.source_snapshots','Successful snapshot tied to a registered source and jurisdiction.','wired',null),
('claims','2026-09-22.v1','table','public.regulatory_market_access_claims','Verified claim backed by qualifying evidence.','wired',null),
('pathways','2026-09-22.v1','table','public.regulatory_pathways','Verified pathway with legal basis and provenance.','wired',null),
('format_rules','2026-09-22.v1','table','public.pathway_format_rules','Verified product-format rule attached to a verified pathway.','wired',null),
('access_rules','2026-09-22.v1','schema_gap',null,'Structured eligibility, licensing and access requirements with authoritative evidence.','schema_gap','No dedicated jurisdiction-level access-rule relation was identified in the current contract wiring.'),
('commercial_activity','2026-09-22.v1','schema_gap',null,'Structured commercial activity status and authorized activities with evidence.','schema_gap','Requires dedicated structured evidence model.'),
('import','2026-09-22.v1','table','public.regulatory_market_access_claims','Explicit import authorization/restriction claim with primary provenance.','partial','Existing claims can carry evidence but lack a dedicated import-rule contract.'),
('export','2026-09-22.v1','table','public.regulatory_market_access_claims','Explicit export authorization/restriction claim with primary provenance.','partial','Existing claims can carry evidence but lack a dedicated export-rule contract.'),
('distribution','2026-09-22.v1','schema_gap',null,'Structured distribution channel and licensing rules with evidence.','schema_gap','Requires dedicated structured distribution model.'),
('testing','2026-09-22.v1','schema_gap',null,'Structured testing requirements, authority and applicability with evidence.','schema_gap','Requires dedicated structured testing model.'),
('packaging_labeling','2026-09-22.v1','schema_gap',null,'Structured packaging/labeling requirements with evidence and effective dates.','schema_gap','Requires dedicated structured packaging/labeling model.'),
('tax_fees','2026-09-22.v1','schema_gap',null,'Structured tax, fee and levy requirements with effective dates and source evidence.','schema_gap','Requires dedicated structured tax/fee model.'),
('regulator','2026-09-22.v1','derived','public.regulatory_pathways + public.source_registry','Named authority must be explicitly tied to jurisdiction and source provenance.','partial','Regulator information exists in pathways/sources but lacks a dedicated jurisdiction regulator registry.'),
('calendar','2026-09-22.v1','table','public.regulatory_calendar','Current/relevant event has source, effective/expected date and status.','wired',null),
('change_history','2026-09-22.v1','schema_gap',null,'Versioned before/after regulatory change with source snapshot and effective date.','schema_gap','Requires dedicated immutable change-event history.'),
('market_metrics','2026-09-22.v1','table','public.market_metrics','Metric has jurisdiction, period, definition and provenance.','wired',null),
('trade_flows','2026-09-22.v1','table','public.trade_flows','Trade observation has origin/destination, product category, period and verification.','wired',null),
('participants','2026-09-22.v1','schema_gap',null,'Verified market participant record tied to jurisdiction and source.','schema_gap','Existing operator/company data is not yet normalized into the full jurisdiction-depth contract.'),
('buyers','2026-09-22.v1','schema_gap',null,'Verified buyer/demand-side participant with jurisdiction and provenance.','schema_gap','Requires dedicated buyer evidence model.'),
('sellers','2026-09-22.v1','schema_gap',null,'Verified seller/supply-side participant with jurisdiction and provenance.','schema_gap','Requires dedicated seller evidence model.'),
('counterparties','2026-09-22.v1','schema_gap',null,'Verified counterparty relationship with role, jurisdiction and provenance.','schema_gap','Requires dedicated counterparty evidence model.'),
('relationships','2026-09-22.v1','schema_gap',null,'Verified relationship edge with evidence, date and confidence.','schema_gap','Requires dedicated relationship graph model.'),
('opportunities','2026-09-22.v1','derived','public.countries + intelligence/network data','Opportunity must derive only from evidence-complete inputs and preserve provenance.','partial','Existing opportunity fields are not sufficient as an evidence contract.'),
('signals','2026-09-22.v1','table','public.signals','Signal has source, jurisdiction, date and review/verification state.','wired',null),
('freshness','2026-09-22.v1','derived','public.source_snapshots + evidence tables','Latest qualifying verification must be within dimension freshness window.','partial','Freshness state is now tracked in the matrix but not every dimension has a dedicated verification timestamp.'),
('uncertainty','2026-09-22.v1','schema_gap',null,'Explicit confidence, conflict and unresolved uncertainty tied to evidence.','schema_gap','Requires dedicated depth uncertainty/conflict fields or normalized evidence state.'),
('research_queue','2026-09-22.v1','queue','public.jurisdiction_data_depth_tasks','Every incomplete cell has a deterministic research reason/task.','partial','Existing queue covers legacy dimensions; it must be expanded to all 32 contract dimensions.')
on conflict (dimension_key,contract_version) do update set
 source_kind=excluded.source_kind,
 relation_name=excluded.relation_name,
 evidence_gate=excluded.evidence_gate,
 implementation_status=excluded.implementation_status,
 notes=excluded.notes;
do $test$
begin
  if (select count(*) from hv002_registry) <> 32 then raise exception 'registry row count mismatch'; end if;
  if (select count(*) from hv002_registry where dimension_key in ('import','export') and source_kind='table' and implementation_status='partial') <> 2 then
    raise exception 'single-relation mapping mismatch';
  end if;
  if (select count(*) from hv002_registry where dimension_key in ('regulator','opportunities') and source_kind='derived' and implementation_status='partial') <> 2 then
    raise exception 'multi-source mapping mismatch';
  end if;
  if (select count(*) from hv002_registry where implementation_status='wired') <> 11 then
    raise exception 'wired count changed';
  end if;
  begin
    update hv002_registry set source_kind='partial' where dimension_key='import';
    raise exception 'source_kind constraint weakened';
  exception when check_violation then null;
  end;
end
$test$;
rollback;
\echo HV002_SOURCE_REGISTRY_KIND=PASS

-- Independent next historical task seed regression; fixture names only.
\set VERBOSITY default
begin;
create temp table hv002_country_fixture (iso_alpha2 text primary key);
create temp table hv002_dimension_fixture (dimension_key text, contract_version text, required_for_regulatory_publication boolean, requires_primary_source boolean, primary key(dimension_key,contract_version));
create temp table hv002_state_fixture (jurisdiction_key text, dimension_key text, contract_version text, applicability text, status text, primary key(jurisdiction_key,dimension_key,contract_version));
create temp table hv002_task_fixture (jurisdiction_key text,dimension_key text,jurisdiction_level text not null check(jurisdiction_level in ('national','subnational')),status text not null check(status in ('open','in_progress','verified','blocked','not_applicable')),priority integer,evidence_required boolean,notes text,primary key(jurisdiction_key,dimension_key));
insert into hv002_country_fixture values ('CA'),('CA-ON'),('GB');
insert into hv002_dimension_fixture values ('claims','2026-09-22.v1',true,true),('signals','2026-09-22.v1',false,false),('claims','alternate',true,true);
insert into hv002_state_fixture values ('CA','claims','2026-09-22.v1','unknown','complete'),('CA-ON','claims','2026-09-22.v1','applicable','stale'),('CA-ON','signals','2026-09-22.v1','applicable','complete'),('GB','claims','alternate','applicable','complete');
do $test$
begin
  begin
    execute $original$insert into hv002_task_fixture
(jurisdiction_key,dimension_key,jurisdiction_level,status,priority,evidence_required,notes)
select
  s.jurisdiction_key,
  s.dimension_key,
  c.jurisdiction_level,
  case
    when s.applicability='unknown' then 'open'
    when s.status in ('missing','unmeasured','stale','blocked','conflict') then 'open'
    else 'verified'
  end,
  case when d.required_for_regulatory_publication then 100 else 50 end,
  d.requires_primary_source,
  case
    when s.applicability='unknown' then 'Applicability must be established from authoritative jurisdiction-specific evidence.'
    when s.status='stale' then 'Existing evidence has exceeded the dimension freshness window.'
    when s.status='conflict' then 'Conflicting evidence requires documented resolution.'
    when s.status='blocked' then 'Evidence requirement is blocked and requires research resolution.'
    when s.status in ('missing','unmeasured') then 'Structured evidence required; no completion inferred.'
    else 'Existing contract state verified.'
  end
from hv002_state_fixture s
join hv002_country_fixture c on c.iso_alpha2=s.jurisdiction_key
join hv002_dimension_fixture d on d.dimension_key=s.dimension_key and d.contract_version=s.contract_version
where s.contract_version='2026-09-22.v1'
on conflict do nothing;$original$;
    raise exception 'expected missing country column';
  exception when undefined_column then null;
  end;
  if exists(select 1 from hv002_task_fixture) then raise exception 'failed seed inserted rows'; end if;
end
$test$;
insert into hv002_task_fixture
(jurisdiction_key,dimension_key,jurisdiction_level,status,priority,evidence_required,notes)
select
  s.jurisdiction_key,
  s.dimension_key,
  case when c.iso_alpha2 ~ '^[A-Z]{2}$' then 'national' else 'subnational' end,
  case
    when s.applicability='unknown' then 'open'
    when s.status in ('missing','unmeasured','stale','blocked','conflict') then 'open'
    else 'verified'
  end,
  case when d.required_for_regulatory_publication then 100 else 50 end,
  d.requires_primary_source,
  case
    when s.applicability='unknown' then 'Applicability must be established from authoritative jurisdiction-specific evidence.'
    when s.status='stale' then 'Existing evidence has exceeded the dimension freshness window.'
    when s.status='conflict' then 'Conflicting evidence requires documented resolution.'
    when s.status='blocked' then 'Evidence requirement is blocked and requires research resolution.'
    when s.status in ('missing','unmeasured') then 'Structured evidence required; no completion inferred.'
    else 'Existing contract state verified.'
  end
from hv002_state_fixture s
join hv002_country_fixture c on c.iso_alpha2=s.jurisdiction_key
join hv002_dimension_fixture d on d.dimension_key=s.dimension_key and d.contract_version=s.contract_version
where s.contract_version='2026-09-22.v1'
on conflict do nothing;
insert into hv002_task_fixture
(jurisdiction_key,dimension_key,jurisdiction_level,status,priority,evidence_required,notes)
select
  s.jurisdiction_key,
  s.dimension_key,
  case when c.iso_alpha2 ~ '^[A-Z]{2}$' then 'national' else 'subnational' end,
  case
    when s.applicability='unknown' then 'open'
    when s.status in ('missing','unmeasured','stale','blocked','conflict') then 'open'
    else 'verified'
  end,
  case when d.required_for_regulatory_publication then 100 else 50 end,
  d.requires_primary_source,
  case
    when s.applicability='unknown' then 'Applicability must be established from authoritative jurisdiction-specific evidence.'
    when s.status='stale' then 'Existing evidence has exceeded the dimension freshness window.'
    when s.status='conflict' then 'Conflicting evidence requires documented resolution.'
    when s.status='blocked' then 'Evidence requirement is blocked and requires research resolution.'
    when s.status in ('missing','unmeasured') then 'Structured evidence required; no completion inferred.'
    else 'Existing contract state verified.'
  end
from hv002_state_fixture s
join hv002_country_fixture c on c.iso_alpha2=s.jurisdiction_key
join hv002_dimension_fixture d on d.dimension_key=s.dimension_key and d.contract_version=s.contract_version
where s.contract_version='2026-09-22.v1'
on conflict do nothing;
do $test$
begin
  if (select count(*) from hv002_task_fixture) <> 3 then raise exception 'task count or repeatability mismatch'; end if;
  if not exists(select 1 from hv002_task_fixture where jurisdiction_key='CA' and dimension_key='claims' and jurisdiction_level='national' and status='open' and priority=100 and evidence_required) then raise exception 'unknown applicability lost fail-closed status'; end if;
  if not exists(select 1 from hv002_task_fixture where jurisdiction_key='CA-ON' and dimension_key='claims' and jurisdiction_level='subnational' and status='open' and priority=100 and evidence_required) then raise exception 'subnational stale state mismatch'; end if;
  if not exists(select 1 from hv002_task_fixture where jurisdiction_key='CA-ON' and dimension_key='signals' and jurisdiction_level='subnational' and status='verified' and priority=50 and not evidence_required) then raise exception 'existing contract state mapping mismatch'; end if;
  if exists(select 1 from hv002_task_fixture where jurisdiction_key='GB') then raise exception 'alternate contract inserted'; end if;
end
$test$;
rollback;
\echo HV002_STRUCTURED_TASK_LEVEL=PASS

-- Historical evaluator projection contract. Only fixture relation names differ.
begin;
create temp table hv002_eval_country(iso_alpha2 text primary key,country_name text);
create temp table hv002_eval_dimension(dimension_key text,contract_version text,display_name text,layer text,required_for_regulatory_publication boolean,requires_primary_source boolean,freshness_days integer,primary key(dimension_key,contract_version));
create temp table hv002_eval_state(jurisdiction_key text,dimension_key text,contract_version text,applicability text,status text);
insert into hv002_eval_country values ('CA','Canada'),('CA-ON','Ontario');
insert into hv002_eval_dimension values ('claims','2026-09-22.v1','Claims','evidence',true,true,30);
insert into hv002_eval_state values ('CA','claims','2026-09-22.v1','unknown','unmeasured'),('CA-ON','claims','2026-09-22.v1','applicable','stale');
do $test$
begin
  begin
    execute $query$with base as (
        select s.*, c.country_name, c.jurisdiction_level,
         d.required_for_regulatory_publication, d.requires_primary_source, d.freshness_days
      from hv002_eval_state s join hv002_eval_country c on c.iso_alpha2=s.jurisdiction_key
      join hv002_eval_dimension d on d.dimension_key=s.dimension_key and d.contract_version=s.contract_version
    ) select b.display_name,b.layer from base b$query$;
    raise exception 'original evaluator unexpectedly accepted';
  exception when undefined_column then null;
  end;
  begin
    execute $query$with base as (
      select s.*,c.country_name,case when c.iso_alpha2 ~ '^[A-Z]{2}$' then 'national' else 'subnational' end as jurisdiction_level,
        d.required_for_regulatory_publication,d.requires_primary_source,d.freshness_days
      from hv002_eval_state s join hv002_eval_country c on c.iso_alpha2=s.jurisdiction_key
      join hv002_eval_dimension d on d.dimension_key=s.dimension_key and d.contract_version=s.contract_version
    ) select b.display_name,b.layer from base b$query$;
    raise exception 'missing metadata projection unexpectedly accepted';
  exception when undefined_column then null;
  end;
end
$test$;
create temp view hv002_eval_projection as
with base as (
  select s.*, c.country_name,
         case when c.iso_alpha2 ~ '^[A-Z]{2}$' then 'national' else 'subnational' end as jurisdiction_level,
         d.display_name, d.layer,
         d.required_for_regulatory_publication, d.requires_primary_source, d.freshness_days
  from hv002_eval_state s join hv002_eval_country c on c.iso_alpha2=s.jurisdiction_key
  join hv002_eval_dimension d on d.dimension_key=s.dimension_key and d.contract_version=s.contract_version
  where s.contract_version='2026-09-22.v1'
)
select b.jurisdiction_key,b.jurisdiction_level,b.display_name,b.layer,b.applicability,b.status,b.required_for_regulatory_publication,b.requires_primary_source,b.freshness_days from base b;
do $test$
begin
  if (select count(*) from hv002_eval_projection)<>2 or
     not exists(select 1 from hv002_eval_projection where jurisdiction_key='CA' and jurisdiction_level='national' and display_name='Claims' and layer='evidence' and applicability='unknown' and status='unmeasured' and required_for_regulatory_publication and requires_primary_source and freshness_days=30) or
     not exists(select 1 from hv002_eval_projection where jurisdiction_key='CA-ON' and jurisdiction_level='subnational' and status='stale')
  then raise exception 'evaluator projection changed state or metadata'; end if;
end
$test$;
rollback;
\echo HV002_EVALUATOR_PROJECTION=PASS

-- HV-002 regulator upsert: canonical conflict target requires a unique arbiter.
begin;
create temp table hv002_regulator_identity(
  id uuid primary key default gen_random_uuid(),
  jurisdiction_key text not null,
  regulator_name text not null,
  regulator_type text not null,
  authority_scope text not null,
  source_url text not null,
  source_snapshot_id uuid,
  effective_from date,
  effective_to date,
  verification_status text not null default 'unverified' check(verification_status in ('unverified','verified','superseded','conflict')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
do $test$
begin
  begin
    insert into hv002_regulator_identity(jurisdiction_key,regulator_name,regulator_type,authority_scope,source_url)
    values ('fixture','authority','type','scope','https://fixture.invalid')
    on conflict(jurisdiction_key,regulator_name) do update set authority_scope=excluded.authority_scope;
    raise exception 'original missing unique arbiter unexpectedly succeeded';
  exception when invalid_column_reference then null;
  end;
  if exists(select 1 from hv002_regulator_identity) then raise exception 'failed upsert persisted rows'; end if;
end
$test$;
create unique index hv002_regulator_fixture_identity_idx on hv002_regulator_identity(jurisdiction_key,regulator_name);
insert into hv002_regulator_identity(jurisdiction_key,regulator_name,regulator_type,authority_scope,source_url,source_snapshot_id,verification_status)
values ('fixture','authority','type','original','https://fixture.invalid/original','00000000-0000-4000-8000-000000000001','unverified');
do $test$
declare prior_id uuid; prior_created timestamptz;
begin
  select id,created_at into strict prior_id,prior_created from hv002_regulator_identity;
  insert into hv002_regulator_identity(jurisdiction_key,regulator_name,regulator_type,authority_scope,source_url,effective_from,verification_status,verified_at)
  values ('fixture','authority','type2','updated','https://fixture.invalid/updated','2026-01-01','verified','2026-01-02T00:00:00Z')
  on conflict (jurisdiction_key,regulator_name) do update set
    regulator_type=excluded.regulator_type,
    authority_scope=excluded.authority_scope,
    source_url=excluded.source_url,
    effective_from=excluded.effective_from,
    verification_status=excluded.verification_status,
    verified_at=excluded.verified_at,
    updated_at=now();
  if (select count(*) from hv002_regulator_identity)<>1
    or not exists(select 1 from hv002_regulator_identity where id=prior_id and created_at=prior_created and source_snapshot_id='00000000-0000-4000-8000-000000000001' and authority_scope='updated' and source_url='https://fixture.invalid/updated' and verification_status='verified')
  then raise exception 'upsert failed identity or lineage preservation'; end if;
  insert into hv002_regulator_identity(jurisdiction_key,regulator_name,regulator_type,authority_scope,source_url)
  values ('fixture-other','authority','type','scope','https://fixture.invalid');
  if (select count(*) from hv002_regulator_identity)<>2 then raise exception 'cross-jurisdiction identity collision'; end if;
  begin
    insert into hv002_regulator_identity(jurisdiction_key,regulator_name,regulator_type,authority_scope,source_url)
    values ('fixture','authority','type','scope','https://fixture.invalid');
    raise exception 'duplicate identity unexpectedly accepted';
  exception when unique_violation then null;
  end;
end
$test$;
rollback;
\echo HV002_REGULATOR_CONFLICT_ARBITER=PASS

-- Preserve two exact historical rule dimension/type combinations; no blanket
-- expansion, fabricated source snapshot or relaxed unrelated constraint.
begin;
create temp table hv002_rule_dimension(
  id uuid primary key default gen_random_uuid(),
  jurisdiction_key text not null,
  rule_dimension text not null constraint hv002_rule_dimension_check check(rule_dimension in ('access_rules','commercial_activity','import','export','distribution','testing','packaging_labeling','tax_fees')),
  rule_type text not null,
  rule_value jsonb not null,
  source_url text not null,
  source_snapshot_id uuid,
  effective_from date,
  verification_status text not null check(verification_status in ('unverified','verified','superseded','conflict'))
);
insert into hv002_rule_dimension(jurisdiction_key,rule_dimension,rule_type,rule_value,source_url,verification_status)
values ('fixture','import','fixture','{}','https://fixture.invalid','unverified');
do $test$
begin
  begin
    insert into hv002_rule_dimension(jurisdiction_key,rule_dimension,rule_type,rule_value,source_url,verification_status)
    values ('fixture','regulator','authority_established','{}','https://fixture.invalid','verified');
    raise exception 'original rule dimension check unexpectedly accepted';
  exception when check_violation then null;
  end;
end
$test$;
alter table hv002_rule_dimension
  drop constraint hv002_rule_dimension_check,
  add constraint hv002_rule_dimension_check check (
    rule_dimension in ('access_rules','commercial_activity','import','export','distribution','testing','packaging_labeling','tax_fees')
    or (rule_dimension='regulator' and rule_type='authority_established')
    or (rule_dimension='calendar' and rule_type='current_rules_effective')
  );
do $test$
declare existing_id uuid;
begin
  select id into strict existing_id from hv002_rule_dimension;
  insert into hv002_rule_dimension(jurisdiction_key,rule_dimension,rule_type,rule_value,source_url,effective_from,verification_status)
  values ('fixture','regulator','authority_established','{"authority":"fixture"}','https://fixture.invalid/authority','2026-01-01','verified'),
         ('fixture','calendar','current_rules_effective','{"effective_date":"2026-01-02"}','https://fixture.invalid/calendar','2026-01-02','verified');
  if (select count(*) from hv002_rule_dimension)<>3
    or not exists(select 1 from hv002_rule_dimension where id=existing_id and rule_dimension='import' and verification_status='unverified')
    or (select count(*) from hv002_rule_dimension where source_snapshot_id is null)<>3
  then raise exception 'historical rule preservation or evidence lineage mismatch'; end if;
  begin
    insert into hv002_rule_dimension(jurisdiction_key,rule_dimension,rule_type,rule_value,source_url,verification_status)
    values ('fixture','calendar','unrelated','{}','https://fixture.invalid','verified');
    raise exception 'arbitrary calendar rule accepted';
  exception when check_violation then null;
  end;
  begin
    insert into hv002_rule_dimension(jurisdiction_key,rule_dimension,rule_type,rule_value,source_url,verification_status)
    values ('fixture','regulator','authority_established','{}','https://fixture.invalid','fabricated');
    raise exception 'invalid verification state accepted';
  exception when check_violation then null;
  end;
  begin
    insert into hv002_rule_dimension(jurisdiction_key,rule_dimension,rule_type,rule_value,source_url,verification_status)
    values ('fixture','unknown','authority_established','{}','https://fixture.invalid','verified');
    raise exception 'unknown dimension accepted';
  exception when check_violation then null;
  end;
end
$test$;
rollback;
\echo HV002_RULE_DIMENSION_CONTRACT=PASS

-- Historical hardening 001: PostgreSQL requires ALTER TABLE for constraint DDL.
-- Verify all six exact syntax corrections and transactional replacement guards.
begin;
create schema hv002_provenance_fixture;
create table hv002_provenance_fixture.jurisdiction_regulatory_rules(id integer primary key,verification_status text not null,source_url text,source_snapshot_id uuid,verified_at timestamptz,effective_at timestamptz,constraint jurisdiction_regulatory_rules_verified_provenance_ck check(verification_status<>'verified' or source_snapshot_id is not null));
create table hv002_provenance_fixture.jurisdiction_regulators(id integer primary key,verification_status text not null,source_url text,source_snapshot_id uuid,verified_at timestamptz,effective_at timestamptz,constraint jurisdiction_regulators_verified_provenance_ck check(verification_status<>'verified' or source_snapshot_id is not null));
create table hv002_provenance_fixture.jurisdiction_regulatory_changes(id integer primary key,verification_status text not null,source_url text,source_snapshot_id uuid,verified_at timestamptz,effective_at timestamptz,constraint jurisdiction_regulatory_changes_verified_provenance_ck check(verification_status<>'verified' or source_snapshot_id is not null));
create table hv002_provenance_fixture.jurisdiction_market_participants(id integer primary key,verification_status text not null,source_url text,source_snapshot_id uuid,verified_at timestamptz,effective_at timestamptz,constraint jurisdiction_market_participants_verified_provenance_ck check(verification_status<>'verified' or source_snapshot_id is not null));
create table hv002_provenance_fixture.jurisdiction_relationships(id integer primary key,verification_status text not null,source_url text,source_snapshot_id uuid,verified_at timestamptz,effective_at timestamptz,constraint jurisdiction_relationships_verified_provenance_ck check(verification_status<>'verified' or source_snapshot_id is not null));
create table hv002_provenance_fixture.jurisdiction_opportunities(id integer primary key,verification_status text not null,source_url text,source_snapshot_id uuid,verified_at timestamptz,effective_at timestamptz,constraint jurisdiction_opportunities_verified_provenance_ck check(verification_status<>'verified' or source_snapshot_id is not null));
do $test$
begin
  begin
    execute 'drop constraint if exists jurisdiction_regulatory_rules_verified_provenance_ck on hv002_provenance_fixture.jurisdiction_regulatory_rules';
    raise exception 'invalid original syntax unexpectedly accepted';
  exception when syntax_error then null;
  end;
end
$test$;
do $$
begin
  execute 'alter table hv002_provenance_fixture.jurisdiction_regulatory_rules drop constraint if exists jurisdiction_regulatory_rules_verified_provenance_ck';
  execute 'alter table hv002_provenance_fixture.jurisdiction_regulators drop constraint if exists jurisdiction_regulators_verified_provenance_ck';
  execute 'alter table hv002_provenance_fixture.jurisdiction_regulatory_changes drop constraint if exists jurisdiction_regulatory_changes_verified_provenance_ck';
  execute 'alter table hv002_provenance_fixture.jurisdiction_market_participants drop constraint if exists jurisdiction_market_participants_verified_provenance_ck';
  execute 'alter table hv002_provenance_fixture.jurisdiction_relationships drop constraint if exists jurisdiction_relationships_verified_provenance_ck';
  execute 'alter table hv002_provenance_fixture.jurisdiction_opportunities drop constraint if exists jurisdiction_opportunities_verified_provenance_ck';
end $$;
create or replace function hv002_provenance_fixture.enforce_verified_evidence_provenance()
returns trigger
language plpgsql
set search_path = pg_catalog, hv002_provenance_fixture
as $$
begin
  if new.verification_status = 'verified' then
    if new.source_url is null or new.source_url !~ '^https://' then
      raise exception 'verified evidence requires an HTTPS source_url';
    end if;
    if new.source_snapshot_id is null then
      raise exception 'verified evidence requires source_snapshot_id';
    end if;
    if new.verified_at is null then
      raise exception 'verified evidence requires verified_at';
    end if;
    if tg_table_name = 'jurisdiction_regulatory_changes' and new.effective_at is null then
      raise exception 'verified regulatory changes require effective_at';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function hv002_provenance_fixture.enforce_verified_evidence_provenance() from public, anon, authenticated;
grant execute on function hv002_provenance_fixture.enforce_verified_evidence_provenance() to service_role;

drop trigger if exists jurisdiction_regulatory_rules_verified_provenance_trg on hv002_provenance_fixture.jurisdiction_regulatory_rules;
create trigger jurisdiction_regulatory_rules_verified_provenance_trg
before insert or update on hv002_provenance_fixture.jurisdiction_regulatory_rules
for each row execute function hv002_provenance_fixture.enforce_verified_evidence_provenance();

drop trigger if exists jurisdiction_regulators_verified_provenance_trg on hv002_provenance_fixture.jurisdiction_regulators;
create trigger jurisdiction_regulators_verified_provenance_trg
before insert or update on hv002_provenance_fixture.jurisdiction_regulators
for each row execute function hv002_provenance_fixture.enforce_verified_evidence_provenance();

drop trigger if exists jurisdiction_market_participants_verified_provenance_trg on hv002_provenance_fixture.jurisdiction_market_participants;
create trigger jurisdiction_market_participants_verified_provenance_trg
before insert or update on hv002_provenance_fixture.jurisdiction_market_participants
for each row execute function hv002_provenance_fixture.enforce_verified_evidence_provenance();

drop trigger if exists jurisdiction_relationships_verified_provenance_trg on hv002_provenance_fixture.jurisdiction_relationships;
create trigger jurisdiction_relationships_verified_provenance_trg
before insert or update on hv002_provenance_fixture.jurisdiction_relationships
for each row execute function hv002_provenance_fixture.enforce_verified_evidence_provenance();

drop trigger if exists jurisdiction_opportunities_verified_provenance_trg on hv002_provenance_fixture.jurisdiction_opportunities;
create trigger jurisdiction_opportunities_verified_provenance_trg
before insert or update on hv002_provenance_fixture.jurisdiction_opportunities
for each row execute function hv002_provenance_fixture.enforce_verified_evidence_provenance();

-- Regulatory changes also require an explicit effective date when verified.
drop trigger if exists jurisdiction_regulatory_changes_verified_provenance_trg on hv002_provenance_fixture.jurisdiction_regulatory_changes;
create trigger jurisdiction_regulatory_changes_verified_provenance_trg
before insert or update on hv002_provenance_fixture.jurisdiction_regulatory_changes
for each row execute function hv002_provenance_fixture.enforce_verified_evidence_provenance();


do $test$
declare table_name text;
begin
  foreach table_name in array array['jurisdiction_regulatory_rules','jurisdiction_regulators','jurisdiction_regulatory_changes','jurisdiction_market_participants','jurisdiction_relationships','jurisdiction_opportunities'] loop
    if exists(select 1 from pg_constraint c join pg_class t on t.oid=c.conrelid join pg_namespace n on n.oid=t.relnamespace where n.nspname='hv002_provenance_fixture' and t.relname=table_name and c.conname=table_name||'_verified_provenance_ck')
    then raise exception 'obsolete constraint retained'; end if;
    if (select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='hv002_provenance_fixture' and c.relname=table_name and not t.tgisinternal and t.tgenabled='O')<>1 then raise exception 'replacement trigger missing'; end if;
    begin
      execute format('insert into hv002_provenance_fixture.%I(id,verification_status,source_url,verified_at) values(1,''verified'',''https://fixture.invalid'',now())',table_name);
      raise exception using errcode='HV001',message='missing snapshot unexpectedly accepted';
    exception when raise_exception then
      if sqlerrm<>'verified evidence requires source_snapshot_id' then raise; end if;
    end;
    execute format('insert into hv002_provenance_fixture.%I(id,verification_status,source_url,source_snapshot_id,verified_at,effective_at) values(2,''verified'',''https://fixture.invalid'',''00000000-0000-4000-8000-000000000001'',now(),now())',table_name);
  end loop;
  if has_function_privilege('anon','hv002_provenance_fixture.enforce_verified_evidence_provenance()','execute') or has_function_privilege('authenticated','hv002_provenance_fixture.enforce_verified_evidence_provenance()','execute') then raise exception 'trigger execute exposed'; end if;
end
$test$;
rollback;
\echo HV002_PROVENANCE_DDL_TRANSITION=PASS

-- Hardening 007 must use the existing governed evaluator, not a new alias
-- or fabricated production evidence. All rows below are synthetic test data.
begin;
create schema hv002_lineage_fixture;
create table hv002_lineage_fixture.cells(jurisdiction_key text,dimension_key text,applicability text,evaluated_status text,primary key(jurisdiction_key,dimension_key));
create view hv002_lineage_fixture.v_jurisdiction_data_depth_evaluator with(security_invoker=on) as select * from hv002_lineage_fixture.cells;
create table hv002_lineage_fixture.jurisdiction_hierarchy(jurisdiction_key text primary key,jurisdiction_level text not null);
do $test$
begin
  begin
    execute $original$create or replace function hv002_lineage_fixture.assert_full_depth_291x32()
returns table (
  jurisdiction_count bigint,
  dimension_count bigint,
  matrix_rows bigint,
  unknown_applicability bigint,
  unresolved_cells bigint,
  unknown_hierarchy bigint,
  gate_pass boolean
)
language sql stable security definer set search_path=hv002_lineage_fixture as $$
  with x as (select * from hv002_lineage_fixture.jurisdiction_data_depth_evaluator)
  select
    count(distinct jurisdiction_key)::bigint,
    count(distinct dimension_key)::bigint,
    count(*)::bigint,
    count(*) filter(where applicability='unknown')::bigint,
    count(*) filter(where evaluated_status in ('missing','blocked','stale','conflict','unmeasured'))::bigint,
    (select count(*) from hv002_lineage_fixture.jurisdiction_hierarchy where jurisdiction_level='unknown')::bigint,
    (
      count(distinct jurisdiction_key)=291
      and count(distinct dimension_key)=32
      and count(*)=291*32
      and count(*) filter(where applicability='unknown')=0
      and count(*) filter(where evaluated_status in ('missing','blocked','stale','conflict','unmeasured'))=0
      and (select count(*) from hv002_lineage_fixture.jurisdiction_hierarchy where jurisdiction_level='unknown')=0
    )
  from x;
$$;$original$;
    raise exception 'original incorrect relation unexpectedly resolved';
  exception when undefined_table then null;
  end;
end
$test$;
create or replace function hv002_lineage_fixture.assert_full_depth_291x32()
returns table (
  jurisdiction_count bigint,
  dimension_count bigint,
  matrix_rows bigint,
  unknown_applicability bigint,
  unresolved_cells bigint,
  unknown_hierarchy bigint,
  gate_pass boolean
)
language sql stable security definer set search_path=hv002_lineage_fixture as $$
  with x as (select * from hv002_lineage_fixture.v_jurisdiction_data_depth_evaluator)
  select
    count(distinct jurisdiction_key)::bigint,
    count(distinct dimension_key)::bigint,
    count(*)::bigint,
    count(*) filter(where applicability='unknown')::bigint,
    count(*) filter(where evaluated_status in ('missing','blocked','stale','conflict','unmeasured'))::bigint,
    (select count(*) from hv002_lineage_fixture.jurisdiction_hierarchy where jurisdiction_level='unknown')::bigint,
    (
      count(distinct jurisdiction_key)=291
      and count(distinct dimension_key)=32
      and count(*)=291*32
      and count(*) filter(where applicability='unknown')=0
      and count(*) filter(where evaluated_status in ('missing','blocked','stale','conflict','unmeasured'))=0
      and (select count(*) from hv002_lineage_fixture.jurisdiction_hierarchy where jurisdiction_level='unknown')=0
    )
  from x;
$$;

revoke all on function hv002_lineage_fixture.assert_full_depth_291x32() from public,anon,authenticated;
grant execute on function hv002_lineage_fixture.assert_full_depth_291x32() to service_role;
do $test$
begin
  if (select gate_pass from hv002_lineage_fixture.assert_full_depth_291x32()) is distinct from false then raise exception 'empty matrix passed'; end if;
  insert into hv002_lineage_fixture.cells select 'fixture-'||j,'dimension-'||d,'applicable','complete' from generate_series(1,291) j cross join generate_series(1,32) d;
  insert into hv002_lineage_fixture.jurisdiction_hierarchy select 'fixture-'||j,'national' from generate_series(1,291) j;
  if not exists(select 1 from hv002_lineage_fixture.assert_full_depth_291x32() where gate_pass and matrix_rows=9312 and jurisdiction_count=291 and dimension_count=32) then raise exception 'complete synthetic matrix did not pass'; end if;
  update hv002_lineage_fixture.cells set applicability='unknown' where jurisdiction_key='fixture-1' and dimension_key='dimension-1';
  if not exists(select 1 from hv002_lineage_fixture.assert_full_depth_291x32() where not gate_pass and unknown_applicability=1) then raise exception 'unknown applicability passed'; end if;
  update hv002_lineage_fixture.cells set applicability='applicable',evaluated_status='blocked' where jurisdiction_key='fixture-1' and dimension_key='dimension-1';
  if not exists(select 1 from hv002_lineage_fixture.assert_full_depth_291x32() where not gate_pass and unresolved_cells=1) then raise exception 'blocked evidence passed'; end if;
  update hv002_lineage_fixture.cells set evaluated_status='complete';
  update hv002_lineage_fixture.jurisdiction_hierarchy set jurisdiction_level='unknown' where jurisdiction_key='fixture-1';
  if not exists(select 1 from hv002_lineage_fixture.assert_full_depth_291x32() where not gate_pass and unknown_hierarchy=1) then raise exception 'unknown hierarchy passed'; end if;
  if has_function_privilege('anon','hv002_lineage_fixture.assert_full_depth_291x32()','execute') or has_function_privilege('authenticated','hv002_lineage_fixture.assert_full_depth_291x32()','execute') or not has_function_privilege('service_role','hv002_lineage_fixture.assert_full_depth_291x32()','execute') then raise exception 'certification function privilege mismatch'; end if;
end
$test$;
rollback;
\echo HV002_LINEAGE_CERTIFICATION_VIEW=PASS

-- Verify historical unique-slug contract without changing global uniqueness.
begin;
create temp table hv002_pathway(id uuid primary key default gen_random_uuid(),country_id uuid not null,iso_alpha2 text not null,slug text not null unique,summary text,source_urls text[],last_verified_at timestamptz,qualifying_conditions text[]);
do $test$
begin
  begin
    insert into hv002_pathway(country_id,iso_alpha2,slug) values('00000000-0000-4000-8000-000000000001','LT','fixture')
    on conflict(country_id,slug) do update set summary=excluded.summary;
    raise exception 'original composite target unexpectedly accepted';
  exception when invalid_column_reference then null;
  end;
end
$test$;
insert into hv002_pathway(country_id,iso_alpha2,slug,summary) values('00000000-0000-4000-8000-000000000001','LT','fixture','original');
do $test$
declare prior_id uuid;
begin
  select id into strict prior_id from hv002_pathway;
  insert into hv002_pathway(country_id,iso_alpha2,slug,summary) values('00000000-0000-4000-8000-000000000001','LT','fixture','updated')
  on conflict(slug) do update set summary=excluded.summary
  where hv002_pathway.country_id=excluded.country_id and hv002_pathway.iso_alpha2=excluded.iso_alpha2;
  if not exists(select 1 from hv002_pathway where id=prior_id and summary='updated') then raise exception 'identity or upsert failed'; end if;
  insert into hv002_pathway(country_id,iso_alpha2,slug,summary) values('00000000-0000-4000-8000-000000000002','OTHER','fixture','wrong')
  on conflict(slug) do update set summary=excluded.summary
  where hv002_pathway.country_id=excluded.country_id and hv002_pathway.iso_alpha2=excluded.iso_alpha2;
  if not exists(select 1 from hv002_pathway where id=prior_id and summary='updated' and iso_alpha2='LT') or (select count(*) from hv002_pathway)<>1 then raise exception 'cross-country collision changed identity'; end if;
end
$test$;
rollback;
\echo HV002_PATHWAY_SLUG_CONTRACT=PASS

-- Verify canonical country identity under reconstructed UUIDs.
begin;
create temp table hv002_country_identity(id uuid primary key,iso_alpha2 text not null unique);
create temp table hv002_country_pathways(id uuid primary key default gen_random_uuid(),country_id uuid not null references hv002_country_identity(id),iso_alpha2 text not null,slug text not null unique);
insert into hv002_country_identity values ('00000000-0000-4000-8000-000000000001','LV'),('00000000-0000-4000-8000-000000000002','MC');
do $test$
begin
  begin
    insert into hv002_country_pathways(country_id,iso_alpha2,slug) values ('a4e3067f-de8f-40a8-9633-24271c893c51','LV','fixture-lv');
    raise exception 'original foreign key unexpectedly succeeded';
  exception when foreign_key_violation then null;
  end;
  insert into hv002_country_pathways(country_id,iso_alpha2,slug) select (select id from hv002_country_identity where iso_alpha2='LV'),'LV','fixture-lv';
  insert into hv002_country_pathways(country_id,iso_alpha2,slug) select (select id from hv002_country_identity where iso_alpha2='MC'),'MC','fixture-mc';
  if (select count(*) from hv002_country_pathways p join hv002_country_identity c on c.id=p.country_id and c.iso_alpha2=p.iso_alpha2)<>2 then raise exception 'country identity mismatch'; end if;
  begin
    insert into hv002_country_pathways(country_id,iso_alpha2,slug) select (select id from hv002_country_identity where iso_alpha2='ZZ'),'ZZ','fixture-missing';
    raise exception 'missing country accepted';
  exception when not_null_violation then null;
  end;
  if not exists(select 1 from hv002_country_pathways p where p.slug='fixture-lv' and (p.country_id is distinct from (select id from hv002_country_identity where iso_alpha2='MC') or p.iso_alpha2 is distinct from 'MC')) then raise exception 'cross-country guard failed'; end if;
  if (select count(*) from hv002_country_pathways)<>2 then raise exception 'failed operation changed fixture'; end if;
end
$test$;
rollback;
\echo HV002_COUNTRY_IDENTITY_CONTRACT=PASS

-- Native reproduction of historical partial uniqueness with scoped evidence
-- supersession. Every prior row and linked claim remains present.
begin;
create temp table hv002_direct_evidence(evidence_key text primary key,jurisdiction_iso2 text not null,parent_iso2 text,active boolean not null,rationale text not null);
create unique index hv002_one_active_direct on hv002_direct_evidence(jurisdiction_iso2) where active=true and parent_iso2 is null;
create temp table hv002_direct_claim(claim_key text primary key,evidence_key text references hv002_direct_evidence(evidence_key));
insert into hv002_direct_evidence values
 ('old-ne','NE',null,true,'old NE'),('old-pw','PW',null,true,'old PW'),('old-sb','SB',null,true,'old SB'),('old-st','ST',null,true,'old ST'),
 ('unrelated','ZZ',null,true,'unrelated'),('inherited','NE','ZZ',true,'inherited');
insert into hv002_direct_claim values ('old-claim','old-ne');
do $test$
begin
  begin
    insert into hv002_direct_evidence values('primary-evidence-ne-cannabis-law','NE',null,true,'new NE');
    raise exception 'original competing active authority unexpectedly accepted';
  exception when unique_violation then null;
  end;
  if (select count(*) from hv002_direct_evidence)<>6 then raise exception 'failed insert altered fixture'; end if;
end
$test$;
-- HV002 replay-only: retain all historical evidence rows and the one-active-direct
-- unique index. The new primary tranche supersedes only prior direct authority
-- for its four explicitly named jurisdictions, in the same transaction.
do $hv002_direct$
begin
  if exists (
    select 1 from hv002_direct_evidence e
    join (values
      ('NE','primary-evidence-ne-cannabis-law'),
      ('PW','primary-evidence-pw-marijuana-enforcement'),
      ('SB','primary-evidence-sb-dangerous-drugs-act'),
      ('ST','primary-evidence-st-cannabis-schedule')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso or e.parent_iso2 is not null
  ) then
    raise exception 'HV002 existing primary evidence key has mismatched identity';
  end if;
end
$hv002_direct$;

update hv002_direct_evidence e
set active=false
from (values
  ('NE','primary-evidence-ne-cannabis-law'),
  ('PW','primary-evidence-pw-marijuana-enforcement'),
  ('SB','primary-evidence-sb-dangerous-drugs-act'),
  ('ST','primary-evidence-st-cannabis-schedule')
) as incoming(iso,evidence_key)
where e.jurisdiction_iso2=incoming.iso and e.parent_iso2 is null
  and e.active=true and e.evidence_key<>incoming.evidence_key;


insert into hv002_direct_evidence values
 ('primary-evidence-ne-cannabis-law','NE',null,true,'new NE'),
 ('primary-evidence-pw-marijuana-enforcement','PW',null,true,'new PW'),
 ('primary-evidence-sb-dangerous-drugs-act','SB',null,true,'new SB'),
 ('primary-evidence-st-cannabis-schedule','ST',null,true,'new ST')
on conflict(evidence_key) do update set active=true,rationale=excluded.rationale;
-- Idempotency: the exact same transition must not deactivate its own new keys.
-- HV002 replay-only: retain all historical evidence rows and the one-active-direct
-- unique index. The new primary tranche supersedes only prior direct authority
-- for its four explicitly named jurisdictions, in the same transaction.
do $hv002_direct$
begin
  if exists (
    select 1 from hv002_direct_evidence e
    join (values
      ('NE','primary-evidence-ne-cannabis-law'),
      ('PW','primary-evidence-pw-marijuana-enforcement'),
      ('SB','primary-evidence-sb-dangerous-drugs-act'),
      ('ST','primary-evidence-st-cannabis-schedule')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso or e.parent_iso2 is not null
  ) then
    raise exception 'HV002 existing primary evidence key has mismatched identity';
  end if;
end
$hv002_direct$;

update hv002_direct_evidence e
set active=false
from (values
  ('NE','primary-evidence-ne-cannabis-law'),
  ('PW','primary-evidence-pw-marijuana-enforcement'),
  ('SB','primary-evidence-sb-dangerous-drugs-act'),
  ('ST','primary-evidence-st-cannabis-schedule')
) as incoming(iso,evidence_key)
where e.jurisdiction_iso2=incoming.iso and e.parent_iso2 is null
  and e.active=true and e.evidence_key<>incoming.evidence_key;


do $test$
begin
  if (select count(*) from hv002_direct_evidence)<>10
     or (select count(*) from hv002_direct_evidence where evidence_key like 'old-%' and not active)<>4
     or (select count(*) from hv002_direct_evidence where evidence_key like 'primary-evidence-%' and active)<>4
     or (select count(*) from hv002_direct_evidence where evidence_key in ('unrelated','inherited') and active)<>2
     or not exists(select 1 from hv002_direct_claim c join hv002_direct_evidence e using(evidence_key) where c.claim_key='old-claim' and e.rationale='old NE')
  then raise exception 'scoped supersession failed to preserve authority history'; end if;
  begin
    insert into hv002_direct_evidence values('other-ne','NE',null,true,'other');
    raise exception 'unique direct-authority protection weakened';
  exception when unique_violation then null;
  end;
  begin
    update hv002_direct_evidence set active=false where evidence_key='primary-evidence-ne-cannabis-law';
    insert into hv002_direct_evidence values('rollback-probe','NE',null,true,'probe');
    raise exception 'intentional rollback probe';
  exception when raise_exception then
    if sqlerrm<>'intentional rollback probe' then raise; end if;
  end;
  if not exists(select 1 from hv002_direct_evidence where evidence_key='primary-evidence-ne-cannabis-law' and active)
     or exists(select 1 from hv002_direct_evidence where evidence_key='rollback-probe')
  then raise exception 'atomic supersession rollback failed'; end if;
end
$test$;
rollback;
\echo HV002_DIRECT_EVIDENCE_SUPERSESSION=PASS

-- Actual historical registry SQL under the earlier v1 default.
begin;
create temp table hv002_v2_dimensions (
  dimension_key text primary key,
  display_name text not null,
  layer text not null,
  description text not null,
  required_for_regulatory_publication boolean not null default false,
  requires_primary_source boolean not null default false,
  freshness_days integer,
  sort_order integer not null,
  contract_version text not null default '2026-09-22.v1',
  created_at timestamptz not null default now(),
  constraint jurisdiction_data_depth_dimensions_freshness_nonnegative
    check (freshness_days is null or freshness_days >= 0)
);

insert into hv002_v2_dimensions
  (dimension_key, display_name, layer, description, required_for_regulatory_publication, requires_primary_source, freshness_days, sort_order)
values
('identity','Identity','foundation','Canonical jurisdiction identity and stable key.',false,false,null,10),
('hierarchy','Jurisdiction hierarchy','foundation','Parent, child, level and hierarchy integrity.',false,false,null,20),
('regulatory_status','Regulatory status','regulatory','Current legal/regulatory status.',true,true,30,30),
('regulatory_tier','Regulatory tier','regulatory','Commercial market-access tier backed by evidence.',true,true,30,40),
('source_registry','Primary-source registry','evidence','Authoritative source registration.',true,true,90,50),
('source_snapshot','Primary-source snapshot','evidence','Successful immutable source capture with provenance.',true,true,30,60),
('claims','Claim-level evidence','evidence','Atomic regulatory claims with evidence linkage.',true,true,30,70),
('pathways','Licensing pathways','regulatory','Commercial/medical/licensing pathways and requirements.',true,true,30,80),
('format_rules','Product/form-factor rules','regulatory','Product classes and format-specific rules.',true,true,30,90),
('access_rules','Possession/access rules','regulatory','Possession, patient/consumer access and eligibility.',true,true,30,100),
('commercial_activity','Commercial activity rules','regulatory','Allowed commercial activities and constraints.',true,true,30,110),
('import','Import rules','trade','Import permissions, licences and restrictions.',true,true,30,120),
('export','Export rules','trade','Export permissions, licences and restrictions.',true,true,30,130),
('distribution','Distribution rules','trade','Distribution/wholesale channel requirements.',true,true,30,140),
('testing','Testing requirements','compliance','Testing and laboratory requirements.',true,true,60,150),
('packaging_labeling','Packaging/labeling','compliance','Packaging, labeling and disclosure requirements.',true,true,60,160),
('tax_fees','Taxation/fees','commercial','Taxes, duties, licence and application fees.',true,true,60,170),
('regulator','Regulator/contact authority','governance','Responsible authority and authoritative contact surface.',true,true,90,180),
('calendar','Regulatory calendar','regulatory','Known effective dates, deadlines and pending changes.',true,true,14,190),
('change_history','Regulatory change history','history','Historical regulatory changes with source/effective dates.',false,true,30,200),
('market_metrics','Market metrics','commercial','Structured market-size, sales and other metrics with periods.',false,false,30,210),
('trade_flows','Trade flows','commercial','Structured origin/destination/product trade observations.',false,false,90,220),
('participants','Market participants','network','Known licensed/commercial market entities.',false,false,30,230),
('buyers','Buyer intelligence','network','Qualified buyer requirements and demand signals.',false,false,30,240),
('sellers','Seller intelligence','network','Qualified seller capabilities and supply signals.',false,false,30,250),
('counterparties','Counterparty intelligence','network','Entity records, roles, qualification and diligence state.',false,false,30,260),
('relationships','Relationships/network edges','network','Evidence-backed relationships between market entities.',false,false,30,270),
('opportunities','Commercial opportunities','commercial','Evidence-backed opportunities and eligibility constraints.',false,false,14,280),
('signals','Intelligence signals','intelligence','Fresh, classified market/regulatory signals.',false,false,7,290),
('freshness','Source/data freshness','quality','System-wide freshness and expiry state.',false,false,7,300),
('uncertainty','Conflict/uncertainty state','quality','Explicit conflicting, stale, inferred and blocked states.',false,false,7,310),
('research_queue','Research queue/unresolved gaps','quality','Explicit unresolved research and evidence gaps.',false,false,7,320)
on conflict (dimension_key) do update set
  display_name=excluded.display_name,
  layer=excluded.layer,
  description=excluded.description,
  required_for_regulatory_publication=excluded.required_for_regulatory_publication,
  requires_primary_source=excluded.requires_primary_source,
  freshness_days=excluded.freshness_days,
  sort_order=excluded.sort_order,
  contract_version=excluded.contract_version;

create temp table hv002_v2_country(iso text primary key);
insert into hv002_v2_country select 'fixture-'||i from generate_series(1,291) i;
create temp table hv002_v2_state(iso text references hv002_v2_country,dimension_key text references hv002_v2_dimensions,contract_version text not null,status text not null default 'unmeasured',applicability text not null default 'unknown',primary key(iso,dimension_key,contract_version));
insert into hv002_v2_state(iso,dimension_key,contract_version) select c.iso,d.dimension_key,d.contract_version from hv002_v2_country c cross join hv002_v2_dimensions d;
do $test$
begin
  begin
insert into hv002_v2_dimensions
(dimension_key,display_name,layer,description,required_for_regulatory_publication,requires_primary_source,freshness_days,sort_order)
values
('identity','Identity','foundation','Canonical jurisdiction identity and stable key.',false,false,null,10),
('hierarchy','Jurisdiction hierarchy','foundation','Parent, child, level and hierarchy integrity.',false,false,null,20),
('regulatory_status','Regulatory status','regulatory','Current legal/regulatory status.',true,true,30,30),
('regulatory_tier','Commercial market-access tier','regulatory','Commercial cannabis market-access tier backed by authority evidence.',true,true,30,40),
('source_registry','Primary-source registry','evidence','Authoritative source registration.',true,true,90,50),
('source_snapshot','Primary-source snapshot','evidence','Successful immutable source capture with provenance.',true,true,30,60),
('claims','Claim-level evidence','evidence','Atomic jurisdiction-specific claims with evidence linkage.',true,true,30,70),
('pathways','Licensing pathways','regulatory','Commercial, medical and other regulated pathways and requirements.',true,true,30,80),
('format_rules','Product/form-factor rules','regulatory','Product classes and format-specific rules.',true,true,30,90),
('access_rules','Possession/access rules','regulatory','Possession, eligibility and access rules.',true,true,30,100),
('commercial_activity','Commercial activity rules','regulatory','Cultivation, processing, manufacturing, retail and other commercial activities.',true,true,30,110),
('import','Import rules','trade','Import permissions, licences and restrictions.',true,true,30,120),
('export','Export rules','trade','Export permissions, licences and restrictions.',true,true,30,130),
('distribution','Distribution rules','trade','Wholesale and distribution requirements.',true,true,30,140),
('testing','Testing requirements','compliance','Testing and laboratory requirements.',true,true,60,150),
('packaging_labeling','Packaging/labeling','compliance','Packaging, labeling and disclosure requirements.',true,true,60,160),
('tax_fees','Taxation/fees','commercial','Taxes, duties, licence and application fees.',true,true,60,170),
('regulator','Regulator/contact authority','governance','Responsible authority and authoritative contact surface.',true,true,90,180),
('calendar','Regulatory calendar','regulatory','Effective dates, deadlines and pending changes.',true,true,14,190),
('change_history','Regulatory change history','history','Historical regulatory changes with sources and effective dates.',false,true,30,200),
('market_metrics','Market metrics','commercial','Structured market size, sales and related time-bounded metrics.',false,false,30,210),
('trade_flows','Trade flows','commercial','Structured origin/destination/product trade observations.',false,false,90,220),
('participants','Market participants','network','Known licensed/commercial market entities.',false,false,30,230),
('buyers','Buyer intelligence','network','Qualified buyer requirements and demand signals.',false,false,30,240),
('sellers','Seller intelligence','network','Qualified seller capabilities and supply signals.',false,false,30,250),
('counterparties','Counterparty intelligence','network','Entity roles, qualification and diligence state.',false,false,30,260),
('relationships','Relationships/network edges','network','Evidence-backed relationships between market entities.',false,false,30,270),
('opportunities','Commercial opportunities','commercial','Evidence-backed opportunities and eligibility constraints.',false,false,14,280),
('signals','Intelligence signals','intelligence','Fresh classified market/regulatory signals.',false,false,7,290),
('jurisdiction_intelligence','Jurisdiction intelligence','intelligence','Reviewed jurisdiction-level intelligence synthesis.',false,false,30,295),
('freshness','Source/data freshness','quality','Freshness and expiry state for underlying evidence.',false,false,7,300),
('uncertainty','Conflict/uncertainty state','quality','Explicit conflict, stale, inference and blocked state.',false,false,7,310),
('research_queue','Research queue/unresolved gaps','quality','Explicit unresolved evidence and research gaps.',false,false,7,320)
on conflict (dimension_key) do update set
 display_name=excluded.display_name,layer=excluded.layer,description=excluded.description,
 required_for_regulatory_publication=excluded.required_for_regulatory_publication,
 requires_primary_source=excluded.requires_primary_source,freshness_days=excluded.freshness_days,
 sort_order=excluded.sort_order,contract_version=excluded.contract_version;

    if (select count(*) from hv002_v2_dimensions)<>33 or (select count(*) from hv002_v2_dimensions where contract_version='2026-09-23.v2')<>0 then raise exception using errcode='HV002',message='original defect not reproduced'; end if;
    raise exception 'rollback original invalid registry';
  exception when raise_exception then
    if sqlerrm<>'rollback original invalid registry' then raise; end if;
  end;
end
$test$;
insert into hv002_v2_dimensions
(dimension_key,display_name,layer,description,required_for_regulatory_publication,requires_primary_source,freshness_days,sort_order,contract_version)
values
('identity','Identity','foundation','Canonical jurisdiction identity and stable key.',false,false,null,10,'2026-09-23.v2'),
('hierarchy','Jurisdiction hierarchy','foundation','Parent, child, level and hierarchy integrity.',false,false,null,20,'2026-09-23.v2'),
('regulatory_status','Regulatory status','regulatory','Current legal/regulatory status.',true,true,30,30,'2026-09-23.v2'),
('regulatory_tier','Commercial market-access tier','regulatory','Commercial cannabis market-access tier backed by authority evidence.',true,true,30,40,'2026-09-23.v2'),
('source_registry','Primary-source registry','evidence','Authoritative source registration.',true,true,90,50,'2026-09-23.v2'),
('source_snapshot','Primary-source snapshot','evidence','Successful immutable source capture with provenance.',true,true,30,60,'2026-09-23.v2'),
('claims','Claim-level evidence','evidence','Atomic jurisdiction-specific claims with evidence linkage.',true,true,30,70,'2026-09-23.v2'),
('pathways','Licensing pathways','regulatory','Commercial, medical and other regulated pathways and requirements.',true,true,30,80,'2026-09-23.v2'),
('format_rules','Product/form-factor rules','regulatory','Product classes and format-specific rules.',true,true,30,90,'2026-09-23.v2'),
('access_rules','Possession/access rules','regulatory','Possession, eligibility and access rules.',true,true,30,100,'2026-09-23.v2'),
('commercial_activity','Commercial activity rules','regulatory','Cultivation, processing, manufacturing, retail and other commercial activities.',true,true,30,110,'2026-09-23.v2'),
('import','Import rules','trade','Import permissions, licences and restrictions.',true,true,30,120,'2026-09-23.v2'),
('export','Export rules','trade','Export permissions, licences and restrictions.',true,true,30,130,'2026-09-23.v2'),
('distribution','Distribution rules','trade','Wholesale and distribution requirements.',true,true,30,140,'2026-09-23.v2'),
('testing','Testing requirements','compliance','Testing and laboratory requirements.',true,true,60,150,'2026-09-23.v2'),
('packaging_labeling','Packaging/labeling','compliance','Packaging, labeling and disclosure requirements.',true,true,60,160,'2026-09-23.v2'),
('tax_fees','Taxation/fees','commercial','Taxes, duties, licence and application fees.',true,true,60,170,'2026-09-23.v2'),
('regulator','Regulator/contact authority','governance','Responsible authority and authoritative contact surface.',true,true,90,180,'2026-09-23.v2'),
('calendar','Regulatory calendar','regulatory','Effective dates, deadlines and pending changes.',true,true,14,190,'2026-09-23.v2'),
('change_history','Regulatory change history','history','Historical regulatory changes with sources and effective dates.',false,true,30,200,'2026-09-23.v2'),
('market_metrics','Market metrics','commercial','Structured market size, sales and related time-bounded metrics.',false,false,30,210,'2026-09-23.v2'),
('trade_flows','Trade flows','commercial','Structured origin/destination/product trade observations.',false,false,90,220,'2026-09-23.v2'),
('participants','Market participants','network','Known licensed/commercial market entities.',false,false,30,230,'2026-09-23.v2'),
('buyers','Buyer intelligence','network','Qualified buyer requirements and demand signals.',false,false,30,240,'2026-09-23.v2'),
('sellers','Seller intelligence','network','Qualified seller capabilities and supply signals.',false,false,30,250,'2026-09-23.v2'),
('counterparties','Counterparty intelligence','network','Entity roles, qualification and diligence state.',false,false,30,260,'2026-09-23.v2'),
('relationships','Relationships/network edges','network','Evidence-backed relationships between market entities.',false,false,30,270,'2026-09-23.v2'),
('opportunities','Commercial opportunities','commercial','Evidence-backed opportunities and eligibility constraints.',false,false,14,280,'2026-09-23.v2'),
('signals','Intelligence signals','intelligence','Fresh classified market/regulatory signals.',false,false,7,290,'2026-09-23.v2'),
('freshness','Source/data freshness','quality','Freshness and expiry state for underlying evidence.',false,false,7,300,'2026-09-23.v2'),
('uncertainty','Conflict/uncertainty state','quality','Explicit conflict, stale, inference and blocked state.',false,false,7,310,'2026-09-23.v2'),
('research_queue','Research queue/unresolved gaps','quality','Explicit unresolved evidence and research gaps.',false,false,7,320,'2026-09-23.v2')
on conflict (dimension_key) do update set
 display_name=excluded.display_name,layer=excluded.layer,description=excluded.description,
 required_for_regulatory_publication=excluded.required_for_regulatory_publication,
 requires_primary_source=excluded.requires_primary_source,freshness_days=excluded.freshness_days,
 sort_order=excluded.sort_order,contract_version=excluded.contract_version;
do $hv002_v2$
begin
  if (select count(*) from hv002_v2_dimensions) <> 32 or
     (select count(*) from hv002_v2_dimensions where contract_version='2026-09-23.v2') <> 32 or
     exists (select 1 from hv002_v2_dimensions where dimension_key not in ('identity','hierarchy','regulatory_status','regulatory_tier','source_registry','source_snapshot','claims','pathways','format_rules','access_rules','commercial_activity','import','export','distribution','testing','packaging_labeling','tax_fees','regulator','calendar','change_history','market_metrics','trade_flows','participants','buyers','sellers','counterparties','relationships','opportunities','signals','freshness','uncertainty','research_queue')) then
    raise exception 'HV002 exact v2 dimension contract mismatch';
  end if;
end
$hv002_v2$;

insert into hv002_v2_state(iso,dimension_key,contract_version)
select c.iso,d.dimension_key,d.contract_version from hv002_v2_country c cross join hv002_v2_dimensions d
where d.contract_version='2026-09-23.v2' on conflict do nothing;
create temp table hv002_v2_queue(iso text,dimension_key text,status text not null default 'queued',primary key(iso,dimension_key));
insert into hv002_v2_queue(iso,dimension_key) select c.iso,d.dimension_key from hv002_v2_country c cross join hv002_v2_dimensions d where d.contract_version='2026-09-23.v2';
do $test$
begin
  if (select count(*) from hv002_v2_state where contract_version='2026-09-22.v1')<>9312 or
     (select count(*) from hv002_v2_state where contract_version='2026-09-23.v2' and status='unmeasured' and applicability='unknown')<>9312 or
     (select count(*) from hv002_v2_queue where status='queued')<>9312 or
     exists(select 1 from hv002_v2_dimensions where dimension_key='jurisdiction_intelligence') then
    raise exception 'v2 registry transition lost history or fabricated completeness';
  end if;
end
$test$;
rollback;
\echo HV002_EXACT_V2_MATRIX_CONTRACT=PASS

-- Test the exact TN/TO overlay independently of historical execution.
begin;
create temp table hv002_tn_to_evidence(evidence_key text primary key,jurisdiction_iso2 text not null,parent_iso2 text,active boolean not null,rationale text not null);
create unique index hv002_tn_to_one_active on hv002_tn_to_evidence(jurisdiction_iso2) where active and parent_iso2 is null;
insert into hv002_tn_to_evidence values ('old-tn','TN',null,true,'prior TN'),('old-to','TO',null,true,'prior TO'),('other','NE',null,true,'unrelated'),('inherited','TN','NE',true,'inherited');
do $test$
begin
  begin
    insert into hv002_tn_to_evidence values('primary-evidence-tn-narcotics-law','TN',null,true,'new TN');
    raise exception 'original competing direct authority accepted';
  exception when unique_violation then null;
  end;
end
$test$;
-- HV002 replay-only: retain all historical evidence rows and the one-active-direct
-- unique index. The new primary tranche supersedes only prior direct authority
-- for its two explicitly named jurisdictions, in the same transaction.
do $hv002_direct$
begin
  if exists (
    select 1 from hv002_tn_to_evidence e
    join (values
      ('TN','primary-evidence-tn-narcotics-law'),
      ('TO','primary-evidence-to-illicit-drugs-act')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso or e.parent_iso2 is not null
  ) then
    raise exception 'HV002 existing primary evidence key has mismatched identity';
  end if;
end
$hv002_direct$;

update hv002_tn_to_evidence e
set active=false
from (values
  ('TN','primary-evidence-tn-narcotics-law'),
  ('TO','primary-evidence-to-illicit-drugs-act')
) as incoming(iso,evidence_key)
where e.jurisdiction_iso2=incoming.iso and e.parent_iso2 is null
  and e.active=true and e.evidence_key<>incoming.evidence_key;


insert into hv002_tn_to_evidence values
 ('primary-evidence-tn-narcotics-law','TN',null,true,'new TN'),
 ('primary-evidence-to-illicit-drugs-act','TO',null,true,'new TO')
on conflict(evidence_key) do update set active=true,rationale=excluded.rationale;
-- HV002 replay-only: retain all historical evidence rows and the one-active-direct
-- unique index. The new primary tranche supersedes only prior direct authority
-- for its two explicitly named jurisdictions, in the same transaction.
do $hv002_direct$
begin
  if exists (
    select 1 from hv002_tn_to_evidence e
    join (values
      ('TN','primary-evidence-tn-narcotics-law'),
      ('TO','primary-evidence-to-illicit-drugs-act')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso or e.parent_iso2 is not null
  ) then
    raise exception 'HV002 existing primary evidence key has mismatched identity';
  end if;
end
$hv002_direct$;

update hv002_tn_to_evidence e
set active=false
from (values
  ('TN','primary-evidence-tn-narcotics-law'),
  ('TO','primary-evidence-to-illicit-drugs-act')
) as incoming(iso,evidence_key)
where e.jurisdiction_iso2=incoming.iso and e.parent_iso2 is null
  and e.active=true and e.evidence_key<>incoming.evidence_key;


do $test$
begin
  if (select count(*) from hv002_tn_to_evidence)<>6
     or (select count(*) from hv002_tn_to_evidence where evidence_key in ('old-tn','old-to') and not active)<>2
     or (select count(*) from hv002_tn_to_evidence where evidence_key in ('other','inherited','primary-evidence-tn-narcotics-law','primary-evidence-to-illicit-drugs-act') and active)<>4 then
    raise exception 'TN/TO transition did not preserve historical and unrelated evidence';
  end if;
end
$test$;
rollback;
\echo HV002_TN_TO_DIRECT_EVIDENCE_CONTRACT=PASS

-- Native catalog replacement contract. The historical migration also checks
-- the real evaluator's cardinality, cell coverage and unchanged definition.
begin;
create schema hv002_evaluator_version_fixture;
create table hv002_evaluator_version_fixture.cells(jurisdiction_key text,dimension_key text,contract_version text,applicability text,primary key(jurisdiction_key,dimension_key,contract_version));
create table hv002_evaluator_version_fixture.dimensions(dimension_key text primary key,contract_version text not null);
insert into hv002_evaluator_version_fixture.dimensions select 'd'||d,'2026-09-23.v2' from generate_series(1,32) d;
insert into hv002_evaluator_version_fixture.cells
select 'j'||j,'d'||d,v,'unknown'
from generate_series(1,291) j cross join generate_series(1,32) d cross join (values ('2026-09-22.v1'),('2026-09-23.v2')) versions(v);
create view hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated with(security_invoker=on) as
select s.*,'complete'::text evaluated_status
from hv002_evaluator_version_fixture.cells s join hv002_evaluator_version_fixture.dimensions d
on d.dimension_key=s.dimension_key and d.contract_version=s.contract_version
where s.contract_version='2026-09-22.v1';
create view hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator with(security_invoker=on) as
select jurisdiction_key,dimension_key,contract_version,applicability,
case when applicability='unknown' then 'unmeasured' else evaluated_status end evaluated_status
from hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated;
create view hv002_evaluator_version_fixture.v_jurisdiction_full_depth_291 with(security_invoker=on) as
select jurisdiction_key,dimension_key from hv002_evaluator_version_fixture.cells where contract_version='2026-09-23.v2';
do $test$
begin
  if exists(select 1 from hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator) then raise exception 'old version defect not reproduced'; end if;
end
$test$;
grant usage on schema hv002_evaluator_version_fixture to anon;
grant select on hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator to anon;
revoke all on hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated from public,anon;
-- HV002: keep the historical evaluator and every existing provenance predicate.
-- Move only its active state/registry version binding to the reconciled v2 matrix.
do $hv002_evaluator_version$
declare
  original text;
  expected text;
  governed_before text;
  prior_options text[];
  governed_options text[];
  prior_acl aclitem[];
  governed_acl aclitem[];
  prior_owner oid;
  governed_owner oid;
  invoker_value text;
  old_literal text := quote_literal('2026-09-22.v1');
  new_literal text := quote_literal('2026-09-23.v2');
  rows_count bigint;
  distinct_cells bigint;
  jurisdictions bigint;
  dimensions bigint;
  wrong_version bigint;
  unsafe_unknown bigint;
begin
  select reloptions,relacl,relowner into strict prior_options,prior_acl,prior_owner from pg_class
    where oid='hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated'::regclass and relkind='v';
  select reloptions,relacl,relowner into strict governed_options,governed_acl,governed_owner from pg_class
    where oid='hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator'::regclass and relkind='v';
  select option_value into strict invoker_value from pg_options_to_table(prior_options) where option_name='security_invoker';
  if lower(invoker_value) not in ('on','true','1')
     or not exists (select 1 from pg_options_to_table(governed_options) where option_name='security_invoker' and lower(option_value) in ('on','true','1')) then
    raise exception 'HV002 evaluator security invoker missing';
  end if;
  original := pg_get_viewdef('hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated'::regclass,false);
  governed_before := pg_get_viewdef('hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator'::regclass,false);
  if (length(original)-length(replace(original,old_literal,''))) <> length(old_literal)
     or position(new_literal in original)>0 then
    raise exception 'HV002 evaluator version anchor mismatch';
  end if;
  expected := replace(original,old_literal,new_literal);
  execute format('create or replace view hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated with (security_invoker=%L) as %s',invoker_value,expected);
  if pg_get_viewdef('hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated'::regclass,false) is distinct from expected
     or pg_get_viewdef('hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator'::regclass,false) is distinct from governed_before
     or (select reloptions from pg_class where oid='hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated'::regclass) is distinct from prior_options
     or (select reloptions from pg_class where oid='hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator'::regclass) is distinct from governed_options
     or (select relacl from pg_class where oid='hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated'::regclass) is distinct from prior_acl
     or (select relacl from pg_class where oid='hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator'::regclass) is distinct from governed_acl
     or (select relowner from pg_class where oid='hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated'::regclass) is distinct from prior_owner
     or (select relowner from pg_class where oid='hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator'::regclass) is distinct from governed_owner then
    raise exception 'HV002 evaluator definition or security options changed unexpectedly';
  end if;
  select count(*),count(distinct (jurisdiction_key,dimension_key)),count(distinct jurisdiction_key),
         count(distinct dimension_key),count(*) filter(where contract_version is distinct from '2026-09-23.v2'),
         count(*) filter(where applicability='unknown' and evaluated_status='complete')
  into rows_count,distinct_cells,jurisdictions,dimensions,wrong_version,unsafe_unknown
  from hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator;
  if rows_count<>9312 or distinct_cells<>9312 or jurisdictions<>291 or dimensions<>32
     or wrong_version<>0 or unsafe_unknown<>0 then
    raise exception 'HV002 governed evaluator matrix or fail-closed invariant failed';
  end if;
  if exists (
    select jurisdiction_key,dimension_key from hv002_evaluator_version_fixture.v_jurisdiction_full_depth_291
    except
    select jurisdiction_key,dimension_key from hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator
  ) then raise exception 'HV002 governed evaluator cell coverage mismatch'; end if;
end
$hv002_evaluator_version$;


do $test$
begin
  if (select count(*) from hv002_evaluator_version_fixture.cells where contract_version='2026-09-22.v1')<>9312
     or (select count(*) from hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator where evaluated_status='unmeasured')<>9312
     or not has_table_privilege('anon','hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator','select')
     or has_table_privilege('anon','hv002_evaluator_version_fixture.v_jurisdiction_data_depth_evaluator_ungated','select')
  then raise exception 'history, fail-closed status or privilege changed'; end if;
end
$test$;
rollback;
\echo HV002_GOVERNED_EVALUATOR_VERSION_CONTRACT=PASS

-- Ghana historical pathway UUID is environment-specific; preserve the original
-- country/slug and all four downstream references.
begin;
create temp table hv002_gh_countries(id uuid primary key,iso_alpha2 text unique not null);
create temp table hv002_gh_pathways(id uuid primary key,country_id uuid not null references hv002_gh_countries,iso_alpha2 text not null,slug text unique not null);
create temp table hv002_gh_formats(id uuid primary key,slug text unique not null);
create temp table hv002_gh_rules(id uuid primary key default gen_random_uuid(),pathway_id uuid not null references hv002_gh_pathways,format_id uuid not null references hv002_gh_formats,verification text,unique(pathway_id,format_id));
create temp table hv002_gh_citations(rule_id uuid references hv002_gh_rules,source_url text,primary key(rule_id,source_url));
insert into hv002_gh_countries values('00000000-0000-4000-8000-000000000001','GH'),('00000000-0000-4000-8000-000000000002','XX');
insert into hv002_gh_pathways values('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','GH','gh-hemp'),('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002','XX','other');
insert into hv002_gh_formats values('00000000-0000-4000-8000-000000000005','oral_oil'),('00000000-0000-4000-8000-000000000006','extracts_concentrates');
do $test$
begin
  begin
    insert into hv002_gh_rules(pathway_id,format_id) select '5796e807-c701-4c51-80a5-fdaf74a60ddb',id from hv002_gh_formats;
    raise exception 'original foreign key unexpectedly passed';
  exception when foreign_key_violation then null;
  end;
end
$test$;
do $hv002_ghana$
begin
  if (select count(*) from hv002_gh_pathways p join hv002_gh_countries c on c.id=p.country_id where p.slug='gh-hemp' and p.iso_alpha2='GH' and c.iso_alpha2='GH')<>1 then
    raise exception 'HV002 missing or mismatched Ghana pathway identity';
  end if;
  if (select count(*) from hv002_gh_formats where slug in ('oral_oil','extracts_concentrates'))<>2 then
    raise exception 'HV002 Ghana product format identity mismatch';
  end if;
end
$hv002_ghana$;


insert into hv002_gh_rules(pathway_id,format_id,verification)
select (select p.id from hv002_gh_pathways p join hv002_gh_countries c on c.id=p.country_id where p.slug='gh-hemp' and p.iso_alpha2='GH' and c.iso_alpha2='GH'),id,'needs_review' from hv002_gh_formats;
insert into hv002_gh_citations select id,'fixture-only' from hv002_gh_rules;
update hv002_gh_rules set verification='verified' where pathway_id=(select p.id from hv002_gh_pathways p join hv002_gh_countries c on c.id=p.country_id where p.slug='gh-hemp' and p.iso_alpha2='GH' and c.iso_alpha2='GH');
do $test$
begin
  if (select count(*) from hv002_gh_rules r join hv002_gh_pathways p on p.id=r.pathway_id join hv002_gh_citations c on c.rule_id=r.id where p.slug='gh-hemp' and r.verification='verified')<>2 then
    raise exception 'Ghana rule/citation identity mismatch';
  end if;
  begin
    update hv002_gh_pathways set country_id='00000000-0000-4000-8000-000000000002' where slug='gh-hemp';
  if (select count(*) from hv002_gh_pathways p join hv002_gh_countries c on c.id=p.country_id where p.slug='gh-hemp' and p.iso_alpha2='GH' and c.iso_alpha2='GH')<>1 then
    raise exception 'HV002 missing or mismatched Ghana pathway identity';
  end if;
  if (select count(*) from hv002_gh_formats where slug in ('oral_oil','extracts_concentrates'))<>2 then
    raise exception 'HV002 Ghana product format identity mismatch';
  end if;

    raise exception 'mismatched pathway unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm<>'HV002 missing or mismatched Ghana pathway identity' then raise; end if;
  end;
end
$test$;
rollback;
\echo HV002_GH_PATHWAY_IDENTITY_CONTRACT=PASS

-- Execute exact canonical tranche 2 with isolated synthetic evidence and a
-- refresh call-capture stub. No live publication or fabricated historical facts.
begin;
create temp table hv002_tranche2_evidence(evidence_key text primary key,jurisdiction_iso2 text not null,parent_iso2 text,tier text,rationale text,authority_name text,authority_url text,source_effective_date date,verified_at timestamptz,expires_at timestamptz,active boolean not null);
create unique index hv002_tranche2_one_active on hv002_tranche2_evidence(jurisdiction_iso2) where active and parent_iso2 is null;
create temp table hv002_tranche2_calls(evidence_key text);
create function pg_temp.hv002_tranche2_refresh(p text) returns text language plpgsql as $$begin insert into hv002_tranche2_calls values(p); return p; end$$;
insert into hv002_tranche2_evidence(evidence_key,jurisdiction_iso2,parent_iso2,active,rationale) values
 ('old-ae','AE',null,true,'prior AE'),('old-pk','PK',null,true,'prior PK'),('old-bt','BT',null,true,'prior BT'),
 ('unrelated','ZZ',null,true,'unrelated'),('inherited','AE','ZZ',true,'inherited');
do $test$
begin
  begin
insert into hv002_tranche2_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-ae-20260923','AE','cbd_hemp_only',
 'The UAE enacted a 2025 federal decree-law regulating industrial and medical uses of industrial hemp while expressly prohibiting recreational/personal use and requiring licensing. Separately, the federal narcotics law restricts cannabis/narcotics except authorized medical/scientific cases. The cited current framework therefore supports controlled industrial/medical hemp activity, not a general commercial adult-use cannabis market.',
 'UAE Government — UAE Legislation',
 'https://uaelegislation.gov.ae/en/legislations/3886/download',
 '2025-12-18',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche2_evidence where evidence_key='primary-evidence-ae-20260923');
    raise exception 'original duplicate authority unexpectedly accepted';
  exception when unique_violation then null;
  end;
end
$test$;
-- Authoritative adjudication tranche 2: first-party sources researched 2026-09-23.

-- HV002 replay-only: preserve the historical one-active-direct authority contract.
do $hv002_tranche2$
begin
  if exists (
    select 1 from hv002_tranche2_evidence e
    join (values
      ('AE','primary-evidence-ae-20260923'),
      ('PK','primary-evidence-pk-20260923'),
      ('BT','primary-evidence-bt-20260923')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso
       or e.parent_iso2 is not null or e.active is distinct from true
  ) then
    raise exception 'HV002 incoming tranche 2 evidence key has incompatible identity or state';
  end if;
end
$hv002_tranche2$;

update hv002_tranche2_evidence e
set active=false
from (values
      ('AE','primary-evidence-ae-20260923'),
      ('PK','primary-evidence-pk-20260923'),
      ('BT','primary-evidence-bt-20260923')
) as incoming(iso,evidence_key)
where e.jurisdiction_iso2=incoming.iso and e.parent_iso2 is null
  and e.active=true and e.evidence_key<>incoming.evidence_key;

insert into hv002_tranche2_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-ae-20260923','AE','cbd_hemp_only',
 'The UAE enacted a 2025 federal decree-law regulating industrial and medical uses of industrial hemp while expressly prohibiting recreational/personal use and requiring licensing. Separately, the federal narcotics law restricts cannabis/narcotics except authorized medical/scientific cases. The cited current framework therefore supports controlled industrial/medical hemp activity, not a general commercial adult-use cannabis market.',
 'UAE Government — UAE Legislation',
 'https://uaelegislation.gov.ae/en/legislations/3886/download',
 '2025-12-18',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche2_evidence where evidence_key='primary-evidence-ae-20260923');

insert into hv002_tranche2_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-pk-20260923','PK','medical_limited_trade',
 'Pakistan has an enacted Cannabis Control and Regulatory Authority framework and a current national cannabis policy covering cultivation, extraction, manufacturing and a regulated marketplace for industrial and medicinal purposes. The official policy states medicinal cannabis and derivatives are distributed through regulated outlets on prescription and that industrial CBD products below the stated THC threshold may enter specified markets. Entertainment use remains illegal.',
 'Government of Pakistan — Cannabis Control & Regulatory Authority',
 'https://www.ccra.gov.pk/storage/gallery/Cannabis_Policy%202025.pdf',
 '2025-01-01',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche2_evidence where evidence_key='primary-evidence-pk-20260923');

insert into hv002_tranche2_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-bt-20260923','BT','prohibited',
 'Bhutan’s Attorney General publishes the Narcotic Drugs, Psychotropic Substances and Substance Abuse Act and its 2018 amendment. The amendment expressly criminalizes illicit trafficking in cannabis and derivatives, including possession, import, export, sale, purchase, transport, distribution and supply above prescribed quantities. No lawful general commercial cannabis pathway is established by the cited current legal framework.',
 'Office of the Attorney General of Bhutan',
 'https://oag.gov.bt/wp-content/uploads/2024/07/Narcotic-Drugs-Psychotropic-Substance-and-Substance-Abuse-Amendment-Act-2018.pdf',
 '2018-07-01',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche2_evidence where evidence_key='primary-evidence-bt-20260923');

select * from pg_temp.hv002_tranche2_refresh('primary-evidence-ae-20260923');
select * from pg_temp.hv002_tranche2_refresh('primary-evidence-pk-20260923');
select * from pg_temp.hv002_tranche2_refresh('primary-evidence-bt-20260923');

-- Authoritative adjudication tranche 2: first-party sources researched 2026-09-23.

-- HV002 replay-only: preserve the historical one-active-direct authority contract.
do $hv002_tranche2$
begin
  if exists (
    select 1 from hv002_tranche2_evidence e
    join (values
      ('AE','primary-evidence-ae-20260923'),
      ('PK','primary-evidence-pk-20260923'),
      ('BT','primary-evidence-bt-20260923')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso
       or e.parent_iso2 is not null or e.active is distinct from true
  ) then
    raise exception 'HV002 incoming tranche 2 evidence key has incompatible identity or state';
  end if;
end
$hv002_tranche2$;

update hv002_tranche2_evidence e
set active=false
from (values
      ('AE','primary-evidence-ae-20260923'),
      ('PK','primary-evidence-pk-20260923'),
      ('BT','primary-evidence-bt-20260923')
) as incoming(iso,evidence_key)
where e.jurisdiction_iso2=incoming.iso and e.parent_iso2 is null
  and e.active=true and e.evidence_key<>incoming.evidence_key;

insert into hv002_tranche2_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-ae-20260923','AE','cbd_hemp_only',
 'The UAE enacted a 2025 federal decree-law regulating industrial and medical uses of industrial hemp while expressly prohibiting recreational/personal use and requiring licensing. Separately, the federal narcotics law restricts cannabis/narcotics except authorized medical/scientific cases. The cited current framework therefore supports controlled industrial/medical hemp activity, not a general commercial adult-use cannabis market.',
 'UAE Government — UAE Legislation',
 'https://uaelegislation.gov.ae/en/legislations/3886/download',
 '2025-12-18',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche2_evidence where evidence_key='primary-evidence-ae-20260923');

insert into hv002_tranche2_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-pk-20260923','PK','medical_limited_trade',
 'Pakistan has an enacted Cannabis Control and Regulatory Authority framework and a current national cannabis policy covering cultivation, extraction, manufacturing and a regulated marketplace for industrial and medicinal purposes. The official policy states medicinal cannabis and derivatives are distributed through regulated outlets on prescription and that industrial CBD products below the stated THC threshold may enter specified markets. Entertainment use remains illegal.',
 'Government of Pakistan — Cannabis Control & Regulatory Authority',
 'https://www.ccra.gov.pk/storage/gallery/Cannabis_Policy%202025.pdf',
 '2025-01-01',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche2_evidence where evidence_key='primary-evidence-pk-20260923');

insert into hv002_tranche2_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-bt-20260923','BT','prohibited',
 'Bhutan’s Attorney General publishes the Narcotic Drugs, Psychotropic Substances and Substance Abuse Act and its 2018 amendment. The amendment expressly criminalizes illicit trafficking in cannabis and derivatives, including possession, import, export, sale, purchase, transport, distribution and supply above prescribed quantities. No lawful general commercial cannabis pathway is established by the cited current legal framework.',
 'Office of the Attorney General of Bhutan',
 'https://oag.gov.bt/wp-content/uploads/2024/07/Narcotic-Drugs-Psychotropic-Substance-and-Substance-Abuse-Amendment-Act-2018.pdf',
 '2018-07-01',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche2_evidence where evidence_key='primary-evidence-bt-20260923');

select * from pg_temp.hv002_tranche2_refresh('primary-evidence-ae-20260923');
select * from pg_temp.hv002_tranche2_refresh('primary-evidence-pk-20260923');
select * from pg_temp.hv002_tranche2_refresh('primary-evidence-bt-20260923');

do $test$
begin
  if (select count(*) from hv002_tranche2_evidence)<>8
     or (select count(*) from hv002_tranche2_evidence where evidence_key like 'old-%' and not active)<>3
     or (select count(*) from hv002_tranche2_evidence where evidence_key like 'primary-evidence-%' and active)<>3
     or (select count(*) from hv002_tranche2_evidence where evidence_key in ('unrelated','inherited') and active)<>2
     or (select count(*) from hv002_tranche2_calls)<>6
     or (select count(distinct evidence_key) from hv002_tranche2_calls)<>3
  then raise exception 'tranche 2 authority preservation or refresh call mismatch'; end if;
  begin
    update hv002_tranche2_evidence set active=false where evidence_key='primary-evidence-ae-20260923';
  if exists (
    select 1 from hv002_tranche2_evidence e
    join (values
      ('AE','primary-evidence-ae-20260923'),
      ('PK','primary-evidence-pk-20260923'),
      ('BT','primary-evidence-bt-20260923')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso
       or e.parent_iso2 is not null or e.active is distinct from true
  ) then
    raise exception 'HV002 incoming tranche 2 evidence key has incompatible identity or state';
  end if;
    raise exception 'inactive incoming evidence unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm<>'HV002 incoming tranche 2 evidence key has incompatible identity or state' then raise; end if;
  end;
  if not exists(select 1 from hv002_tranche2_evidence where evidence_key='primary-evidence-ae-20260923' and active) then raise exception 'negative test rollback failed'; end if;
end
$test$;
rollback;
\echo HV002_ADJUDICATION_TRANCHE2_CONTRACT=PASS

-- Synthetic native contract for third adjudication tranche. Only the fixture
-- refresh function captures calls; historical source and production remain unchanged.
begin;
create temp table hv002_tranche3_evidence(evidence_key text primary key,jurisdiction_iso2 text not null,parent_iso2 text,tier text,rationale text,authority_name text,authority_url text,source_effective_date date,verified_at timestamptz,expires_at timestamptz,active boolean not null);
create unique index hv002_tranche3_one_active on hv002_tranche3_evidence(jurisdiction_iso2) where active and parent_iso2 is null;
create temp table hv002_tranche3_calls(evidence_key text);
create function pg_temp.hv002_tranche3_refresh(p text) returns text language plpgsql as $$begin insert into hv002_tranche3_calls values(p); return p; end$$;
insert into hv002_tranche3_evidence(evidence_key,jurisdiction_iso2,parent_iso2,active,rationale) values
 ('old-gh','GH',null,true,'prior GH'),('old-zm','ZM',null,true,'prior ZM'),('old-vu','VU',null,true,'prior VU'),
 ('unrelated','ZZ',null,true,'unrelated'),('inherited','GH','ZZ',true,'inherited');
do $test$
begin
  begin
insert into hv002_tranche3_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-gh-20260923','GH','medical_limited_trade',
 'Ghana operates a controlled cannabis regulatory programme for low-THC cannabis. The Narcotics Control Commission states that cultivation, processing, distribution and trade are permitted under licensing for medical, research and industrial purposes, with a THC ceiling of 0.3%, while recreational cannabis remains illegal. In July 2026 NACOC reported issuance of cultivation licences to two companies under this framework.',
 'Narcotics Control Commission of Ghana',
 'https://www.ncc.gov.gh/cannabis-regulations/',
 '2026-02-26',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche3_evidence where evidence_key='primary-evidence-gh-20260923');
    raise exception 'original competing direct authority unexpectedly accepted';
  exception when unique_violation then null;
  end;
end
$test$;
-- Authoritative adjudication tranche 3: first-party current sources.

-- HV002 replay-only: preserve the historical one-active-direct authority contract.
do $hv002_tranche3$
begin
  if exists (
    select 1 from hv002_tranche3_evidence e
    join (values
      ('GH','primary-evidence-gh-20260923'),
      ('ZM','primary-evidence-zm-20260923'),
      ('VU','primary-evidence-vu-20260923')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso
       or e.parent_iso2 is not null or e.active is distinct from true
  ) then
    raise exception 'HV002 incoming tranche 3 evidence key has incompatible identity or state';
  end if;
end
$hv002_tranche3$;

update hv002_tranche3_evidence e
set active=false
from (values
      ('GH','primary-evidence-gh-20260923'),
      ('ZM','primary-evidence-zm-20260923'),
      ('VU','primary-evidence-vu-20260923')
) as incoming(iso,evidence_key)
where e.jurisdiction_iso2=incoming.iso and e.parent_iso2 is null
  and e.active=true and e.evidence_key<>incoming.evidence_key;

insert into hv002_tranche3_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-gh-20260923','GH','medical_limited_trade',
 'Ghana operates a controlled cannabis regulatory programme for low-THC cannabis. The Narcotics Control Commission states that cultivation, processing, distribution and trade are permitted under licensing for medical, research and industrial purposes, with a THC ceiling of 0.3%, while recreational cannabis remains illegal. In July 2026 NACOC reported issuance of cultivation licences to two companies under this framework.',
 'Narcotics Control Commission of Ghana',
 'https://www.ncc.gov.gh/cannabis-regulations/',
 '2026-02-26',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche3_evidence where evidence_key='primary-evidence-gh-20260923');

insert into hv002_tranche3_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-zm-20260923','ZM','medical_limited_trade',
 'Zambia''s Cannabis Act 2021 expressly regulates cultivation, manufacture, production, storage, distribution, import and export of cannabis for medicinal, scientific or research purposes and establishes a licensing authority. The cited Act does not establish general adult-use retail commerce.',
 'National Assembly of Zambia — Cannabis Act, 2021',
 'https://www.parliament.gov.zm/node/9003',
 '2021-12-23',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche3_evidence where evidence_key='primary-evidence-zm-20260923');

insert into hv002_tranche3_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-vu-20260923','VU','prohibited',
 'Vanuatu courts continue to enforce the Dangerous Drugs Act against unlawful possession of cannabis. Two Supreme Court decisions in 2026 record convictions for unlawful possession of cannabis under section 2(62) of the Dangerous Drugs Act [Cap 12], with substantial criminal penalties. The cited current authority does not establish a lawful commercial cannabis market.',
 'Supreme Court of Vanuatu',
 'https://courts.gov.vu/court-activity/judgments/2853',
 '2026-07-09',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche3_evidence where evidence_key='primary-evidence-vu-20260923');

select * from pg_temp.hv002_tranche3_refresh('primary-evidence-gh-20260923');
select * from pg_temp.hv002_tranche3_refresh('primary-evidence-zm-20260923');
select * from pg_temp.hv002_tranche3_refresh('primary-evidence-vu-20260923');

-- Authoritative adjudication tranche 3: first-party current sources.

-- HV002 replay-only: preserve the historical one-active-direct authority contract.
do $hv002_tranche3$
begin
  if exists (
    select 1 from hv002_tranche3_evidence e
    join (values
      ('GH','primary-evidence-gh-20260923'),
      ('ZM','primary-evidence-zm-20260923'),
      ('VU','primary-evidence-vu-20260923')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso
       or e.parent_iso2 is not null or e.active is distinct from true
  ) then
    raise exception 'HV002 incoming tranche 3 evidence key has incompatible identity or state';
  end if;
end
$hv002_tranche3$;

update hv002_tranche3_evidence e
set active=false
from (values
      ('GH','primary-evidence-gh-20260923'),
      ('ZM','primary-evidence-zm-20260923'),
      ('VU','primary-evidence-vu-20260923')
) as incoming(iso,evidence_key)
where e.jurisdiction_iso2=incoming.iso and e.parent_iso2 is null
  and e.active=true and e.evidence_key<>incoming.evidence_key;

insert into hv002_tranche3_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-gh-20260923','GH','medical_limited_trade',
 'Ghana operates a controlled cannabis regulatory programme for low-THC cannabis. The Narcotics Control Commission states that cultivation, processing, distribution and trade are permitted under licensing for medical, research and industrial purposes, with a THC ceiling of 0.3%, while recreational cannabis remains illegal. In July 2026 NACOC reported issuance of cultivation licences to two companies under this framework.',
 'Narcotics Control Commission of Ghana',
 'https://www.ncc.gov.gh/cannabis-regulations/',
 '2026-02-26',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche3_evidence where evidence_key='primary-evidence-gh-20260923');

insert into hv002_tranche3_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-zm-20260923','ZM','medical_limited_trade',
 'Zambia''s Cannabis Act 2021 expressly regulates cultivation, manufacture, production, storage, distribution, import and export of cannabis for medicinal, scientific or research purposes and establishes a licensing authority. The cited Act does not establish general adult-use retail commerce.',
 'National Assembly of Zambia — Cannabis Act, 2021',
 'https://www.parliament.gov.zm/node/9003',
 '2021-12-23',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche3_evidence where evidence_key='primary-evidence-zm-20260923');

insert into hv002_tranche3_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,source_effective_date,verified_at,expires_at,active)
select 'primary-evidence-vu-20260923','VU','prohibited',
 'Vanuatu courts continue to enforce the Dangerous Drugs Act against unlawful possession of cannabis. Two Supreme Court decisions in 2026 record convictions for unlawful possession of cannabis under section 2(62) of the Dangerous Drugs Act [Cap 12], with substantial criminal penalties. The cited current authority does not establish a lawful commercial cannabis market.',
 'Supreme Court of Vanuatu',
 'https://courts.gov.vu/court-activity/judgments/2853',
 '2026-07-09',now(),now()+interval '180 days',true
where not exists(select 1 from hv002_tranche3_evidence where evidence_key='primary-evidence-vu-20260923');

select * from pg_temp.hv002_tranche3_refresh('primary-evidence-gh-20260923');
select * from pg_temp.hv002_tranche3_refresh('primary-evidence-zm-20260923');
select * from pg_temp.hv002_tranche3_refresh('primary-evidence-vu-20260923');

do $test$
begin
  if (select count(*) from hv002_tranche3_evidence)<>8
     or (select count(*) from hv002_tranche3_evidence where evidence_key like 'old-%' and not active)<>3
     or (select count(*) from hv002_tranche3_evidence where evidence_key like 'primary-evidence-%' and active)<>3
     or (select count(*) from hv002_tranche3_evidence where evidence_key in ('unrelated','inherited') and active)<>2
     or (select count(*) from hv002_tranche3_calls)<>6
     or (select count(distinct evidence_key) from hv002_tranche3_calls)<>3
  then raise exception 'tranche 3 authority preservation or refresh call mismatch'; end if;
  begin
    update hv002_tranche3_evidence set active=false where evidence_key='primary-evidence-gh-20260923';
  if exists (
    select 1 from hv002_tranche3_evidence e
    join (values
      ('GH','primary-evidence-gh-20260923'),
      ('ZM','primary-evidence-zm-20260923'),
      ('VU','primary-evidence-vu-20260923')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso
       or e.parent_iso2 is not null or e.active is distinct from true
  ) then
    raise exception 'HV002 incoming tranche 3 evidence key has incompatible identity or state';
  end if;
    raise exception 'inactive incoming evidence unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm<>'HV002 incoming tranche 3 evidence key has incompatible identity or state' then raise; end if;
  end;
  begin
    update hv002_tranche3_evidence set jurisdiction_iso2='XX' where evidence_key='primary-evidence-gh-20260923';
  if exists (
    select 1 from hv002_tranche3_evidence e
    join (values
      ('GH','primary-evidence-gh-20260923'),
      ('ZM','primary-evidence-zm-20260923'),
      ('VU','primary-evidence-vu-20260923')
    ) as incoming(iso,evidence_key) on e.evidence_key=incoming.evidence_key
    where e.jurisdiction_iso2 is distinct from incoming.iso
       or e.parent_iso2 is not null or e.active is distinct from true
  ) then
    raise exception 'HV002 incoming tranche 3 evidence key has incompatible identity or state';
  end if;
    raise exception 'mismatched incoming evidence unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm<>'HV002 incoming tranche 3 evidence key has incompatible identity or state' then raise; end if;
  end;
  if not exists(select 1 from hv002_tranche3_evidence where evidence_key='primary-evidence-gh-20260923' and jurisdiction_iso2='GH' and active) then raise exception 'negative test rollback failed'; end if;
end
$test$;
rollback;
\echo HV002_ADJUDICATION_TRANCHE3_CONTRACT=PASS
