// Final cold restoration receipt, derived from verified local archive evidence.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const sha=b=>createHash('sha256').update(b).digest('hex')
const hash=/^[a-f0-9]{64}$/
function prove({identity,identityBytes,receipt,fingerprints,expected,critical,evaluator}){
 if(identity.prefixCount!==expected||!hash.test(identity.prefixSha256)||!hash.test(identity.checkpointIdentitySha256)||receipt.format!==2||receipt.method!=='cold-cluster'||receipt.identitySha256!==sha(identityBytes)||receipt.fingerprintSha256!==sha(fingerprints)||!hash.test(receipt.archiveSha256)||!hash.test(receipt.helperSha256)||!hash.test(receipt.validatorSha256))throw Error('final archive identity or receipt mismatch')
 const lines=fingerprints.toString('utf8').trim().split('\n')
 const keys=['schema','data','globals','ledger','catalog']
 if(lines.length!==keys.length||lines.some((l,i)=>!l.startsWith(keys[i]+'=')||!hash.test(l.slice(keys[i].length+1))))throw Error('invalid complete cluster fingerprints')
 if(critical.toString('utf8').trim().split('\n').length!==19)throw Error('invalid critical fingerprint coverage')
 const counts=evaluator.toString('utf8').split('\n').filter(l=>l.startsWith('HV002_FINAL_EVALUATOR_COUNTS='))
 if(counts.length!==1||JSON.parse(counts[0].slice('HV002_FINAL_EVALUATOR_COUNTS='.length)).passed!==true)throw Error('restored evaluator not verified')
 return {format:1,scope:'complete_isolated_cold_restore_not_hosted_recovery',prefixCount:expected,prefixSha256:identity.prefixSha256,checkpointIdentitySha256:identity.checkpointIdentitySha256,archiveSha256:receipt.archiveSha256,clusterFingerprintSha256:receipt.fingerprintSha256,criticalSha256:sha(critical),evaluatorSha256:sha(evaluator)}
}
if(process.argv[2]==='--self-test'){
 const identity={prefixCount:3,prefixSha256:'a'.repeat(64),checkpointIdentitySha256:'b'.repeat(64)}
 const identityBytes=Buffer.from(JSON.stringify(identity))
 const fingerprints=Buffer.from(['schema','data','globals','ledger','catalog'].map(k=>k+'='+'c'.repeat(64)).join('\n')+'\n')
 const receipt={format:2,method:'cold-cluster',identitySha256:sha(identityBytes),fingerprintSha256:sha(fingerprints),archiveSha256:'d'.repeat(64),helperSha256:'e'.repeat(64),validatorSha256:'f'.repeat(64)}
 const input={identity,identityBytes,receipt,fingerprints,expected:3,critical:Buffer.from(Array(19).fill('fixture').join('\n')),evaluator:Buffer.from('HV002_FINAL_EVALUATOR_COUNTS={"passed":true}\n')}
 assert.equal(prove(input).prefixCount,3)
 for(const bad of [{...input,expected:4},{...input,identityBytes:Buffer.from('changed')},{...input,fingerprints:Buffer.from('changed')},{...input,critical:Buffer.from('fixture')},{...input,evaluator:Buffer.from('HV002_FINAL_EVALUATOR_COUNTS={"passed":false}')},{...input,receipt:{...receipt,archiveSha256:'invalid'}}])assert.throws(()=>prove(bad))
 console.log('HV002_FINAL_RESTORE_PROOF_SELF_TEST=PASS')
}else{
 const [dir,count,criticalPath,evaluatorPath]=process.argv.slice(2)
 if(!dir||!/^\d+$/.test(count||'')||!criticalPath||!evaluatorPath)throw Error('expected archive directory, migration count, critical fingerprints, evaluator result')
 const identityBytes=readFileSync(join(dir,'identity.json'))
 const result=prove({identity:JSON.parse(identityBytes),identityBytes,receipt:JSON.parse(readFileSync(join(dir,'receipt.json'))),fingerprints:readFileSync(join(dir,'fingerprints.txt')),expected:Number(count),critical:readFileSync(criticalPath),evaluator:readFileSync(evaluatorPath)})
 console.log('HV002_FINAL_RESTORE_PROOF='+JSON.stringify(result))
}
