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
