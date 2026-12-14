// Identity for development checkpoints only. Does not restore or certify a DB.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const hex = /^[0-9a-f]{64}$/
const filename = /^\d{14}_[a-zA-Z0-9_.-]+\.sql$/
function identity({prefix,environment,runnerSha256}) {
  if(!Array.isArray(prefix)||!prefix.length||!hex.test(runnerSha256))throw Error('invalid checkpoint inputs')
  if(prefix.some((p,i)=>!filename.test(p.name)||!hex.test(p.sha256)||(i>0&&prefix[i-1].name>=p.name)))throw Error('invalid ordered migration prefix')
  const required=['postgresImage','storageImage','postgresVersion','extensions','bootstrapSchemaSha256','cronDisabled']
  if(required.some(k=>!Object.hasOwn(environment,k)))throw Error('incomplete checkpoint environment')
  if(!/^.+@sha256:[0-9a-f]{64}$/.test(environment.postgresImage)||!/^.+@sha256:[0-9a-f]{64}$/.test(environment.storageImage)||
     !/^\d+(?:\.\d+)*(?:[ -][a-zA-Z0-9 .()+_-]+)?$/.test(environment.postgresVersion)||
     !Array.isArray(environment.extensions)||environment.cronDisabled!==true||!hex.test(environment.bootstrapSchemaSha256))throw Error('invalid checkpoint environment')
  const extensions=environment.extensions.map(e=>{
    // Catalog identifiers and version strings are data, not SQL or shell inputs.
    // Preserve quoted/hyphenated names and actual installed version text exactly.
    const safeCatalogText = (v,max) => typeof v==='string' && v.length>0 && v.length<=max && !/[\x00-\x1f\x7f]/.test(v)
    if(!e||!safeCatalogText(e.name,128)||!safeCatalogText(e.version,256))throw Error('invalid extension identity')
    return {name:e.name,version:e.version}
  }).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
  if(new Set(extensions.map(e=>e.name)).size!==extensions.length)throw Error('duplicate extension identity')
  const value={format:1,prefixCount:prefix.length,prefixSha256:sha(JSON.stringify(prefix)),lastMigration:prefix.at(-1).name,
    environment:{postgresImage:environment.postgresImage,storageImage:environment.storageImage,postgresVersion:environment.postgresVersion,extensions,bootstrapSchemaSha256:environment.bootstrapSchemaSha256,cronDisabled:true},runnerSha256}
  return {...value,checkpointIdentitySha256:sha(JSON.stringify(value)),classification:'development_identity_only_not_verified_restore'}
}
function selfTest(){
  const prefix=[{name:'20260101000000_a.sql',sha256:'a'.repeat(64)},{name:'20260102000000_b.sql',sha256:'b'.repeat(64)}]
  const environment={postgresImage:'fixture/postgres@sha256:'+'c'.repeat(64),storageImage:'fixture/storage@sha256:'+'d'.repeat(64),postgresVersion:'17.6',extensions:[{name:'pg_net',version:'0.20.3'},{name:'vector',version:'0.8.0'}],bootstrapSchemaSha256:'e'.repeat(64),cronDisabled:true}
  const input={prefix,environment,runnerSha256:'f'.repeat(64)}
  const key=x=>identity(x).checkpointIdentitySha256
  const baseline=key(input)
  assert.equal(baseline,key({...input,environment:{...environment,extensions:[...environment.extensions].reverse()}}))
  for(const change of [{postgresVersion:'17.7'},{storageImage:'fixture/storage@sha256:'+'a'.repeat(64)},{postgresImage:'fixture/postgres@sha256:'+'a'.repeat(64)},{bootstrapSchemaSha256:'0'.repeat(64)},{extensions:[{name:'pg_net',version:'0.20.4'}]}]){
    assert.notEqual(baseline,key({...input,environment:{...environment,...change}}))
  }
  assert.notEqual(baseline,key({...input,runnerSha256:'0'.repeat(64)}))
  assert.notEqual(baseline,key({...input,prefix:[prefix[0],{...prefix[1],sha256:'0'.repeat(64)}]}))
  assert.throws(()=>key({...input,prefix:[...prefix].reverse()}))
  assert.throws(()=>key({...input,environment:{...environment,cronDisabled:false}}))
  assert.notEqual(baseline,key({...input,environment:{...environment,extensions:[...environment.extensions,{name:'uuid-ossp',version:'1.1'}]}}))
  assert.throws(()=>key({...input,environment:{...environment,extensions:[{name:'invalid\nname',version:'1'}]}}))
  assert.throws(()=>key({...input,environment:{...environment,extensions:[{name:'vector',version:''}]}}))
  console.log('HV002_CHECKPOINT_IDENTITY_SELF_TEST=PASS')
}
if(process.argv[2]==='--self-test')selfTest()
else{
  const [directory,countArg,envFile,runnerFile,output]=process.argv.slice(2)
  if(!directory||!/^\d+$/.test(countArg||'')||!envFile||!runnerFile||!output)throw Error('expected prepared directory, successful prefix count, environment JSON, runner, output')
  const names=readdirSync(directory).filter(n=>n.endsWith('.sql')).sort()
  const count=Number(countArg)
  if(!Number.isSafeInteger(count)||count<1||count>names.length||names.some(n=>!filename.test(n)))throw Error('invalid prefix boundary')
  const prefix=names.slice(0,count).map(name=>({name,sha256:sha(readFileSync(join(directory,name)))}))
  const value=identity({prefix,environment:JSON.parse(readFileSync(envFile,'utf8')),runnerSha256:sha(readFileSync(runnerFile))})
  writeFileSync(output,JSON.stringify(value,null,2)+'\n',{mode:0o600})
  console.log('HV002_CHECKPOINT_IDENTITY='+JSON.stringify({prefixCount:value.prefixCount,lastMigration:value.lastMigration,prefixSha256:value.prefixSha256,checkpointIdentitySha256:value.checkpointIdentitySha256,classification:value.classification}))
}
