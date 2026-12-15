// HV-002 isolated migration execution and ledger reconciliation.
// Only hashes and counts leave the disposable runner. No release authorization.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const sha = v => createHash('sha256').update(v).digest('hex')
const hex = /^[a-f0-9]{64}$/
const file = /^(\d{14})_([a-zA-Z0-9_.-]+)\.sql$/
function prove({plan,executed,ledger,offset,attempt,mode}) {
  if (!Array.isArray(plan)||!plan.length||!Array.isArray(executed)||!Array.isArray(ledger)||
    !Number.isSafeInteger(offset)||offset<0||offset>=plan.length||
    ![1,2].includes(attempt)||!['clean','restored'].includes(mode)||
    (mode==='clean'&&offset!==0)) throw Error('invalid replay proof inputs')
  const expected = new Map()
  for (const [i,p] of plan.entries()) {
    const m=file.exec(p.name)
    if (!m||!hex.test(p.sha256)||(i>0&&plan[i-1].name>=p.name)||expected.has(m[1])) throw Error('invalid or duplicate prepared version')
    expected.set(m[1],m[2])
  }
  if (executed.length!==plan.length-offset) throw Error('execution receipt length mismatch')
  for (const [i,x] of executed.entries()) {
    const p=plan[offset+i]
    if (x.name!==p.name||x.sha256!==p.sha256) throw Error('execution receipt plan mismatch')
  }
  const actual=new Map()
  for (const row of ledger) {
    if (!row||typeof row.version!=='string'||!/^\d{14}$/.test(row.version)||
      !(row.name===null||typeof row.name==='string')||actual.has(row.version)) throw Error('invalid or duplicate ledger version')
    actual.set(row.version,row.name)
  }
  for (const [version,name] of expected) {
    if (!actual.has(version)) throw Error('prepared version missing from ledger')
    if (actual.get(version)!==name) throw Error('prepared ledger name mismatch')
  }
  const ordered=[...actual].sort(([a],[b])=>a<b?-1:a>b?1:0)
  const extras=ordered.filter(([version])=>!expected.has(version))
  return {format:1,scope:'isolated_replay_ledger_not_historical_equivalence',attempt,mode,
    count:plan.length,executedCount:executed.length,offset,
    planSha256:sha(JSON.stringify(plan)),executionSha256:sha(JSON.stringify(executed)),
    ledgerSha256:sha(JSON.stringify(ordered)),extraLedgerRows:extras.length,
    extraLedgerSha256:sha(JSON.stringify(extras))}
}
function selfTest(){
  const plan=[{name:'20260101000000_first.sql',sha256:'a'.repeat(64)},{name:'20260102000000_second.sql',sha256:'b'.repeat(64)}]
  const ledger=[{version:'20260101000000',name:'first'},{version:'20260102000000',name:'second'},{version:'20200101000000',name:null}]
  const x={plan,executed:plan,ledger,offset:0,attempt:1,mode:'clean'}
  const p=prove(x)
  assert.equal(p.count,2)
  assert.equal(p.executedCount,2)
  assert.equal(p.extraLedgerRows,1)
  assert.equal(p.ledgerSha256,prove({...x,ledger:[...ledger].reverse()}).ledgerSha256)
  assert.notEqual(p.extraLedgerSha256,prove({...x,ledger:ledger.slice(0,2)}).extraLedgerSha256)
  assert.equal(prove({...x,mode:'restored',offset:1,executed:plan.slice(1)}).executedCount,1)
  for(const bad of [
    {...x,executed:plan.slice(1)}, {...x,executed:[...plan].reverse()},
    {...x,executed:[plan[0],{...plan[1],sha256:'c'.repeat(64)}]},
    {...x,ledger:ledger.slice(1)}, {...x,ledger:[{...ledger[0],name:'wrong'},...ledger.slice(1)]},
    {...x,ledger:[...ledger,ledger[0]]}, {...x,offset:1,executed:plan.slice(1)},
    {...x,plan:[plan[0],{...plan[1],name:'20260101000000_second.sql'}]},
    {...x,ledger:[...ledger,{version:'not-a-version',name:null}]}
  ]) assert.throws(()=>prove(bad))
  assert.ok(!JSON.stringify(p).includes('first'))
  console.log('HV002_LEDGER_PROOF_SELF_TEST=PASS')
}
if(process.argv[2]==='--self-test') selfTest()
else {
  const [directory,receipt,ledgerFile,offset,attempt,mode]=process.argv.slice(2)
  if(!directory||!receipt||!ledgerFile||!/^\d+$/.test(offset||'')||!/^[12]$/.test(attempt||''))throw Error('expected prepared directory, execution receipt, ledger JSON, offset, attempt, mode')
  const plan=readdirSync(directory).filter(n=>n.endsWith('.sql')).sort().map(name=>({name,sha256:sha(readFileSync(join(directory,name)))}))
  const raw=readFileSync(receipt,'utf8')
  const executed=raw.split('\n').filter(Boolean).map(line=>{
    const fields=line.split('\t')
    if(fields.length!==2)throw Error('invalid execution receipt')
    return {name:fields[0],sha256:fields[1]}
  })
  const result=prove({plan,executed,ledger:JSON.parse(readFileSync(ledgerFile,'utf8')),offset:Number(offset),attempt:Number(attempt),mode})
  console.log('HV002_LEDGER_PROOF='+JSON.stringify(result))
}
