// Execute the source-pinned original and corrected tranche against fixture relations.
// The refresh function is a call-capture stub, not evidence of real publication behavior.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {planReplayContentPatches} from '../../scripts/prepare-production-faithful-migration-replay.mjs'
const root=process.argv[2]
const file='20260923073000_authoritative_market_access_adjudication_tranche_20260923.sql'
const raw=fs.readFileSync(path.join(root,'supabase/migrations',file))
if(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')!=='24f4759c52b2f4173c77aa36d51cd8791f292e9b')throw Error('tranche source hash changed')
const source=raw.toString('utf8')
const [p]=planReplayContentPatches({migrationFiles:[file]})
if(!p||source.split(p.anchor).length!==2)throw Error('missing exact tranche overlay')
const remap=s=>s.replaceAll('public.regulatory_market_access_evidence','hv002_tranche_fixture.evidence').replaceAll('api.refresh_verified_market_access_tiers','hv002_tranche_fixture.refresh')
const original=remap(source)
const corrected=remap(source.replace(p.anchor,()=>p.replacement))
const setup=String.raw`
begin;
create schema hv002_tranche_fixture;
create table hv002_tranche_fixture.evidence(evidence_key text primary key,jurisdiction_iso2 text,tier text,rationale text,authority_name text,authority_url text,source_effective_date date,verified_at timestamptz,expires_at timestamptz,active boolean,parent_iso2 text);
create unique index on hv002_tranche_fixture.evidence(jurisdiction_iso2) where active=true and parent_iso2 is null;
create table hv002_tranche_fixture.calls(evidence_key text);
create function hv002_tranche_fixture.refresh(k text) returns void language sql as $$insert into hv002_tranche_fixture.calls values(k)$$;
insert into hv002_tranche_fixture.evidence(evidence_key,jurisdiction_iso2,active,parent_iso2)
select 'old-'||iso,iso,true,null from unnest(array['PR','BA','LA','BE','LC']) iso;
insert into hv002_tranche_fixture.evidence(evidence_key,jurisdiction_iso2,active,parent_iso2) values ('inherited','PR',true,'US'),('unrelated','ZZ',true,null);
do $negative$
begin
  begin
    execute $historical$${original.slice(original.indexOf('insert into'),original.indexOf('insert into',original.indexOf('insert into')+1))}$historical$;
    raise exception 'historical unique violation not reproduced';
  exception when unique_violation then null; end;
end
$negative$;
`;
const verify=String.raw`
do $verify$
begin
 if (select count(*) from hv002_tranche_fixture.evidence)<>12
 or (select count(*) from hv002_tranche_fixture.evidence where evidence_key like 'old-%' and not active)<>5
 or (select count(*) from hv002_tranche_fixture.evidence where evidence_key like 'primary-evidence-%' and active and parent_iso2 is null)<>5
 or (select count(*) from hv002_tranche_fixture.evidence where evidence_key in ('inherited','unrelated') and active)<>2
 or (select count(*) from hv002_tranche_fixture.calls)<>10
 or (select count(distinct evidence_key) from hv002_tranche_fixture.calls)<>5 then
   raise exception 'tranche preservation, idempotency or call coverage failed';
 end if;
end
$verify$;
rollback;
\echo HV002_ADJUDICATION_TRANCHE_CONTRACT=PASS
`;
console.log(setup+corrected+'\n'+corrected+'\n'+verify)

 // Seven-jurisdiction source registry historical taxonomy contract.
 const batchFile="20260923100000_primary_evidence_batch_ph_ps_py_qa_rw_sa_sc.sql"
 const batchRaw=fs.readFileSync(path.join(root,'supabase/migrations',batchFile))
 if(createHash('sha1').update('blob '+batchRaw.length+'\0').update(batchRaw).digest('hex')!=='a7c5a760947ef3085625ccfdff741e267609b2e0')throw Error('seven-jurisdiction source hash changed')
 const batchSource=batchRaw.toString('utf8')
 const batchPatch=planReplayContentPatches({migrationFiles:[batchFile]}).find(p=>p.anchor.startsWith('insert into public.source_registry'))
 if(!batchPatch||batchSource.split(batchPatch.anchor).length!==2)throw Error('missing exact source registry overlay')
 const sourceRemap=s=>s.replaceAll('public.source_registry','hv002_taxonomy_fixture.source_registry')
 const before=sourceRemap(batchPatch.anchor)
 const after=sourceRemap(batchPatch.replacement)
 console.log(String.raw`
 begin;
 create schema hv002_taxonomy_fixture;
 create table hv002_taxonomy_fixture.source_registry(
 source_name text,source_url text primary key,jurisdiction text,country text,iso text,region text,language text,adapter text,crawl_cadence text,relevance_status text,
 jurisdiction_code text,tier integer,requires_auth boolean,source_type text,crawl_allowed boolean,
 regulator_class text check(regulator_class in ('health_authority','drug_control_authority','official_gazette','legislature','customs_import_export','procurement','medicine_license_registry','other')) default 'other',
 notes text,is_active boolean default true,updated_at timestamptz default now());
 insert into hv002_taxonomy_fixture.source_registry(source_url,regulator_class,notes) values ('fixture-unrelated','legislature','retain');
 do $negative$
 begin
   begin
     execute $historical$`+before+String.raw`$historical$;
     raise exception 'original taxonomy violation not reproduced';
   exception when check_violation then null; end;
   if (select count(*) from hv002_taxonomy_fixture.source_registry)<>1 then raise exception 'failed statement was not atomic'; end if;
 end
 $negative$;
 `+after+'\n'+after+String.raw`
 do $verify$
 begin
   if (select count(*) from hv002_taxonomy_fixture.source_registry)<>8
   or (select count(*) from hv002_taxonomy_fixture.source_registry where regulator_class='drug_control_authority' and iso in ('PH','PY','QA') and notes like '[Historical regulator_class: national_drug_authority]%')<>3
   or (select count(*) from hv002_taxonomy_fixture.source_registry where regulator_class='health_authority' and iso='PS' and notes like '[Historical regulator_class: health_ministry]%')<>1
   or (select count(*) from hv002_taxonomy_fixture.source_registry where regulator_class='health_authority' and iso in ('RW','SA') and notes like '[Historical regulator_class: health_regulator]%')<>2
   or (select count(*) from hv002_taxonomy_fixture.source_registry where regulator_class='other' and iso='SC' and notes like '[Historical regulator_class: executive_government]%')<>1
   or not exists(select 1 from hv002_taxonomy_fixture.source_registry where source_url='fixture-unrelated' and regulator_class='legislature' and notes='retain') then raise exception 'taxonomy mapping, provenance or idempotency failed'; end if;
   begin
     update hv002_taxonomy_fixture.source_registry set regulator_class='unrecognized' where iso='PH';
     raise exception 'unknown classification accepted';
   exception when check_violation then null; end;
   if not exists(select 1 from hv002_taxonomy_fixture.source_registry where iso='PH' and regulator_class='drug_control_authority') then raise exception 'rejection changed data'; end if;
 end
 $verify$;
 rollback;
 \echo HV002_SOURCE_TAXONOMY_CONTRACT=PASS
 `)

 // Native fixture for the actual seven-jurisdiction evidence and citation statements.
 const evidencePatch=planReplayContentPatches({migrationFiles:[batchFile]}).find(p=>p.anchor.startsWith('insert into public.regulatory_market_access_evidence'))
 if(!evidencePatch||batchSource.split(evidencePatch.anchor).length!==2)throw Error('missing exact evidence overlay')
 const evStart=batchSource.indexOf(evidencePatch.anchor)
 const evEnd=batchSource.indexOf('-- Add explicit citation records',evStart)
 if(evStart<0||evEnd<evStart)throw Error('invalid evidence statement boundary')
 const remapBatch=s=>s.replaceAll('public.regulatory_market_access_evidence','hv002_batch_fixture.evidence').replaceAll('public.regulatory_citations','hv002_batch_fixture.citations')
 const oldEvidence=remapBatch(batchSource.slice(evStart,evEnd))
 const citationPatch=planReplayContentPatches({migrationFiles:[batchFile]}).find(p=>p.anchor.startsWith('insert into public.regulatory_citations'))
 if(!citationPatch||batchSource.split(citationPatch.anchor).length!==2)throw Error('missing citation identity overlay')
 const originalCitation=remapBatch(citationPatch.anchor)
 const newEvidence=remapBatch(batchSource.slice(evStart).replace(evidencePatch.anchor,()=>evidencePatch.replacement).replace(citationPatch.anchor,()=>citationPatch.replacement)).replaceAll('hv002_recovery_provenance','hv002_batch_provenance')
 console.log(String.raw`
 begin;
 create schema hv002_batch_fixture;
 create table hv002_batch_fixture.evidence(evidence_key text primary key,jurisdiction_iso2 text,tier text,rationale text,authority_name text,authority_url text,source_effective_date date,verified_at timestamptz,expires_at timestamptz,active boolean,parent_iso2 text);
 create unique index on hv002_batch_fixture.evidence(jurisdiction_iso2) where active=true and parent_iso2 is null;
 create table hv002_batch_fixture.citations(entity_type text check(entity_type in ('pathway','rule')),entity_id uuid,instrument text,article text,source_type text check(source_type in ('gazette','regulator','statute','court')),citation_url text,published_date date,accessed_date date,excerpt text);
 insert into hv002_batch_fixture.evidence(evidence_key,jurisdiction_iso2,active,parent_iso2)
 select 'old-'||iso,iso,true,null from unnest(array['PH','PS','PY','QA','RW','SA','SC']) iso;
 insert into hv002_batch_fixture.evidence(evidence_key,jurisdiction_iso2,active,parent_iso2) values ('inherited','PH',true,'ZZ'),('unrelated','ZZ',true,null);
 do $negative$
 begin
   begin
     execute $historical$`+oldEvidence+String.raw`$historical$;
     raise exception 'original evidence uniqueness violation not reproduced';
   exception when unique_violation then null; end;
   if (select count(*) from hv002_batch_fixture.evidence where active)<>9 then raise exception 'failed insert changed history'; end if;
   begin
     execute $historicalCitation// Execute the source-pinned original and corrected tranche against fixture relations.
// The refresh function is a call-capture stub, not evidence of real publication behavior.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {planReplayContentPatches} from '../../scripts/prepare-production-faithful-migration-replay.mjs'
const root=process.argv[2]
const file='20260923073000_authoritative_market_access_adjudication_tranche_20260923.sql'
const raw=fs.readFileSync(path.join(root,'supabase/migrations',file))
if(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')!=='24f4759c52b2f4173c77aa36d51cd8791f292e9b')throw Error('tranche source hash changed')
const source=raw.toString('utf8')
const [p]=planReplayContentPatches({migrationFiles:[file]})
if(!p||source.split(p.anchor).length!==2)throw Error('missing exact tranche overlay')
const remap=s=>s.replaceAll('public.regulatory_market_access_evidence','hv002_tranche_fixture.evidence').replaceAll('api.refresh_verified_market_access_tiers','hv002_tranche_fixture.refresh')
const original=remap(source)
const corrected=remap(source.replace(p.anchor,()=>p.replacement))
const setup=String.raw`
begin;
create schema hv002_tranche_fixture;
create table hv002_tranche_fixture.evidence(evidence_key text primary key,jurisdiction_iso2 text,tier text,rationale text,authority_name text,authority_url text,source_effective_date date,verified_at timestamptz,expires_at timestamptz,active boolean,parent_iso2 text);
create unique index on hv002_tranche_fixture.evidence(jurisdiction_iso2) where active=true and parent_iso2 is null;
create table hv002_tranche_fixture.calls(evidence_key text);
create function hv002_tranche_fixture.refresh(k text) returns void language sql as $$insert into hv002_tranche_fixture.calls values(k)$$;
insert into hv002_tranche_fixture.evidence(evidence_key,jurisdiction_iso2,active,parent_iso2)
select 'old-'||iso,iso,true,null from unnest(array['PR','BA','LA','BE','LC']) iso;
insert into hv002_tranche_fixture.evidence(evidence_key,jurisdiction_iso2,active,parent_iso2) values ('inherited','PR',true,'US'),('unrelated','ZZ',true,null);
do $negative$
begin
  begin
    execute $historical$${original.slice(original.indexOf('insert into'),original.indexOf('insert into',original.indexOf('insert into')+1))}$historical$;
    raise exception 'historical unique violation not reproduced';
  exception when unique_violation then null; end;
end
$negative$;
`;
const verify=String.raw`
do $verify$
begin
 if (select count(*) from hv002_tranche_fixture.evidence)<>12
 or (select count(*) from hv002_tranche_fixture.evidence where evidence_key like 'old-%' and not active)<>5
 or (select count(*) from hv002_tranche_fixture.evidence where evidence_key like 'primary-evidence-%' and active and parent_iso2 is null)<>5
 or (select count(*) from hv002_tranche_fixture.evidence where evidence_key in ('inherited','unrelated') and active)<>2
 or (select count(*) from hv002_tranche_fixture.calls)<>10
 or (select count(distinct evidence_key) from hv002_tranche_fixture.calls)<>5 then
   raise exception 'tranche preservation, idempotency or call coverage failed';
 end if;
end
$verify$;
rollback;
\echo HV002_ADJUDICATION_TRANCHE_CONTRACT=PASS
`;
console.log(setup+corrected+'\n'+corrected+'\n'+verify)

 // Seven-jurisdiction source registry historical taxonomy contract.
 const batchFile="20260923100000_primary_evidence_batch_ph_ps_py_qa_rw_sa_sc.sql"
 const batchRaw=fs.readFileSync(path.join(root,'supabase/migrations',batchFile))
 if(createHash('sha1').update('blob '+batchRaw.length+'\0').update(batchRaw).digest('hex')!=='a7c5a760947ef3085625ccfdff741e267609b2e0')throw Error('seven-jurisdiction source hash changed')
 const batchSource=batchRaw.toString('utf8')
 const batchPatch=planReplayContentPatches({migrationFiles:[batchFile]}).find(p=>p.anchor.startsWith('insert into public.source_registry'))
 if(!batchPatch||batchSource.split(batchPatch.anchor).length!==2)throw Error('missing exact source registry overlay')
 const sourceRemap=s=>s.replaceAll('public.source_registry','hv002_taxonomy_fixture.source_registry')
 const before=sourceRemap(batchPatch.anchor)
 const after=sourceRemap(batchPatch.replacement)
 console.log(String.raw`
 begin;
 create schema hv002_taxonomy_fixture;
 create table hv002_taxonomy_fixture.source_registry(
 source_name text,source_url text primary key,jurisdiction text,country text,iso text,region text,language text,adapter text,crawl_cadence text,relevance_status text,
 jurisdiction_code text,tier integer,requires_auth boolean,source_type text,crawl_allowed boolean,
 regulator_class text check(regulator_class in ('health_authority','drug_control_authority','official_gazette','legislature','customs_import_export','procurement','medicine_license_registry','other')) default 'other',
 notes text,is_active boolean default true,updated_at timestamptz default now());
 insert into hv002_taxonomy_fixture.source_registry(source_url,regulator_class,notes) values ('fixture-unrelated','legislature','retain');
 do $negative$
 begin
   begin
     execute $historical$`+before+String.raw`$historical$;
     raise exception 'original taxonomy violation not reproduced';
   exception when check_violation then null; end;
   if (select count(*) from hv002_taxonomy_fixture.source_registry)<>1 then raise exception 'failed statement was not atomic'; end if;
 end
 $negative$;
 `+after+'\n'+after+String.raw`
 do $verify$
 begin
   if (select count(*) from hv002_taxonomy_fixture.source_registry)<>8
   or (select count(*) from hv002_taxonomy_fixture.source_registry where regulator_class='drug_control_authority' and iso in ('PH','PY','QA') and notes like '[Historical regulator_class: national_drug_authority]%')<>3
   or (select count(*) from hv002_taxonomy_fixture.source_registry where regulator_class='health_authority' and iso='PS' and notes like '[Historical regulator_class: health_ministry]%')<>1
   or (select count(*) from hv002_taxonomy_fixture.source_registry where regulator_class='health_authority' and iso in ('RW','SA') and notes like '[Historical regulator_class: health_regulator]%')<>2
   or (select count(*) from hv002_taxonomy_fixture.source_registry where regulator_class='other' and iso='SC' and notes like '[Historical regulator_class: executive_government]%')<>1
   or not exists(select 1 from hv002_taxonomy_fixture.source_registry where source_url='fixture-unrelated' and regulator_class='legislature' and notes='retain') then raise exception 'taxonomy mapping, provenance or idempotency failed'; end if;
   begin
     update hv002_taxonomy_fixture.source_registry set regulator_class='unrecognized' where iso='PH';
     raise exception 'unknown classification accepted';
   exception when check_violation then null; end;
   if not exists(select 1 from hv002_taxonomy_fixture.source_registry where iso='PH' and regulator_class='drug_control_authority') then raise exception 'rejection changed data'; end if;
 end
 $verify$;
 rollback;
 \echo HV002_SOURCE_TAXONOMY_CONTRACT=PASS
 `)

 // Native fixture for the actual seven-jurisdiction evidence and citation statements.
 const evidencePatch=planReplayContentPatches({migrationFiles:[batchFile]}).find(p=>p.anchor.startsWith('insert into public.regulatory_market_access_evidence'))
 if(!evidencePatch||batchSource.split(evidencePatch.anchor).length!==2)throw Error('missing exact evidence overlay')
 const evStart=batchSource.indexOf(evidencePatch.anchor)
 const evEnd=batchSource.indexOf('-- Add explicit citation records',evStart)
 if(evStart<0||evEnd<evStart)throw Error('invalid evidence statement boundary')
 const remapBatch=s=>s.replaceAll('public.regulatory_market_access_evidence','hv002_batch_fixture.evidence').replaceAll('public.regulatory_citations','hv002_batch_fixture.citations')
 const oldEvidence=remapBatch(batchSource.slice(evStart,evEnd))
 const citationPatch=planReplayContentPatches({migrationFiles:[batchFile]}).find(p=>p.anchor.startsWith('insert into public.regulatory_citations'))
 if(!citationPatch||batchSource.split(citationPatch.anchor).length!==2)throw Error('missing citation identity overlay')
 const originalCitation=remapBatch(citationPatch.anchor)
 const newEvidence=remapBatch(batchSource.slice(evStart).replace(evidencePatch.anchor,()=>evidencePatch.replacement).replace(citationPatch.anchor,()=>citationPatch.replacement)).replaceAll('hv002_recovery_provenance','hv002_batch_provenance')
 console.log(String.raw`
 begin;
 create schema hv002_batch_fixture;
 create table hv002_batch_fixture.evidence(evidence_key text primary key,jurisdiction_iso2 text,tier text,rationale text,authority_name text,authority_url text,source_effective_date date,verified_at timestamptz,expires_at timestamptz,active boolean,parent_iso2 text);
 create unique index on hv002_batch_fixture.evidence(jurisdiction_iso2) where active=true and parent_iso2 is null;
 create table hv002_batch_fixture.citations(entity_type text check(entity_type in ('pathway','rule')),entity_id uuid,instrument text,article text,source_type text check(source_type in ('gazette','regulator','statute','court')),citation_url text,published_date date,accessed_date date,excerpt text);
 insert into hv002_batch_fixture.evidence(evidence_key,jurisdiction_iso2,active,parent_iso2)
 select 'old-'||iso,iso,true,null from unnest(array['PH','PS','PY','QA','RW','SA','SC']) iso;
 insert into hv002_batch_fixture.evidence(evidence_key,jurisdiction_iso2,active,parent_iso2) values ('inherited','PH',true,'ZZ'),('unrelated','ZZ',true,null);
 do $negative$
 begin
   begin
     execute $historical$`+oldEvidence+String.raw`$historical$;
     raise exception 'original evidence uniqueness violation not reproduced';
   exception when unique_violation then null; end;
   +originalCitation+String.raw`$historicalCitation$;
     raise exception 'historical citation identity mismatch not reproduced';
   exception when undefined_column then null; end;
 end
 $negative$;
 `+newEvidence+'\n'+newEvidence+String.raw`
 do $verify$
 begin
   if (select count(*) from hv002_batch_fixture.evidence)<>16
   or (select count(*) from hv002_batch_fixture.evidence where evidence_key like 'old-%' and not active)<>7
   or (select count(*) from hv002_batch_fixture.evidence where evidence_key like 'primary-evidence-%' and active and parent_iso2 is null)<>7
   or (select count(*) from hv002_batch_fixture.evidence where evidence_key in ('inherited','unrelated') and active)<>2
   or (select count(*) from hv002_batch_provenance.market_access_citations)<>7
   or (select count(*) from hv002_batch_fixture.citations)<>0
   or has_table_privilege('anon','hv002_batch_provenance.market_access_citations','SELECT')
   or has_schema_privilege('authenticated','hv002_batch_provenance','USAGE')
   or (select count(*) from hv002_batch_provenance.market_access_citations c join hv002_batch_fixture.evidence e on c.evidence_key=e.evidence_key and c.citation_url=e.authority_url where e.active and e.evidence_key like 'primary-evidence-%')<>7 then
     raise exception 'seven-jurisdiction evidence preservation, idempotency or citation coverage failed';
   end if;
 end
 $verify$;
 rollback;
 \echo HV002_SEVEN_JURISDICTION_EVIDENCE_CONTRACT=PASS
 `)
