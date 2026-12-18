// Execute the source-pinned original and corrected tranche against fixture relations.
// The refresh function is a call-capture stub, not evidence of real publication behavior.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {planReplayContentPatches,planHV002BatchCompatibility,planHV002ExtendedTaxonomy,planHV002PathwayCompatibility,planHV002SupplementalCompatibility,planHV002DirectEvidenceCompatibility,planHV002ClaimCompatibility,planHV002IntegrityViewCompatibility,planHV002CaptureVersionCompatibility,planHV002LatePathwayIdentity,planHV002HeatmapEvidenceCompatibility,planHV002FoGlEvidenceCompatibility} from '../../scripts/prepare-production-faithful-migration-replay.mjs'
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
     execute $historicalCitation$`+originalCitation+String.raw`$historicalCitation$;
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

 // Exercise reviewed suffix batches against the actual text-key citation model.
 const suffixFiles=["20260923101500_primary_evidence_batch_sg_za.sql","20260923103000_primary_evidence_batch_sg_za_citations.sql","20260923110000_primary_evidence_batch_th_jp_nz.sql","20260923113000_primary_evidence_batch_au_ma_ls.sql"]
 const readSuffix=f=>fs.readFileSync(path.join(root,'supabase/migrations',f))
 const suffixPatches=planHV002BatchCompatibility({migrationFiles:suffixFiles,readFile:readSuffix})
 if(suffixPatches.length!==11)throw Error('unexpected suffix compatibility patch count')
 let rejected=false
 try {planHV002BatchCompatibility({migrationFiles:suffixFiles,readFile:f=>Buffer.concat([readSuffix(f),Buffer.from('changed')])})}catch(e){if(!String(e).includes('source hash mismatch'))throw e;rejected=true}
 if(!rejected)throw Error('modified historical source accepted')
 const suffixSql=suffixFiles.map(f=>{
   let sql=readSuffix(f).toString('utf8')
   for(const p of suffixPatches.filter(p=>p.file===f)){
     if(sql.split(p.anchor).length!==2)throw Error('suffix fixture anchor mismatch')
     sql=sql.replace(p.anchor,()=>p.replacement)
   }
   return sql.replaceAll('public.source_registry','hv002_suffix_fixture.source_registry').replaceAll('public.regulatory_market_access_evidence','hv002_suffix_fixture.evidence').replaceAll('hv002_recovery_provenance','hv002_suffix_provenance')
 }).join('\n')
 console.log(String.raw`
 begin;
 create schema hv002_suffix_fixture;
 create table hv002_suffix_fixture.source_registry(
 source_name text,source_url text primary key,jurisdiction text,country text,iso text,region text,language text,adapter text,crawl_cadence text,relevance_status text,
 jurisdiction_code text,tier integer,requires_auth boolean,source_type text,crawl_allowed boolean,
 regulator_class text check(regulator_class in ('health_authority','drug_control_authority','official_gazette','legislature','customs_import_export','procurement','medicine_license_registry','other')) default 'other',
 notes text,is_active boolean default true,updated_at timestamptz default now());
 create table hv002_suffix_fixture.evidence(evidence_key text primary key,jurisdiction_iso2 text,tier text,rationale text,authority_name text,authority_url text,source_effective_date date,verified_at timestamptz,expires_at timestamptz,active boolean,parent_iso2 text);
 create unique index on hv002_suffix_fixture.evidence(jurisdiction_iso2) where active=true and parent_iso2 is null;
 insert into hv002_suffix_fixture.evidence(evidence_key,jurisdiction_iso2,active)
 select 'old-'||iso,iso,true from unnest(array['SG','ZA','TH','JP','NZ','AU','MA','LS']) iso;
 insert into hv002_suffix_fixture.evidence(evidence_key,jurisdiction_iso2,active,authority_url,rationale) values ('primary-evidence-rw-fda-medical-cannabis-20260923','RW',true,'https://fixture.invalid/rw','fixture');
 `+suffixSql+'\n'+suffixSql+String.raw`
 do $verify_suffix$
 begin
   if (select count(*) from hv002_suffix_fixture.source_registry)<>15
   or (select count(*) from hv002_suffix_fixture.source_registry where notes like '[Historical regulator_class:%')<>15
   or (select count(*) from hv002_suffix_fixture.evidence where evidence_key like 'old-%' and not active)<>8
   or (select count(*) from hv002_suffix_fixture.evidence where evidence_key like 'primary-evidence-%' and active)<>9
   or (select count(*) from hv002_suffix_provenance.market_access_citations)<>9
   or has_table_privilege('anon','hv002_suffix_provenance.market_access_citations','SELECT')
   then raise exception 'suffix compatibility contract failed'; end if;
 end
 $verify_suffix$;
 rollback;
 \echo HV002_BATCH_COMPATIBILITY_CONTRACT=PASS
 `)

 // Extended reviewed source registry statements use actual source bytes and the historical taxonomy.
 const extFiles=["20260923134500_primary_pathway_depth_ar_jm.sql","20260923143000_harden_primary_evidence_br_co_ar_jm.sql","20260923150000_primary_evidence_batch_pe_uy.sql"]
 const extPatches=planHV002ExtendedTaxonomy({migrationFiles:extFiles,readFile:readSuffix})
 if(extPatches.length!==5)throw Error('extended source coverage mismatch')
 const supplementalFiles=["20260923143000_harden_primary_evidence_br_co_ar_jm.sql","20260923150000_primary_evidence_batch_pe_uy.sql","20260923153000_primary_evidence_batch_cl_ec.sql"]
 const supplementalPatches=planHV002SupplementalCompatibility({migrationFiles:supplementalFiles,readFile:readSuffix})
 const supplementalRegistry=supplementalPatches.filter(p=>p.anchor.startsWith('insert into public.source_registry'))
 if(supplementalRegistry.length!==4||supplementalPatches.length!==5)throw Error('supplemental compatibility coverage mismatch')
 const extSql=[...extPatches,...supplementalRegistry].map(p=>p.replacement.replaceAll('public.source_registry','hv002_ext_fixture.source_registry')).join('\n')
 console.log(String.raw`
 begin;
 create schema hv002_ext_fixture;
 create table hv002_ext_fixture.source_registry(source_name text,source_url text primary key,jurisdiction_code text,country text,iso text,tier integer,source_type text,crawl_allowed boolean,is_active boolean,region text,language text,adapter text,crawl_cadence text,relevance_status text,next_crawl_at timestamptz,network_status text,verification_notes text,verification_checked_at timestamptz,regulator_class text check(regulator_class in ('health_authority','drug_control_authority','official_gazette','legislature','customs_import_export','procurement','medicine_license_registry','other')),content_type text[],metadata jsonb,updated_at timestamptz);
 `+extSql+'\n'+extSql+String.raw`
 do $verify_ext$
 begin
   if (select count(*) from hv002_ext_fixture.source_registry)<>9
   or (select count(*) from hv002_ext_fixture.source_registry where regulator_class='other' and metadata->>'historical_regulator_class'='executive_legal')<>1
   or (select count(*) from hv002_ext_fixture.source_registry where regulator_class='health_authority' and metadata->>'historical_regulator_class'='medicines_regulator')<>3
   or (select count(*) from hv002_ext_fixture.source_registry where regulator_class='drug_control_authority' and metadata->>'historical_regulator_class'='cannabis_regulator' and verification_notes like '[Historical regulator_class: cannabis_regulator]%')<>5
   then raise exception 'extended taxonomy contract failed'; end if;
 end
 $verify_ext$;
 rollback;
 \echo HV002_EXTENDED_TAXONOMY_CONTRACT=PASS
 `)

 // Native fixture uses exact historical enum/table/guard definitions, with isolated schema names.
 const pathwayFiles=["20260923131500_primary_pathway_depth_br_co.sql","20260923134500_primary_pathway_depth_ar_jm.sql","20260923150000_primary_evidence_batch_pe_uy.sql","20260923153000_primary_evidence_batch_cl_ec.sql"]
 const pathPatches=planHV002PathwayCompatibility({migrationFiles:pathwayFiles,readFile:readSuffix})
 if(pathPatches.length!==4)throw Error('pathway coverage mismatch')
 const pathDDLFile='20260702033107_regulatory_product_format_matrix.sql'
 const citeDDLFile='20260702153215_regulatory_enrichment_schema.sql'
 const pathDDLSql=readSuffix(pathDDLFile).toString('utf8')
 const citeDDLSql=readSuffix(citeDDLFile).toString('utf8')
 const statement=(sql,start,end)=>{
   const a=sql.indexOf(start),b=sql.indexOf(end,a)
   if(a<0||b<=a)throw Error('historical fixture DDL missing: '+start)
   return sql.slice(a,b+end.length)
 }
 const schemaSql=[
   statement(pathDDLSql,'create type public.reg_pathway_type as enum (',');'),
   statement(pathDDLSql,'create type public.reg_verification_status as enum (',');'),
   statement(pathDDLSql,'create table public.regulatory_pathways (','\n);'),
   statement(citeDDLSql,'create type public.reg_source_type as enum (',');'),
   statement(citeDDLSql,'create table public.regulatory_citations (','\n);'),
   statement(citeDDLSql,'create or replace function public.reg_require_primary_source()','end $$;'),
   statement(citeDDLSql,'create trigger trg_reg_pathways_require_source',';')
 ].join('\n').replaceAll('public.','hv002_path_fixture.')
 const hardeningSource=readSuffix(supplementalFiles[0]).toString('utf8')
 const hardeningPath=hardeningSource.match(/update public\.regulatory_pathways\nset name='Licensed horticultural hemp production and trade'[\s\S]*?where iso_alpha2='AR' and slug='depth-v1-ar-medical-cannabis';/)
 const hardeningPatch=supplementalPatches.find(p=>p.anchor.startsWith("pathway_type='licensed_market'"))
 if(!hardeningPath||!hardeningPatch||hardeningPath[0].split(hardeningPatch.anchor).length!==2)throw Error('hardening pathway fixture scope mismatch')
 const pathSql=[...pathPatches.map(p=>p.replacement),hardeningPath[0].replace(hardeningPatch.anchor,()=>hardeningPatch.replacement)].map(s=>s.replaceAll('public.','hv002_path_fixture.')).join('\n')
 const originalCountry=pathPatches[0].anchor.split(';\n')[0].replaceAll('public.','hv002_path_fixture.')
 console.log(String.raw`
 begin;
 create schema hv002_path_fixture;
 create table hv002_path_fixture.countries(id uuid primary key default gen_random_uuid(),iso_alpha2 text unique not null);
 insert into hv002_path_fixture.countries(iso_alpha2) select unnest(array['BR','CO','AR','JM','PE','UY','CL','EC']);
 `+schemaSql+'\n'+String.raw`
 do $negative_path$
 begin
   begin
     execute $old$`+originalCountry+String.raw`$old$;
     raise exception 'historical country identifier error not reproduced';
   exception when undefined_column then null; end;
   begin
     insert into hv002_path_fixture.regulatory_pathways(country_id,iso_alpha2,slug,name,pathway_type,verification)
     select id,'BR','uncited-negative','uncited','domestic_authorization','verified' from hv002_path_fixture.countries where iso_alpha2='BR';
     raise exception 'uncited verification accepted';
   exception when check_violation then null; end;
 end
 $negative_path$;
 `+pathSql+'\n'+pathSql+String.raw`
 do $verify_path$
 begin
   if (select count(*) from hv002_path_fixture.regulatory_pathways)<>9
   or (select count(*) from hv002_path_fixture.regulatory_pathways where verification='verified')<>9
   or (select count(*) from hv002_path_fixture.regulatory_citations)<>9
   or exists(select 1 from hv002_path_fixture.regulatory_pathways p join hv002_path_fixture.countries c on c.id=p.country_id where c.iso_alpha2<>p.iso_alpha2)
   or not exists(select 1 from hv002_path_fixture.regulatory_pathways where slug='depth-v1-ar-medical-cannabis' and pathway_type='domestic_authorization' and name='Licensed horticultural hemp production and trade')
   or not exists(select 1 from hv002_path_fixture.regulatory_pathways where slug='depth-v1-jm-medical-therapeutic' and pathway_type='medical_access_program')
   or not exists(select 1 from hv002_path_fixture.regulatory_pathways where slug='depth-v1-uy-adult-use-cultivation' and pathway_type='adult_use_commercial')
   or not exists(select 1 from hv002_path_fixture.regulatory_pathways where slug='depth-v1-ec-nonpsychoactive-cannabis-products' and pathway_type='low_thc_consumer')
   then raise exception 'pathway compatibility contract failed'; end if;
 end
 $verify_path$;
 rollback;
 \echo HV002_PATHWAY_COMPATIBILITY_CONTRACT=PASS
 `)

 // Native catalog-aware regression with the exact historical unique-index definition.
 const directFiles=["20260923150000_primary_evidence_batch_pe_uy.sql","20260923153000_primary_evidence_batch_cl_ec.sql"]
 const directPatches=planHV002DirectEvidenceCompatibility({migrationFiles:directFiles,readFile:readSuffix})
 if(directPatches.length!==2)throw Error('direct evidence coverage mismatch')
 const directSchema=f=>f.replaceAll('public.regulatory_market_access_evidence','hv002_direct_fixture.evidence')
 const indexFile='20260831130500_market_access_evidence_uniqueness.sql'
 const indexRaw=readSuffix(indexFile)
 if(createHash('sha1').update('blob '+indexRaw.length+'\0').update(indexRaw).digest('hex')!=='39f8eee1ee8884c4aa9950374b084b24a10b00c3')throw Error('historical index source changed')
 const indexDDL=indexRaw.toString('utf8').match(/create unique index if not exists regulatory_market_access_evidence_one_active_direct[\s\S]*?;/)
 if(!indexDDL)throw Error('historical index missing')
 const directSQL=directPatches.map(p=>directSchema(p.replacement)).join('\n')
 const directOld=directSchema(directPatches[0].anchor)
 console.log(String.raw`
 begin;
 create schema hv002_direct_fixture;
 create table hv002_direct_fixture.evidence(evidence_key text primary key,jurisdiction_iso2 text not null,tier text,rationale text,authority_name text,authority_url text,source_effective_date date,verified_at timestamptz,expires_at timestamptz,active boolean,parent_iso2 text);
 `+directSchema(indexDDL[0])+String.raw`
 insert into hv002_direct_fixture.evidence(evidence_key,jurisdiction_iso2,active,parent_iso2)
 values ('old-pe','PE',true,null),('old-cl','CL',true,null),('old-ec','EC',true,null),('inherited','PE',true,'ZZ'),('unrelated','UY',true,null);
 do $negative_direct$
 begin
   begin
     execute $original$`+directOld+String.raw`$original$;
     raise exception 'original unique violation not reproduced';
   exception when unique_violation then null; end;
   if (select count(*) from hv002_direct_fixture.evidence where active)<>5 then raise exception 'failed insert changed history'; end if;
 end
 $negative_direct$;
 `+directSQL+'\n'+directSQL+String.raw`
 do $verify_direct$
 begin
   if (select count(*) from hv002_direct_fixture.evidence)<>8
   or (select count(*) from hv002_direct_fixture.evidence where evidence_key like 'old-%' and not active)<>3
   or (select count(*) from hv002_direct_fixture.evidence where evidence_key like 'primary-evidence-%' and active and parent_iso2 is null)<>3
   or (select count(*) from hv002_direct_fixture.evidence where evidence_key in ('inherited','unrelated') and active)<>2
   then raise exception 'direct evidence preservation or idempotency failed'; end if;
 end
 $verify_direct$;
 rollback;
 \echo HV002_DIRECT_EVIDENCE_COMPATIBILITY=PASS
 `)

 // Reproduce Ecuador claim CHECK against the historical table, preserve qualifiers and FK.
 const claimFile="20260923153000_primary_evidence_batch_cl_ec.sql"
 const claimPatches=planHV002ClaimCompatibility({migrationFiles:[claimFile],readFile:readSuffix})
 if(claimPatches.length!==1)throw Error('claim patch coverage mismatch')
 const claimDDLRaw=readSuffix("20260913124753_market_entry_claim_provenance_and_payments.sql")
 if(createHash('sha1').update('blob '+claimDDLRaw.length+'\0').update(claimDDLRaw).digest('hex')!=="908caac42d2e88a04579a29b6d60fd97637df20f")throw Error('historical claim DDL source changed')
 const claimDDL=claimDDLRaw.toString('utf8').match(/create table if not exists public\.regulatory_market_access_claims \([^;]+;/)
 if(!claimDDL)throw Error('claim fixture DDL missing')
 const remapClaim=s=>s.replaceAll('public.regulatory_market_access_claims','hv002_claim_fixture.claims').replaceAll('public.regulatory_market_access_evidence','hv002_claim_fixture.evidence')
 const oldClaim=remapClaim(claimPatches[0].anchor),newClaim=remapClaim(claimPatches[0].replacement)
 console.log(String.raw`
 begin;
 create schema hv002_claim_fixture;
 create table hv002_claim_fixture.evidence(evidence_key text primary key);
 insert into hv002_claim_fixture.evidence values ('primary-evidence-cl-20260923'),('primary-evidence-ec-20260923');
 `+remapClaim(claimDDL[0])+String.raw`
 do $negative_claim$
 begin
   begin
     execute $historical$`+oldClaim+String.raw`$historical$;
     raise exception 'original claim constraint violation not reproduced';
   exception when check_violation then null; end;
   if exists(select 1 from hv002_claim_fixture.claims) then raise exception 'failed claim insertion changed data'; end if;
 end
 $negative_claim$;
 `+newClaim+'\n'+newClaim+String.raw`
 do $verify_claim$
 begin
   if (select count(*) from hv002_claim_fixture.claims)<>2
   or not exists(select 1 from hv002_claim_fixture.claims where jurisdiction_iso2='EC' and product_class='finished_product' and claim_text like '%non-psychoactive cannabis or hemp%' and source_snapshot_sha256 is null)
   or not exists(select 1 from hv002_claim_fixture.claims where jurisdiction_iso2='CL' and product_class='any')
   then raise exception 'claim compatibility contract failed'; end if;
 end
 $verify_claim$;
 rollback;
 \echo HV002_CLAIM_COMPATIBILITY_CONTRACT=PASS
 `)

 // Native historical aggregate-to-cell view transition; reject dependent objects without CASCADE.
 const integrityFile="20260924073000_depth_evidence_integrity_layer.sql"
 const integrityPatch=planHV002IntegrityViewCompatibility({migrationFiles:[integrityFile],readFile:readSuffix})[0]
 const oldIntegrityRaw=readSuffix("20260922113000_jurisdiction_depth_integrity_view.sql")
 if(createHash('sha1').update('blob '+oldIntegrityRaw.length+'\0').update(oldIntegrityRaw).digest('hex')!=="5c3e2170b1973bef00d56ba7baaa750652759265")throw Error('historical integrity view changed')
 const integritySource=readSuffix(integrityFile).toString('utf8')
 const integrityStart=integritySource.indexOf(integrityPatch.anchor)
 const integrityEnd=integritySource.indexOf('create or replace view public.v_jurisdiction_depth_research_queue',integrityStart)
 if(integrityStart<0||integrityEnd<=integrityStart)throw Error('integrity view boundary mismatch')
 const remapIntegrity=s=>s.replaceAll('public.','hv002_integrity_fixture.')
 const originalIntegrity=remapIntegrity(integritySource.slice(integrityStart,integrityEnd))
 const fixedIntegrity=remapIntegrity(integritySource.slice(integrityStart,integrityEnd).replace(integrityPatch.anchor,()=>integrityPatch.replacement))
 const guardIntegrity=remapIntegrity(integrityPatch.replacement.slice(0,integrityPatch.replacement.indexOf(integrityPatch.anchor)))
 const gateStart=integritySource.indexOf('create or replace view public.v_depth_evidence_gate')
 const gateEnd=integritySource.indexOf('grant select on public.v_jurisdiction_depth_integrity',gateStart)
 if(gateStart<0||gateEnd<=gateStart)throw Error('integrity gate boundary mismatch')
 const actualGate=remapIntegrity(integritySource.slice(gateStart,gateEnd))
 console.log(String.raw`
 begin;
 create schema hv002_integrity_fixture;
 create table hv002_integrity_fixture.v_jurisdiction_data_depth(jurisdiction_key text,country_name text,jurisdiction_level text);
 create table hv002_integrity_fixture.jurisdiction_dimension_coverage(jurisdiction_key text,dimension_key text,status text,applicability text);
 create table hv002_integrity_fixture.jurisdiction_data_depth_dimension_state(jurisdiction_key text,dimension_key text,applicability text,status text,evidence_count bigint,primary_source_count bigint,contract_version text);
 create table hv002_integrity_fixture.jurisdiction_depth_evidence(jurisdiction_key text,dimension_key text,evidence_state text,negative_evidence boolean,freshness_deadline timestamptz);
 create table hv002_integrity_fixture.jurisdiction_depth_research_queue(jurisdiction_key text,dimension_key text,status text);
 insert into hv002_integrity_fixture.v_jurisdiction_data_depth values ('EC','Ecuador','national');
 insert into hv002_integrity_fixture.jurisdiction_dimension_coverage values ('EC','country_intel','open','applicable');
 insert into hv002_integrity_fixture.jurisdiction_data_depth_dimension_state values ('EC','country_intel','unknown','open',0,0,'2026-09-23.v2');
 `+remapIntegrity(oldIntegrityRaw.toString('utf8'))+String.raw`
 create view hv002_integrity_fixture.dependent as select country_name from hv002_integrity_fixture.v_jurisdiction_depth_integrity;
 do $negative$
 begin
   begin
     execute $old$`+originalIntegrity+String.raw`$old$;
     raise exception 'original incompatible view transition not reproduced';
   exception when invalid_table_definition then null; end;
   begin
     execute $guard$`+guardIntegrity+String.raw`$guard$;
     raise exception 'dependent view was not protected';
   exception when dependent_objects_still_exist then null; end;
   if (select count(*) from hv002_integrity_fixture.dependent)<>1 then raise exception 'dependent view lost'; end if;
 end
 $negative$;
 drop view hv002_integrity_fixture.dependent restrict;
 `+fixedIntegrity+'\n'+actualGate+'\n'+fixedIntegrity+String.raw`
 grant select on hv002_integrity_fixture.v_jurisdiction_depth_integrity to anon,authenticated;
 do $verify$
 begin
   if (select count(*) from hv002_integrity_fixture.v_jurisdiction_depth_integrity where evidence_integrity_state='research_required')<>1
   or (select gate from hv002_integrity_fixture.v_depth_evidence_gate)<>'HOLD'
   or not has_table_privilege('anon','hv002_integrity_fixture.v_jurisdiction_depth_integrity','SELECT')
   or not exists(select 1 from pg_catalog.pg_class c cross join lateral pg_catalog.pg_options_to_table(c.reloptions) o where c.oid='hv002_integrity_fixture.v_jurisdiction_depth_integrity'::regclass and o.option_name='security_invoker' and o.option_value='true')
   then raise exception 'integrity view contract failed'; end if;
 end
 $verify$;
 rollback;
 \echo HV002_INTEGRITY_VIEW_COMPATIBILITY=PASS
 `)

 // Exact legacy queue/store table definitions and original V2 queue upsert.
 const versionFiles=["20260924130001_full_depth_v2_capture_control_plane.sql","20260924130500_full_depth_v2_capture_control_plane.sql"]
 const versionPatches=planHV002CaptureVersionCompatibility({migrationFiles:versionFiles,readFile:readSuffix})
 if(versionPatches.length!==2)throw Error('capture version coverage mismatch')
 const legacyQueueRaw=readSuffix("20260923130000_authoritative_full_depth_capture_queue.sql")
 const legacyStoreRaw=readSuffix("20260923131000_authoritative_full_depth_evidence_store.sql")
 const blobHash=raw=>createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')
 if(blobHash(legacyQueueRaw)!=='e28cdcd3a236562d77942c12985081c8eb879370'||blobHash(legacyStoreRaw)!=='b836402c04bb28e18c1e6c9380bc9badda9d0025')throw Error('legacy capture DDL changed')
 const legacyQueueSql=legacyQueueRaw.toString('utf8')
 const legacyStoreSql=legacyStoreRaw.toString('utf8')
 const oldQueueEnd=legacyQueueSql.indexOf('insert into public.jurisdiction_data_depth_capture_jobs')
 const oldStoreEnd=legacyStoreSql.indexOf('alter table public.jurisdiction_data_depth_evidence enable row level security')
 if(oldQueueEnd<0||oldStoreEnd<0)throw Error('legacy capture boundaries changed')
 const remapVersion=s=>s.replaceAll('public.','hv002_version_fixture.')
 const versionSource=readSuffix(versionFiles[0]).toString('utf8')
 const versionEnd=versionSource.indexOf('create table if not exists public.jurisdiction_data_depth_applicability_evidence')
 if(versionEnd<0)throw Error('version fixture boundary changed')
 const versionOriginal=remapVersion(versionSource.slice(0,versionEnd))
 const versionFixed=remapVersion(versionSource.slice(0,versionEnd).replace(versionPatches[0].anchor,()=>versionPatches[0].replacement))
 console.log(String.raw`
 begin;
 create schema hv002_version_fixture;
 create table hv002_version_fixture.countries(iso_alpha2 text primary key);
 create table hv002_version_fixture.jurisdiction_data_depth_dimensions(dimension_key text primary key,contract_version text not null);
 create table hv002_version_fixture.source_registry(id uuid primary key);
 create table hv002_version_fixture.source_snapshots(id uuid primary key);
 insert into hv002_version_fixture.countries select 'C'||i from generate_series(1,291) i;
 insert into hv002_version_fixture.jurisdiction_data_depth_dimensions select 'D'||i,'2026-09-23.v2' from generate_series(1,32) i;
 `+remapVersion(legacyQueueSql.slice(0,oldQueueEnd))+'\n'+remapVersion(legacyStoreSql.slice(0,oldStoreEnd))+String.raw`
 insert into hv002_version_fixture.jurisdiction_data_depth_capture_jobs(jurisdiction_key,dimension_key)
 select c.iso_alpha2,d.dimension_key from hv002_version_fixture.countries c cross join hv002_version_fixture.jurisdiction_data_depth_dimensions d;
 update hv002_version_fixture.jurisdiction_data_depth_capture_jobs set status='blocked',attempts=3 where jurisdiction_key='C1' and dimension_key='D1';
 create temporary table hv002_version_before as select id,jurisdiction_key,dimension_key,status,attempts from hv002_version_fixture.jurisdiction_data_depth_capture_jobs;
 do $negative_version$
 begin
   begin
     execute $historical$`+versionOriginal+String.raw`$historical$;
     raise exception 'original missing contract_version not reproduced';
   exception when undefined_column then null; end;
 end
 $negative_version$;
 `+versionFixed+'\n'+versionFixed+String.raw`
 do $verify_version$
 begin
   if (select count(*) from hv002_version_fixture.jurisdiction_data_depth_capture_jobs where contract_version='2026-09-23.v2')<>9312
   or exists(select id,jurisdiction_key,dimension_key,status,attempts from hv002_version_before except select id,jurisdiction_key,dimension_key,status,attempts from hv002_version_fixture.jurisdiction_data_depth_capture_jobs)
   or (select count(*) from pg_catalog.pg_attribute where attrelid in ('hv002_version_fixture.jurisdiction_data_depth_capture_jobs'::regclass,'hv002_version_fixture.jurisdiction_data_depth_evidence'::regclass) and attname='contract_version' and attnotnull and not attisdropped)<>2
   or pg_catalog.pg_get_indexdef('hv002_version_fixture.jurisdiction_data_depth_capture_jobs_status_idx'::regclass,1,true)<>'contract_version'
   then raise exception 'versioned capture contract failed'; end if;
 end
 $verify_version$;
 rollback;
 \echo HV002_CAPTURE_VERSION_COMPATIBILITY=PASS
 `)

 // Native historical FK and citation-trigger regression with exact pathway DDL.
 const latePathFiles=["20260925081500_primary_vu_hemp_medical_enrichment.sql","20260925090000_primary_ml_law83_14_enrichment.sql"]
 const latePathPatches=planHV002LatePathwayIdentity({migrationFiles:latePathFiles,readFile:readSuffix})
 if(latePathPatches.length!==2)throw Error('late pathway coverage mismatch')
 const lateSchema=s=>s.replaceAll('public.','hv002_late_path_fixture.')
 const oldLate=lateSchema(latePathPatches[0].anchor.split(';\n')[0]+';')
 const fixedLate=latePathPatches.map(p=>lateSchema(p.replacement)).join('\n')
 console.log(String.raw`
 begin;
 create schema hv002_late_path_fixture;
 create table hv002_late_path_fixture.countries(id uuid primary key default gen_random_uuid(),iso_alpha2 text unique not null);
 insert into hv002_late_path_fixture.countries(iso_alpha2) values ('VU'),('ML');
 `+schemaSql.replaceAll('hv002_path_fixture.','hv002_late_path_fixture.')+String.raw`
 do $negative_late$
 begin
   begin
     execute $historical$`+oldLate+String.raw`$historical$;
     raise exception 'original country FK failure not reproduced';
   exception when foreign_key_violation then null; end;
   if exists(select 1 from hv002_late_path_fixture.regulatory_pathways) then raise exception 'failed insertion changed rows'; end if;
 end
 $negative_late$;
 `+fixedLate+'\n'+fixedLate+String.raw`
 do $verify_late$
 begin
   if (select count(*) from hv002_late_path_fixture.regulatory_pathways)<>2
   or (select count(*) from hv002_late_path_fixture.regulatory_citations)<>2
   or (select count(*) from hv002_late_path_fixture.regulatory_pathways where verification='verified')<>2
   or exists(select 1 from hv002_late_path_fixture.regulatory_pathways p join hv002_late_path_fixture.countries c on c.id=p.country_id where p.iso_alpha2<>c.iso_alpha2)
   then raise exception 'late pathway identity or citation contract failed'; end if;
 end
 $verify_late$;
 rollback;
 \echo HV002_LATE_PATHWAY_IDENTITY_CONTRACT=PASS
 `)

 // Actual heatmap inserts and historical unique index. Includes overlaps
 // between initial subnational publication and rehydration, without fake refresh.
 const heatmapFiles=["20260925200000_publish_heatmap_au_de_subnational.sql","20260925210000_publish_heatmap_national_tranche2.sql","20260925220000_rehydrate_heatmap_us_ca_au_de.sql"]
 const heatmapPatches=planHV002HeatmapEvidenceCompatibility({migrationFiles:heatmapFiles,readFile:readSuffix})
 if(heatmapPatches.length!==3)throw Error('heatmap patch coverage mismatch')
 const heatmapSchema=s=>s.replaceAll('public.regulatory_market_access_evidence','hv002_heatmap_fixture.evidence')
 const heatmapPairs=heatmapPatches.map(p=>[...p.anchor.matchAll(/^\s*\('(hv-(?:heatmap|rehydrate)-[^']+)','([A-Z]{2}(?:-[A-Z0-9]{2,3})?)','[^']+',/gm)].map(m=>[m[2],m[1]]))
 const heatmapIsos=[...new Set(heatmapPairs.flat().map(p=>p[0]))]
 const heatmapOldValues=heatmapIsos.map(iso=>"('old-"+iso+"','"+iso+"',true,null)").join(',')
 const heatmapSQL=heatmapPatches.map(p=>heatmapSchema(p.replacement)).join('\n')
 const heatmapOld=heatmapSchema(heatmapPatches[1].anchor)
 const heatmapExpected=new Map(heatmapPairs.flat())
 const heatmapExpectedValues=[...heatmapExpected].map(([iso,key])=>"('"+iso+"','"+key+"')").join(',')
 console.log(String.raw`
 begin;
 create schema hv002_heatmap_fixture;
 create table hv002_heatmap_fixture.evidence(evidence_key text primary key,jurisdiction_iso2 text not null,tier text,rationale text,authority_name text,authority_url text,source_effective_date date,verified_at timestamptz,expires_at timestamptz,active boolean,parent_iso2 text);
 `+heatmapSchema(indexDDL[0])+String.raw`
 insert into hv002_heatmap_fixture.evidence(evidence_key,jurisdiction_iso2,active,parent_iso2) values `+heatmapOldValues+String.raw`,('inherited-cl','CL',true,'ZZ'),('inherited-au','AU-ACT',true,'AU'),('unrelated','ZA',true,null);
 do $negative_heatmap$
 begin
   begin
     execute $historical$`+heatmapOld+String.raw`$historical$;
     raise exception 'original unique violation not reproduced';
   exception when unique_violation then null; end;
 end
 $negative_heatmap$;
 `+heatmapSQL+'\n'+heatmapSQL+String.raw`
 do $verify_heatmap$
 begin
   if exists(select 1 from (values `+heatmapExpectedValues+String.raw`) expected(iso,evidence_key) where not exists(select 1 from hv002_heatmap_fixture.evidence e where e.jurisdiction_iso2=expected.iso and e.evidence_key=expected.evidence_key and e.active and e.parent_iso2 is null))
   or exists(select 1 from hv002_heatmap_fixture.evidence where evidence_key like 'old-%' and active)
   or (select count(*) from hv002_heatmap_fixture.evidence where evidence_key in ('inherited-cl','inherited-au','unrelated') and active)<>3
   or (select count(*) from hv002_heatmap_fixture.evidence where active and parent_iso2 is null)<> `+String(heatmapExpected.size+1)+String.raw`
   then raise exception 'heatmap direct evidence contract failed'; end if;
 end
 $verify_heatmap$;
 rollback;
 \echo HV002_HEATMAP_EVIDENCE_COMPATIBILITY=PASS
 `)

// Native FO/GL regression against the historical evidence and claim DDL.
// Only the disposable fixture is mutated. The original missing-column error,
// replacement FK, uniqueness, identity guards, retained rows and rerun are tested.
const foGlFile='20260926032000_repair_fo_gl_regulatory_evidence_fk.sql'
const [foGlPatch]=planHV002FoGlEvidenceCompatibility({migrationFiles:[foGlFile],readFile:readSuffix})
if(!foGlPatch)throw Error('FO/GL patch missing')
let foGlTamperRejected=false
try{planHV002FoGlEvidenceCompatibility({migrationFiles:[foGlFile],readFile:f=>Buffer.concat([readSuffix(f),Buffer.from('changed')])})}
catch(e){if(!String(e).includes('source hash mismatch'))throw e;foGlTamperRejected=true}
if(!foGlTamperRejected)throw Error('FO/GL source tampering not rejected')
const foEvidenceRaw=readSuffix('20260831130000_evidence_backed_market_access_authority.sql')
const foEvidenceAlterRaw=readSuffix('20260923060000_jurisdiction_evidence_depth_291.sql')
for(const [raw,hash] of [[foEvidenceRaw,'65887982164ecb31ad9d2bfe7e5fdc371be08f78'],[foEvidenceAlterRaw,'8f0d763dd859003e52a43cfb46a7d58882dd62ee']]){
  if(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')!==hash)throw Error('FO/GL historical evidence DDL source changed')
}
const foEvidenceDDL=foEvidenceRaw.toString('utf8').match(/create table if not exists public\.regulatory_market_access_evidence \([\s\S]*?\n\);/)
const foEvidenceAlter=foEvidenceAlterRaw.toString('utf8').match(/alter table public\.regulatory_market_access_evidence\n[\s\S]*?;/)
if(!foEvidenceDDL||!foEvidenceAlter)throw Error('FO/GL evidence fixture DDL unavailable')
const mapFo=s=>s.replaceAll('public.','hv002_fo_gl_fixture.')
const fixedFo=mapFo(foGlPatch.replacement)
const oldFo=mapFo(foGlPatch.anchor.split('\n\ninsert into public.regulatory_market_access_claims(')[0])
console.log(String.raw`
begin;
create schema hv002_fo_gl_fixture;
create table hv002_fo_gl_fixture.countries(iso_alpha2 text primary key);
insert into hv002_fo_gl_fixture.countries values ('FO'),('GL'),('DK');
`+mapFo(foEvidenceDDL[0])+'\n'+mapFo(foEvidenceAlter[0])+'\n'+mapFo(indexDDL[0])+'\n'+mapFo(claimDDL[0])+String.raw`
insert into hv002_fo_gl_fixture.regulatory_market_access_evidence
(evidence_key,jurisdiction_iso2,tier,rationale,authority_name,authority_url,verified_at,expires_at,parent_iso2,inheritance_scope,active)
values ('old-fo','FO','medical_limited_trade','fixture','fixture','https://fixture.invalid','2026-01-01','2027-01-01',null,null,true),
('old-gl','GL','medical_limited_trade','fixture','fixture','https://fixture.invalid','2026-01-01','2027-01-01',null,null,true),
('inherited-fo','FO','medical_limited_trade','fixture','fixture','https://fixture.invalid','2026-01-01','2027-01-01','DK','national_licensed_pathway',true),
('unrelated-dk','DK','medical_limited_trade','fixture','fixture','https://fixture.invalid','2026-01-01','2027-01-01',null,null,true);
insert into hv002_fo_gl_fixture.regulatory_market_access_claims(evidence_key,jurisdiction_iso2,claim_key,claim_text,product_class,jurisdiction_scope,authority_name,authority_url)
values ('old-fo','FO','primary-evidence-claim:hv-mkt-complete-fo-20260913','fixture','any','jurisdiction','fixture','https://fixture.invalid');
do $negative_fo$
begin
  begin
    execute $original$`+oldFo+String.raw`$original$;
    raise exception 'original missing evidence_status column not reproduced';
  exception when undefined_column then
    if sqlerrm not like '%evidence_status%' then raise; end if;
  end;
  if (select count(*) from hv002_fo_gl_fixture.regulatory_market_access_evidence where active)<>4 then
    raise exception 'original failed insert changed history';
  end if;
end
$negative_fo$;
`+fixedFo+'\n'+fixedFo+String.raw`
do $verify_fo$
begin
  if (select count(*) from hv002_fo_gl_fixture.regulatory_market_access_evidence)<>6
    or (select count(*) from hv002_fo_gl_fixture.regulatory_market_access_evidence where evidence_key in ('old-fo','old-gl') and not active)<>2
    or (select count(*) from hv002_fo_gl_fixture.regulatory_market_access_evidence where evidence_key in ('inherited-fo','unrelated-dk') and active)<>2
    or (select count(*) from hv002_fo_gl_fixture.regulatory_market_access_evidence where evidence_key in ('hv-mkt-complete-fo-20260913','hv-mkt-complete-gl-20260913') and active and parent_iso2 is null)<>2
    or (select count(*) from hv002_fo_gl_fixture.regulatory_market_access_claims c join hv002_fo_gl_fixture.regulatory_market_access_evidence e on e.evidence_key=c.evidence_key and e.jurisdiction_iso2=c.jurisdiction_iso2 where c.claim_key='primary-evidence-claim:'||e.evidence_key and c.evidence_status='verified' and c.product_class='any' and c.jurisdiction_scope='jurisdiction')<>2
    or not exists(select 1 from hv002_fo_gl_fixture.regulatory_market_access_evidence where evidence_key='hv-mkt-complete-fo-20260913' and source_effective_date=date '2026-05-26')
    or not exists(select 1 from hv002_fo_gl_fixture.regulatory_market_access_evidence where evidence_key='hv-mkt-complete-gl-20260913' and source_effective_date is null)
  then raise exception 'FO/GL evidence and claim identity contract failed'; end if;
end
$verify_fo$;
-- Reject mismatched claim identity before superseding an active evidence row.
do $negative_identity$
begin
  begin
    update hv002_fo_gl_fixture.regulatory_market_access_claims set jurisdiction_iso2='DK' where claim_key='primary-evidence-claim:hv-mkt-complete-fo-20260913';
    execute $guard$`+fixedFo.slice(0,fixedFo.indexOf('update hv002_fo_gl_fixture.regulatory_market_access_evidence'))+String.raw`$guard$;
    raise exception 'FO/GL mismatched claim identity unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm<>'HV002 incompatible FO/GL claim identity' then raise; end if;
  end;
end
$negative_identity$;
rollback;
\echo HV002_FO_GL_EVIDENCE_COMPATIBILITY=PASS
`)
