// Generate a transaction-scoped test fixture from hash-pinned canonical SQL.
// Never execute outside the disconnected runner.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { planHV002EvaluatorDependencies } from '../../scripts/prepare-production-faithful-migration-replay.mjs'
const root=process.argv[2]
if(!root)throw Error('repository root required')
const pinned=[
  ['20260923033000_evidence_snapshot_gate_002.sql','2d1650edc344a17b43025beb01cb09123c1590bf'],
  ['20260923034000_evidence_architecture_hardening_003.sql','e6d907e8836bd2a73b94be834f972a3172f43315'],
  ['20260923131000_authoritative_full_depth_evidence_store.sql','b836402c04bb28e18c1e6c9380bc9badda9d0025']
]
const sources=pinned.map(([name,expected])=>{
  const bytes=readFileSync(join(root,'supabase/migrations',name))
  const actual=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
  if(actual!==expected)throw Error('canonical dependency source changed: '+name)
  return bytes.toString('utf8')
})
function segment(src,begin,end){
  const start=src.indexOf(begin),stop=end?src.indexOf(end,start):src.indexOf(';',start)+1
  if(start<0||start!==src.lastIndexOf(begin)||stop<=start)throw Error('canonical dependency anchor mismatch')
  return src.slice(start,stop).trim().replaceAll('public.','hv002_dependency_fixture.')
}
const gate='create or replace view public.v_jurisdiction_verified_snapshot_gate'
const gate002=segment(sources[0],gate)
const gate003=segment(sources[1],gate)
const table=segment(sources[2],'create table if not exists public.jurisdiction_data_depth_evidence','create or replace view public.v_jurisdiction_data_depth_generic_evidence_gate')
const setup="\n\\set VERBOSITY default\nbegin;\ncreate schema hv002_dependency_fixture;\ncreate table hv002_dependency_fixture.countries(iso_alpha2 text primary key);\ncreate table hv002_dependency_fixture.jurisdiction_data_depth_dimensions(dimension_key text primary key);\ncreate table hv002_dependency_fixture.source_registry(id uuid primary key,source_url text);\ncreate table hv002_dependency_fixture.source_snapshots(id uuid primary key,source_id uuid,raw_html_hash text,captured_at timestamptz,fetch_status text,captured_text text,captured_url text);\ncreate table hv002_dependency_fixture.regulatory_market_access_evidence(evidence_key text,jurisdiction_iso2 text,authority_url text,source_snapshot_sha256 text);\ndo $verify$\nbegin\n  if to_regclass('hv002_dependency_fixture.jurisdiction_data_depth_evidence') is not null or\n     to_regclass('hv002_dependency_fixture.v_jurisdiction_verified_snapshot_gate') is not null\n  then raise exception 'unexpected dependency fixture baseline'; end if;\n  begin\n    execute 'select 1 from hv002_dependency_fixture.jurisdiction_data_depth_evidence';\n    raise exception 'missing evidence dependency not reproduced';\n  exception when undefined_table then null;\n  end;\nend\n$verify$;\n"
const assertions="\ndo $verify$\nbegin\n  if (select count(*) from hv002_dependency_fixture.jurisdiction_data_depth_evidence)<>0\n    or not (select relrowsecurity from pg_class where oid='hv002_dependency_fixture.jurisdiction_data_depth_evidence'::regclass)\n    or (select count(*) from pg_constraint where conrelid='hv002_dependency_fixture.jurisdiction_data_depth_evidence'::regclass and contype='f')<>4\n    or not has_table_privilege('anon','hv002_dependency_fixture.jurisdiction_data_depth_evidence','select')\n  then raise exception 'authentic evidence store constraints or grants not reproduced'; end if;\n  begin\n    execute 'select g.captured_url from hv002_dependency_fixture.v_jurisdiction_verified_snapshot_gate g';\n    raise exception 'missing captured_url not reproduced';\n  exception when undefined_column then null;\n  end;\n  if not exists(select 1 from pg_class c cross join lateral pg_options_to_table(c.reloptions) o where c.oid='hv002_dependency_fixture.v_jurisdiction_verified_snapshot_gate'::regclass and o.option_name='security_invoker' and o.option_value::boolean)\n  then raise exception 'snapshot gate is not invoker-rights'; end if;\n  begin\n    execute $canonical_gate003$"+gate003+"$canonical_gate003$;\n    raise exception 'incompatible replacement not reproduced';\n  exception when invalid_table_definition then null;\n  end;\n  if not exists(select 1 from information_schema.columns where table_schema='hv002_dependency_fixture' and table_name='v_jurisdiction_verified_snapshot_gate' and column_name='qualifying_snapshot') then\n    raise exception 'failed replacement altered original view';\n  end if;\nend\n$verify$;\nrollback;\n\\echo HV002_AUTHENTIC_FORWARD_DEPENDENCY_CONTRACT=PASS\n"

