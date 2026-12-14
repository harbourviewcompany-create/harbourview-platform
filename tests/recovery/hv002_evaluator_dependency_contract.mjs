// Generate a transaction-scoped test fixture from hash-pinned canonical SQL.
// Never execute outside the disconnected runner.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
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
process.stdout.write([setup,table,gate002,assertions].join('\n'))
