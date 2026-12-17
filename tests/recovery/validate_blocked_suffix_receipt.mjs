// Validate exact source, checkpoint and the two-line sanitized failure receipt.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
const prefix='8b964bb520ee6a2671f1d683328fcab5e77f3c7520d1e16b04b50465ea6e947d'
const blob='286e62cbb63b77b23b9211ad8de53683d15ee0c4'
const sha=b=>createHash('sha256').update(b).digest('hex')
const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
function validate(profile,receipt,source,expectedBlob=blob){
  if(profile.plannedMigrations!==1229||profile.checkpoint?.count!==1206||profile.checkpoint?.prefixSha256!==prefix)throw Error('checkpoint_identity')
  if(gitBlob(source)!==expectedBlob)throw Error('source_identity')
  const lines=receipt.trimEnd().split(/\r?\n/)
  if(lines.length!==2||lines[0]!=='REPLAY_PREPARED_SQL_SHA256='+sha(source)||!lines[1].startsWith('REPLAY_FAILURE_DIAGNOSTIC='))throw Error('receipt_shape_or_hash')
  const x=JSON.parse(lines[1].slice('REPLAY_FAILURE_DIAGNOSTIC='.length))
  if(x.line!==125||x.sqlstate!=='P0001'||x.kind!=='regulator_evidence_coverage_shortfall'||!Number.isSafeInteger(x.observedCount)||x.observedCount<0||x.observedCount>=55)throw Error('unexpected_failure')
}
function selfTest(){
  const profile={plannedMigrations:1229,checkpoint:{count:1206,prefixSha256:prefix}}
  const source=Buffer.from('test-only original source')
  const good='REPLAY_PREPARED_SQL_SHA256='+sha(source)+'\nREPLAY_FAILURE_DIAGNOSTIC='+JSON.stringify({line:125,sqlstate:'P0001',kind:'regulator_evidence_coverage_shortfall',observedCount:0})+'\n'
  const check=(p=profile,r=good,b=source)=>validate(p,r,b,gitBlob(source))
  check()
  for(const variant of [good.replace(/^.*\n/,''),good.replace(sha(source),'0'.repeat(64)),good+good,good.replace('"observedCount":0','"observedCount":55'),good.replace('"observedCount":0','"observedCount":-1'),good.replace('"line":125','"line":124'),good.replace('P0001','23505'),good.replace('regulator_evidence_coverage_shortfall','unclassified')])assert.throws(()=>check(profile,variant))
  assert.throws(()=>check({...profile,checkpoint:{...profile.checkpoint,count:1207}}))
  assert.throws(()=>check(profile,good,Buffer.from('altered')))
  console.log('HV002_BLOCKED_SUFFIX_RECEIPT_SELF_TEST=PASS')
}
if(process.argv[2]==='--self-test')selfTest()
else{
  try{
    const [p,r,s]=process.argv.slice(2)
    validate(JSON.parse(readFileSync(p,'utf8')),readFileSync(r,'utf8'),readFileSync(s))
    console.log('HV002_BLOCKED_SUFFIX_RECEIPT=PASS')
  }catch{console.error('HV002_BLOCKED_SUFFIX_DIAGNOSTIC_STOP=invalid_receipt_or_source_identity');process.exitCode=1}
}
