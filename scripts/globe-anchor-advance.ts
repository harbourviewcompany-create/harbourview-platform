/** Run under the separate anchor administrator, never as signer or witness.
 * The existing protected genesis pin is an explicit prerequisite. */
import {open} from 'node:fs/promises'
import {constants,watch} from 'node:fs'
import {isAbsolute} from 'node:path'
import {advanceWitnessAnchor} from '../lib/globe/certified-publication-server'
function path(name:string){const value=process.env[name];if(!value||!isAbsolute(value))throw Error('absolute anchor path required');return value}
async function key(name:string,secret=false){
 const f=await open(path(name),constants.O_RDONLY|constants.O_NOFOLLOW)
 try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>8192||(secret&&((s.mode&0o077)!==0||(typeof process.getuid==='function'&&s.uid!==process.getuid()))))throw Error('anchor key permissions');const raw=await f.readFile();if(raw.length>8192)throw Error('key bounds');return raw.toString('utf8')}finally{await f.close()}
}
function archiveSelection(){
 const path=process.env.HV_WITNESS_ARCHIVE_SEAL_PATH,digest=process.env.HV_WITNESS_ARCHIVE_SEAL_DIGEST
 if(!path&&!digest)return undefined
 if(!path||!isAbsolute(path)||!digest||! /^[0-9a-f]{64}$/.test(digest))throw Error('incomplete archive seal configuration')
 return {path,digest}
}
async function main(){
 const args=process.argv.slice(2)
 if(args.length>1||args.some(x=>x!=='--initialize'&&x!=='--watch'))throw Error('invalid anchor mode')
 const store={journalDir:path('HV_WITNESS_JOURNAL_DIR'),anchorPath:path('HV_WITNESS_ANCHOR_PATH'),receiptDir:path('HV_WITNESS_RECEIPT_DIR'),archive:archiveSelection()}
 const keys={checkpointPublicKey:await key('HV_WITNESS_CHECKPOINT_PUBLIC_KEY_PATH'),reviewerPublicKey:await key('HV_WITNESS_REVIEWER_PUBLIC_KEY_PATH'),anchorPublicKey:await key('HV_WITNESS_ANCHOR_PUBLIC_KEY_PATH')}
 const input={store,keys,anchorPrivateKey:await key('HV_ANCHOR_SIGNING_KEY_PATH',true),allowGenesis:args.includes('--initialize')}
 if(!args.includes('--watch')){
  const result=await advanceWitnessAnchor(input)
  console.log('GLOBE_ANCHOR_SEQUENCE='+result.sequence+' RECOVERED='+result.recovered)
  return
 }
 // Watch mode never initializes missing trust state. Single serialized writer;
 // polling is the recovery path for missed notifications. Never remove a stale lock.
 let stopped=false,busy=false,pending=false,failures=0,last=0
 let timer:ReturnType<typeof setTimeout>|undefined
 function wake(delay=0){
  if(stopped)return
  pending=true
  if(busy||timer!==undefined)return
  timer=setTimeout(()=>{timer=undefined;void cycle()},delay)
 }
 async function cycle(){
  if(stopped||busy)return
  busy=true;pending=false
  try{
   const result=await advanceWitnessAnchor(input)
   failures=0
   if(result.sequence!==last||result.recovered){
    last=result.sequence;pending=true
    console.log('GLOBE_ANCHOR_SEQUENCE='+result.sequence+' RECOVERED='+result.recovered)
   }
  }catch{failures=Math.min(failures+1,8);console.error('GLOBE_ANCHOR_ADVANCEMENT_BLOCKED')}
  finally{busy=false;if(!stopped)wake(failures?Math.min(300000,1000*2**failures):pending?0:30000)}
 }
 const watcher=watch(store.journalDir,()=>wake())
 watcher.on('error',()=>{console.error('GLOBE_ANCHOR_WATCH_DEGRADED');watcher.close();wake()})
 const stop=()=>{stopped=true;if(timer!==undefined)clearTimeout(timer);watcher.close()}
 process.once('SIGINT',stop);process.once('SIGTERM',stop)
 wake()
}
void main().catch(()=>{console.error('GLOBE_ANCHOR_ADVANCEMENT_BLOCKED');process.exitCode=1})
