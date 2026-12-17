// Reusable, fail-closed certification of *isolated replay*, not production.
// Consume the runner's exact markers, never raw SQL or database contents.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
const sha = v => createHash('sha256').update(v).digest('hex')
const required = [
  'HV002_CATALOG_FINGERPRINT_CONTRACT=PASS',
  'HV002_CHECKPOINT_SOURCE_STOPPED=PASS',
  'HV002_CHECKPOINT_SOURCE_RESTART_MATCH=PASS',
  'HV002_CHECKPOINT_COLD_CONTROL_STATE=PASS',
  'HV002_CHECKPOINT_SCHEMA_DATA_GLOBALS_LEDGER_MATCH=PASS',
  'HV002_CHECKPOINT_CATALOG_MATCH=PASS',
  'HV002_CHECKPOINT_ARCHIVE_VERIFIED=PASS',
  'HV002_CHECKPOINT_IDENTITY_REJECTION=PASS',
  'HV002_CHECKPOINT_REUSE_VERIFIED=PASS',
  'FULL_SCHEMA_REPLAY_SCHEMA_REPEATABILITY=PASS',
  'FULL_DATABASE_INDEPENDENT_COLD_RESTORE=PASS',
  'FULL_DATABASE_RESTORE_CRITICAL_DATA_MATCH=PASS',
  'FULL_DATABASE_RESTORE_SCHEMA_MATCH=PASS',
  'RECONSTRUCTED_DATABASE_RESTORE=PASS',
  'FULL_SCHEMA_REPLAY_REPEATABLE=PASS',
]
function certify({log,expected,commit,exitCode}){
  if(!Number.isSafeInteger(expected)||expected<1||!/^[a-f0-9]{40}$/.test(commit)||!Number.isInteger(exitCode)||exitCode<0||exitCode>255)throw Error('invalid certification input')
  const lines=log.split(/\r?\n/).map(l=>l.trim())
  const planned=lines.flatMap(l=>{const m=/^FULL_SCHEMA_REPLAY_PLANNED=(\d+)$/.exec(l);return m?[Number(m[1])]:[]})
  const attempts=lines.flatMap(l=>{const m=/^FULL_SCHEMA_REPLAY_APPLIED attempt=([12]) count=(\d+)$/.exec(l);return m?[{attempt:Number(m[1]),count:Number(m[2])}]:[]})
  const failures=lines.flatMap(l=>{const m=/^FULL_SCHEMA_REPLAY_FAILED attempt=([12]) applied=(\d+) file=(\d{14}_[a-zA-Z0-9_.-]+\.sql)$/.exec(l);return m?[{attempt:Number(m[1]),applied:Number(m[2]),file:m[3]}]:[]})
  const missing=required.filter(marker=>!lines.includes(marker))
  const blocked=lines.some(l=>/^(?:HV002_CHECKPOINT_(?:BLOCKED|VERIFICATION_FAILED|NEGATIVE_TEST_FAILED|REUSE_TEST_FAILED)|FULL_SCHEMA_REPLAY_BLOCKED|FULL_DATABASE_RESTORE_BLOCKED)=/.test(l))
  const completeAttempts=attempts.length===2&&attempts[0].attempt===1&&attempts[1].attempt===2&&attempts.every(a=>a.count===expected)
  const checkpointChecks=['HV002_CHECKPOINT_COLD_CONTROL_STATE=PASS','HV002_CHECKPOINT_SCHEMA_DATA_GLOBALS_LEDGER_MATCH=PASS','HV002_CHECKPOINT_CATALOG_MATCH=PASS','HV002_CATALOG_FINGERPRINT_CONTRACT=PASS'].every(m=>lines.filter(l=>l===m).length>=2)
  const attempt1=lines.indexOf('FULL_SCHEMA_REPLAY_APPLIED attempt=1 count='+expected)
  const attempt2=lines.indexOf('FULL_SCHEMA_REPLAY_APPLIED attempt=2 count='+expected)
  const ordered=required.every((m,i)=>i===0||lines.indexOf(m)>lines.indexOf(required[i-1]))&&
    lines.indexOf('FULL_SCHEMA_REPLAY_PLANNED='+expected)<lines.indexOf(required[0])&&
    lines.indexOf('HV002_CHECKPOINT_REUSE_VERIFIED=PASS')<attempt1&&attempt1<attempt2&&
    attempt2<lines.indexOf('FULL_SCHEMA_REPLAY_SCHEMA_REPEATABILITY=PASS')
  const ledgerProofs=lines.flatMap((l,index)=>{
    if(!l.startsWith('HV002_LEDGER_PROOF='))return []
    try{return [{index,value:JSON.parse(l.slice('HV002_LEDGER_PROOF='.length))}]}catch{return [{index,value:null}]}
  })
  const hash=/^[a-f0-9]{64}$/
  const proofValid=p=>p&&p.format===1&&p.scope==='isolated_replay_ledger_not_historical_equivalence'&&p.mode==='clean'&&p.count===expected&&p.executedCount===expected&&p.offset===0&&
    Number.isSafeInteger(p.extraLedgerRows)&&p.extraLedgerRows>=0&&['planSha256','executionSha256','ledgerSha256','extraLedgerSha256'].every(k=>hash.test(p[k]||''))
  const ledgerMatch=ledgerProofs.length===2&&ledgerProofs.every(x=>proofValid(x.value))&&
    ledgerProofs[0].value.attempt===1&&ledgerProofs[1].value.attempt===2&&
    ledgerProofs[0].index<attempt1&&ledgerProofs[1].index>attempt1&&ledgerProofs[1].index<attempt2&&
    ['planSha256','executionSha256','ledgerSha256','extraLedgerSha256','extraLedgerRows'].every(k=>ledgerProofs[0].value[k]===ledgerProofs[1].value[k])&&
    ledgerProofs.every(x=>x.value.planSha256===x.value.executionSha256)
  const evaluatorGates=lines.flatMap((l,i)=>l==='HV002_FINAL_EVALUATOR_SEMANTICS=PASS'?[i]:[])
  const evaluatorMatch=evaluatorGates.length===2&&evaluatorGates[0]<attempt1&&evaluatorGates[1]>attempt1&&evaluatorGates[1]<attempt2
  // Every clean replay must exercise both the native SQL and real HTTP application paths.
  const locations=marker=>lines.flatMap((l,i)=>l===marker?[i]:[])
  const sqlGates=locations('HV002_APPLICATION_DATABASE_CONTRACT=PASS')
  const httpGates=locations('HV002_GLOBE_HTTP_CONTRACT=PASS')
  const restoredSql=locations('HV002_RESTORED_APPLICATION_DATABASE_CONTRACT=PASS')
  const restoredHttp=locations('HV002_RESTORED_GLOBE_HTTP_CONTRACT=PASS')
  const coldBoundary=lines.indexOf('FULL_DATABASE_INDEPENDENT_COLD_RESTORE=PASS')
  const applicationMatch=sqlGates.length===2&&httpGates.length===3&&restoredSql.length===1&&restoredHttp.length===1&&
    evaluatorGates[0]<sqlGates[0]&&sqlGates[0]<httpGates[0]&&httpGates[0]<attempt1&&
    attempt1<evaluatorGates[1]&&evaluatorGates[1]<sqlGates[1]&&sqlGates[1]<httpGates[1]&&httpGates[1]<attempt2&&
    attempt2<restoredSql[0]&&restoredSql[0]<httpGates[2]&&httpGates[2]<restoredHttp[0]&&restoredHttp[0]<coldBoundary
  const finalColdGates=lines.flatMap((l,i)=>l==='FULL_DATABASE_INDEPENDENT_COLD_RESTORE=PASS'?[i]:[])
  const finalProofs=lines.flatMap((l,index)=>{
    if(!l.startsWith('HV002_FINAL_RESTORE_PROOF='))return []
    try{return [{index,value:JSON.parse(l.slice('HV002_FINAL_RESTORE_PROOF='.length))}]}catch{return [{index,value:null}]}
  })
  const finalProof=finalProofs[0]?.value
  const finalProofMatch=finalProofs.length===1&&finalProof&&finalProof.format===1&&finalProof.scope==='complete_isolated_cold_restore_not_hosted_recovery'&&finalProof.prefixCount===expected&&
    ['prefixSha256','checkpointIdentitySha256','archiveSha256','clusterFingerprintSha256','criticalSha256','evaluatorSha256'].every(k=>hash.test(finalProof[k]||''))&&
    finalProofs[0].index>attempt2&&finalProofs[0].index>lines.indexOf('FULL_SCHEMA_REPLAY_SCHEMA_REPEATABILITY=PASS')&&finalProofs[0].index<finalColdGates[0]
  const finalColdMatch=!!finalProofMatch&&finalColdGates.length===1&&finalColdGates[0]>attempt2&&
    finalColdGates[0]>lines.indexOf('FULL_SCHEMA_REPLAY_SCHEMA_REPEATABILITY=PASS')&&
    finalColdGates[0]<lines.indexOf('FULL_DATABASE_RESTORE_CRITICAL_DATA_MATCH=PASS')
  const planMatch=planned.length===1&&planned[0]===expected
  const passed=exitCode===0&&planMatch&&completeAttempts&&!missing.length&&checkpointChecks&&ordered&&ledgerMatch&&evaluatorMatch&&applicationMatch&&finalColdMatch&&!blocked&&!failures.length
  return {format:1,scope:'isolated_recovery_not_production',commit,expectedMigrations:expected,runnerExitCode:exitCode,transcriptSha256:sha(log),
    status:passed?'passed':'blocked',planMatch,completeAttempts,checkpointChecks,orderedGates:ordered,explicitBlocker:blocked,
    applicationMatch,finalColdMatch,finalRestoreProof:finalColdMatch?finalProof:null,evaluatorMatch,ledgerMatch,ledgerProof:ledgerMatch?{planSha256:ledgerProofs[0].value.planSha256,ledgerSha256:ledgerProofs[0].value.ledgerSha256,extraLedgerRows:ledgerProofs[0].value.extraLedgerRows,extraLedgerSha256:ledgerProofs[0].value.extraLedgerSha256}:null,
    attempts,failures:failures.filter(f=>f.applied>=0&&f.applied<expected),missingGates:missing}
}
function selfTest(){
  const finalStart=required.indexOf('FULL_SCHEMA_REPLAY_SCHEMA_REPEATABILITY=PASS')
  const proof=attempt=>'HV002_LEDGER_PROOF='+JSON.stringify({format:1,scope:'isolated_replay_ledger_not_historical_equivalence',attempt,mode:'clean',count:3,executedCount:3,offset:0,planSha256:'a'.repeat(64),executionSha256:'a'.repeat(64),ledgerSha256:'b'.repeat(64),extraLedgerRows:0,extraLedgerSha256:'c'.repeat(64)})
  const restoreProof='HV002_FINAL_RESTORE_PROOF='+JSON.stringify({format:1,scope:'complete_isolated_cold_restore_not_hosted_recovery',prefixCount:3,prefixSha256:'a'.repeat(64),checkpointIdentitySha256:'b'.repeat(64),archiveSha256:'c'.repeat(64),clusterFingerprintSha256:'d'.repeat(64),criticalSha256:'e'.repeat(64),evaluatorSha256:'f'.repeat(64)})
  const log=['FULL_SCHEMA_REPLAY_PLANNED=3',...required.slice(0,finalStart),
    'HV002_CHECKPOINT_COLD_CONTROL_STATE=PASS','HV002_CHECKPOINT_SCHEMA_DATA_GLOBALS_LEDGER_MATCH=PASS','HV002_CHECKPOINT_CATALOG_MATCH=PASS',
    'HV002_FINAL_EVALUATOR_SEMANTICS=PASS','HV002_APPLICATION_DATABASE_CONTRACT=PASS','HV002_GLOBE_HTTP_CONTRACT=PASS',proof(1),'FULL_SCHEMA_REPLAY_APPLIED attempt=1 count=3','HV002_CATALOG_FINGERPRINT_CONTRACT=PASS','HV002_FINAL_EVALUATOR_SEMANTICS=PASS','HV002_APPLICATION_DATABASE_CONTRACT=PASS','HV002_GLOBE_HTTP_CONTRACT=PASS',proof(2),'FULL_SCHEMA_REPLAY_APPLIED attempt=2 count=3',...required.slice(finalStart).flatMap(m=>m==='FULL_DATABASE_INDEPENDENT_COLD_RESTORE=PASS'?['HV002_RESTORED_APPLICATION_DATABASE_CONTRACT=PASS','HV002_GLOBE_HTTP_CONTRACT=PASS','HV002_RESTORED_GLOBE_HTTP_CONTRACT=PASS',restoreProof,m]:[m])].join('\n')
  const input={log,expected:3,commit:'a'.repeat(40),exitCode:0}
  assert.equal(certify(input).status,'passed')
  for(const variant of [
    {...input,exitCode:1},
    {...input,log:log.replace('HV002_APPLICATION_DATABASE_CONTRACT=PASS','')},
    {...input,log:log.replace('HV002_GLOBE_HTTP_CONTRACT=PASS','')},
    {...input,log:log.replace('HV002_RESTORED_APPLICATION_DATABASE_CONTRACT=PASS','')},
    {...input,log:log.replace('HV002_RESTORED_GLOBE_HTTP_CONTRACT=PASS','')},
    {...input,log:log+'\nHV002_GLOBE_HTTP_CONTRACT=PASS'},
    {...input,log:log.replace('HV002_RESTORED_GLOBE_HTTP_CONTRACT=PASS','').concat('\nHV002_RESTORED_GLOBE_HTTP_CONTRACT=PASS')},
    {...input,expected:4},
    {...input,log:log.replace(restoreProof,'')},
    {...input,log:log+'\n'+restoreProof},
    {...input,log:log.replace(restoreProof,restoreProof.replace('"prefixCount":3','"prefixCount":2'))},
    {...input,log:log.replace('FULL_DATABASE_INDEPENDENT_COLD_RESTORE=PASS','')},
    {...input,log:log+'\nFULL_DATABASE_INDEPENDENT_COLD_RESTORE=PASS'},
    {...input,log:log.replace('FULL_DATABASE_INDEPENDENT_COLD_RESTORE=PASS','').replace('FULL_SCHEMA_REPLAY_APPLIED attempt=1 count=3','FULL_DATABASE_INDEPENDENT_COLD_RESTORE=PASS\nFULL_SCHEMA_REPLAY_APPLIED attempt=1 count=3')},
    {...input,log:log.replace('HV002_FINAL_EVALUATOR_SEMANTICS=PASS','')},
    {...input,log:log+'\nHV002_FINAL_EVALUATOR_SEMANTICS=PASS'},
    {...input,log:log.replace(proof(2),'')},
    {...input,log:log.replace(proof(2),proof(2).replace('b'.repeat(64),'d'.repeat(64)))},
    {...input,log:log.replace(proof(2),proof(2).replace('"mode":"clean"','"mode":"restored"'))},
    {...input,log:log.replace(proof(2),proof(1))},
    {...input,log:log.replace('FULL_SCHEMA_REPLAY_APPLIED attempt=2 count=3','FULL_SCHEMA_REPLAY_APPLIED attempt=1 count=3')},
    {...input,log:log.replace('FULL_DATABASE_RESTORE_SCHEMA_MATCH=PASS','')},
    {...input,log:log+'\nHV002_CHECKPOINT_BLOCKED=example'},
    {...input,log:log+'\nFULL_SCHEMA_REPLAY_FAILED attempt=1 applied=2 file=20260101000000_test.sql'},
    {...input,log:log.replace('HV002_CHECKPOINT_COLD_CONTROL_STATE=PASS','')},
    {...input,log:log.replace('HV002_CHECKPOINT_CATALOG_MATCH=PASS','')},
    {...input,log:log.replace('HV002_CATALOG_FINGERPRINT_CONTRACT=PASS','')},
    {...input,log:log.replace('HV002_CHECKPOINT_IDENTITY_REJECTION=PASS','').concat('\nHV002_CHECKPOINT_IDENTITY_REJECTION=PASS')},
  ])assert.equal(certify(variant).status,'blocked')
  assert.throws(()=>certify({...input,commit:'invalid'}))
  assert.ok(!JSON.stringify(certify({...input,log:log+'\nprivate row contents'})).includes('private row contents'))
  console.log('HV002_CERTIFICATION_SELF_TEST=PASS')
}
if(process.argv[2]==='--self-test')selfTest()
else{
  const [transcript,profilePath,commit,code]=process.argv.slice(2)
  if(!transcript||!profilePath||!/^\d{1,3}$/.test(code||''))throw Error('expected transcript, profile, commit, exit code')
  const profile=JSON.parse(readFileSync(profilePath,'utf8'))
  if(profile.format!==1)throw Error('unsupported profile')
  const report=certify({log:readFileSync(transcript,'utf8'),expected:profile.plannedMigrations,commit,exitCode:Number(code)})
  console.log('HV002_CERTIFICATION_RECEIPT='+JSON.stringify(report))
  if(report.status!=='passed')process.exitCode=1
}
