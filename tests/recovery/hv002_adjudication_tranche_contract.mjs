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
