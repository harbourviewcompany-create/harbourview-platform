// Historical source inventory verification only. No SQL execution, no release approval.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
const digest=(algorithm,bytes)=>createHash(algorithm).update(bytes).digest('hex')
const sha=bytes=>digest('sha256',bytes)
const blob=bytes=>digest('sha1',Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes]))
const version=/^\d{14}$/
const hash=/^[a-f0-9]{64}$/
const gitHash=/^[a-f0-9]{40}$/
const allowed=/^supabase\/(?:migrations|release-controls\/recovered-migration-sources)\/[a-zA-Z0-9_.-]+\.sql$/
const archiveStatus='exact_live_ledger_source_archived_not_approved_for_replay_or_activation'
const classes=['byte_identical_source_present','same_name_different_body','source_not_present_by_hash_or_exact_name']
const sorted=(a,b)=>a<b?-1:a>b?1:0
function audit({source,drift,read}) {
  if(!Array.isArray(source.rows)||!Array.isArray(drift.entries))throw Error('invalid evidence inventory')
  const live=new Map()
  for(const d of drift.entries.filter(d=>d.side==='live_only')){
    if(!version.test(d.version)||live.has(d.version))throw Error('invalid or duplicate drift version')
    live.set(d.version,d)
  }
  if(live.size!==source.rows.length||live.size!==drift.entries.filter(d=>d.side==='live_only').length)throw Error('live-only coverage mismatch')
  const seen=new Set(),report=[],observedSummary={}
  const totals={exact:0,archived:0,different:0,missing:0,securityIdentityDifferent:0,semanticUnresolved:0}
  function readExact(path,row){
    if(typeof path!=='string'||!allowed.test(path))throw Error('invalid source path')
    const bytes=read(path)
    if(!Buffer.isBuffer(bytes)||bytes.length!==row.body_bytes||sha(bytes)!==row.sha256||blob(bytes)!==row.git_blob_sha)throw Error('source fingerprint mismatch: '+row.version)
  }
  for(const row of source.rows){
    if(!version.test(row.version)||seen.has(row.version)||!live.has(row.version))throw Error('invalid, duplicate or unmatched source version')
    seen.add(row.version)
    const d=live.get(row.version)
    if(row.name!==d.name||row.statement_count!==d.statement_count||!Number.isSafeInteger(row.body_bytes)||row.body_bytes<0||!hash.test(row.sha256)||!gitHash.test(row.git_blob_sha)||row.release_authorization!==false||!classes.includes(row.classification)||!Array.isArray(row.exact_matches)||!Array.isArray(row.name_candidates))throw Error('invalid source evidence: '+row.version)
    const summaryKey=(row.unreferenced?'strict_unreferenced':'referenced')+'/'+row.classification
    observedSummary[summaryKey]=(observedSummary[summaryKey]||0)+1
    let availability
    if(row.classification===classes[0]){
      if(!row.exact_matches.length||row.recovered_archive)throw Error('inconsistent exact source evidence')
      for(const p of row.exact_matches)readExact(p,row)
      totals.exact++;availability='exact_source_verified'
    }else{
      if(row.exact_matches.length)throw Error('inconsistent nonexact source evidence')
      if(row.classification===classes[1]){
        if(!row.name_candidates.length||row.recovered_archive)throw Error('invalid divergent source evidence')
        totals.different++;availability='body_comparison_required'
        if(d.provisional_domain==='security_or_identity')totals.securityIdentityDifferent++
      }else if(row.recovered_archive){
        const a=row.recovered_archive
        if(a.status!==archiveStatus||a.sha256!==row.sha256||!a.path.startsWith('supabase/release-controls/recovered-migration-sources/'))throw Error('invalid archive provenance')
        readExact(a.path,row)
        totals.archived++;availability='exact_archive_verified'
      }else{totals.missing++;availability='source_unavailable'}
    }
    // Byte identity alone cannot close semantic reconciliation. No status here
    // authorizes DDL, DML, activation, replay, or production promotion.
    totals.semanticUnresolved++
    report.push({version:row.version,availability,domain:d.provisional_domain,sourceSha256:row.sha256,semanticStatus:'requires_effect_and_authorization_review',releaseAuthorization:false})
  }
  if(seen.size!==live.size)throw Error('incomplete live-only coverage')
  if(JSON.stringify(Object.entries(observedSummary).sort())!==JSON.stringify(Object.entries(source.summary).sort()))throw Error('historical summary mismatch')
  report.sort((a,b)=>sorted(a.version,b.version))
  return {format:1,scope:'historical_source_inventory_not_semantic_or_release_certification',inventoryCount:report.length,...totals,releaseAuthorization:false,inventorySha256:sha(JSON.stringify(report))}
}
function selfTest(){
  const bytes=Buffer.from('select 1;\n')
  const path='supabase/migrations/20260101000000_example.sql'
  const row={version:'20260101000000',name:'example',statement_count:1,body_bytes:bytes.length,git_blob_sha:blob(bytes),sha256:sha(bytes),unreferenced:false,exact_matches:[path],name_candidates:[],classification:classes[0],release_authorization:false}
  const d={side:'live_only',version:row.version,name:row.name,statement_count:1,provisional_domain:'security_or_identity'}
  const input={source:{rows:[row],summary:{['referenced/'+classes[0]]:1}},drift:{entries:[d]},read:()=>bytes}
  const result=audit(input)
  assert.equal(result.exact,1);assert.equal(result.semanticUnresolved,1);assert.equal(result.releaseAuthorization,false)
  assert.throws(()=>audit({...input,read:()=>Buffer.from('changed')}))
  assert.throws(()=>audit({...input,drift:{entries:[]}}))
  assert.throws(()=>audit({...input,drift:{entries:[d,d]}}))
  assert.throws(()=>audit({...input,source:{...input.source,summary:{}}}))
  assert.throws(()=>audit({...input,source:{...input.source,rows:[{...row,release_authorization:true}]}}))
  assert.throws(()=>audit({...input,source:{...input.source,rows:[{...row,exact_matches:['../../private.sql']}]}}))
  const archive={path:'supabase/release-controls/recovered-migration-sources/20260101000000_example.sql',sha256:row.sha256,status:archiveStatus}
  const recovered={...row,classification:classes[2],exact_matches:[],recovered_archive:archive}
  const alternative={...input,source:{rows:[recovered],summary:{['referenced/'+classes[2]]:1}}}
  assert.equal(audit(alternative).archived,1)
  assert.throws(()=>audit({...alternative,source:{...alternative.source,rows:[{...recovered,recovered_archive:{...archive,status:'approved'}}]}}))
  assert.equal(audit({...alternative,source:{...alternative.source,rows:[{...recovered,recovered_archive:undefined}]}}).missing,1)
  console.log('HV002_HISTORICAL_INVENTORY_SELF_TEST=PASS')
}
if(process.argv[2]==='--self-test')selfTest()
else{
  const root=realpathSync(resolve(process.argv[2]||'.'))
  const evidence='docs/control/evidence/'
  const load=name=>JSON.parse(readFileSync(join(root,evidence,name),'utf8'))
  const read=path=>{
    const full=realpathSync(join(root,path))
    if(!full.startsWith(root+sep)||full!==join(root,path))throw Error('source path escapes repository or uses symlink')
    return readFileSync(full)
  }
  const result=audit({source:load('HV002_LIVE_MIGRATION_SOURCE_COMPARISON_20261205.json'),drift:load('HV002_MIGRATION_DRIFT_CLASSIFICATION_20261205.json'),read})
  console.log('HV002_HISTORICAL_INVENTORY='+JSON.stringify(result))
  console.log('HV002_HISTORICAL_INVENTORY_INTEGRITY=PASS')
}