const correctionFiles = ['20260923001000_full_depth_dynamic_evaluator.sql', ...pinned.map(([name])=>name)]
const patches = planHV002EvaluatorDependencies({migrationFiles: correctionFiles, readFile: name => readFileSync(join(root,'supabase/migrations',name))})
const correctedSnapshot = patches[1].replacement.replaceAll('public.','hv002_dependency_fixture.')
const correctedMarket = segment(patches[2].replacement,'create or replace view public.v_jurisdiction_market_access_evidence_gate')
const correctedTable = table
const correctionAssertions = `
-- Apply the actual recovery projections, not hand-written replacements.
${correctedTable}
${correctedSnapshot}
${correctedMarket}
grant select on hv002_dependency_fixture.v_jurisdiction_verified_snapshot_gate to anon, authenticated;
grant select on hv002_dependency_fixture.v_jurisdiction_market_access_evidence_gate to anon, authenticated;
insert into hv002_dependency_fixture.source_registry values ('00000000-0000-0000-0000-000000000001','https://fixture.invalid/registered');
insert into hv002_dependency_fixture.source_snapshots values
('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001',repeat('a',64),now(),'success','fixture','https://fixture.invalid/captured'),
('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001',null,now(),'success','fixture','https://fixture.invalid/captured'),
('00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000001',repeat('a',64),now(),null,'fixture','https://fixture.invalid/captured'),
('00000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000001',repeat('a',64),now(),'error','fixture','https://fixture.invalid/captured');
insert into hv002_dependency_fixture.regulatory_market_access_evidence values
('matching','CA','https://fixture.invalid/registered',repeat('a',64)),
('mismatch','CA','https://fixture.invalid/wrong',repeat('a',64));
do $correction$
begin
  if (select count(*) from hv002_dependency_fixture.v_jurisdiction_verified_snapshot_gate where qualifying_snapshot)<>1
     or not exists(select 1 from hv002_dependency_fixture.v_jurisdiction_verified_snapshot_gate where qualifying_snapshot and captured_url='https://fixture.invalid/captured' and registered_source_url='https://fixture.invalid/registered')
  then raise exception 'snapshot qualification or URL identity incorrect'; end if;
  if not exists(select 1 from hv002_dependency_fixture.v_jurisdiction_market_access_evidence_gate where evidence_key='matching' and qualifying)
     or exists(select 1 from hv002_dependency_fixture.v_jurisdiction_market_access_evidence_gate where evidence_key='mismatch' and qualifying)
  then raise exception 'market-access qualification incorrect'; end if;
  if (select count(*) from hv002_dependency_fixture.jurisdiction_data_depth_evidence)<>0
     or not (select relrowsecurity from pg_class where oid='hv002_dependency_fixture.jurisdiction_data_depth_evidence'::regclass)
     or (select count(*) from pg_constraint where conrelid='hv002_dependency_fixture.jurisdiction_data_depth_evidence'::regclass and contype='f')<>4
  then raise exception 'evidence storage changed or fabricated'; end if;
  if (select count(*) from pg_class c cross join lateral pg_options_to_table(c.reloptions) o where c.oid in ('hv002_dependency_fixture.v_jurisdiction_verified_snapshot_gate'::regclass,'hv002_dependency_fixture.v_jurisdiction_market_access_evidence_gate'::regclass) and o.option_name='security_invoker' and o.option_value::boolean)<>2
  then raise exception 'gate invoker security missing'; end if;
  if not has_table_privilege('anon','hv002_dependency_fixture.v_jurisdiction_verified_snapshot_gate','select')
     or not has_table_privilege('authenticated','hv002_dependency_fixture.v_jurisdiction_market_access_evidence_gate','select')
  then raise exception 'gate read grants missing'; end if;
end
$correction$;
rollback;
\\echo HV002_EVALUATOR_DEPENDENCY_CORRECTION=PASS
`
process.stdout.write([setup,table,gate002,assertions.slice(0,assertions.indexOf('\nrollback;')),correctionAssertions].join('\n'))

