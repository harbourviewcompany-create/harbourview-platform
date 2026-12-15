/** Standalone, operator-controlled authority worker. Never imported by Next.js.
 * Run only with independently administered paths and keys, not the app account.
 * No DB/network clients. Default is one reconciliation; --watch is explicit.
 */
import { watch } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { drainReviewedPublications } from '../lib/globe/certified-publication-server'

function path(name:string){const p=process.env[name];if(!p||!isAbsolute(p))throw Error('absolute authority path required');return p}
async function main(){
 const args=process.argv.slice(2)
 if(args.some(a=>a!=='--watch'&&a!=='--initialize')||args.includes('--watch')&&args.includes('--initialize'))throw Error('invalid authority mode')
 const signingPath=path('HV_AUTHORITY_SIGNING_KEY_PATH'), reviewerPath=path('HV_AUTHORITY_REVIEWER_PUBLIC_KEY_PATH')
 const keyStat=await stat(signingPath)
 if(!keyStat.isFile()||(keyStat.mode&0o077)!==0||keyStat.size>8192)throw Error('signing key permissions')
 const reviewerStat=await stat(reviewerPath)
 if(!reviewerStat.isFile()||reviewerStat.size>8192)throw Error('reviewer key file')
 const input={store:{historyDir:path('HV_AUTHORITY_HISTORY_DIR'),floorPath:path('HV_AUTHORITY_FLOOR_PATH')},queueDir:path('HV_AUTHORITY_REVIEW_QUEUE'),reviewerPublicKey:await readFile(reviewerPath,'utf8'),signingPrivateKey:await readFile(signingPath,'utf8'),allowGenesis:args.includes('--initialize')}
 if(!args.includes('--watch')){const result=await drainReviewedPublications(input);console.log('GLOBE_AUTHORITY_PROCESSED='+result.processed+' SEQUENCE='+result.sequence);return}
 let stopped=false,busy=false,pending=false,failures=0,timer:ReturnType<typeof setTimeout>|undefined
 const wake=(delay=0)=>{
  if(stopped)return
  pending=true
  if(busy||timer!==undefined)return
  timer=setTimeout(()=>{timer=undefined;void cycle()},delay)
 }
 const cycle=async()=>{
  if(stopped||busy)return
  busy=true;pending=false
  try{const result=await drainReviewedPublications(input);failures=0
   if(result.processed){console.log('GLOBE_AUTHORITY_PROCESSED=1 SEQUENCE='+result.sequence);pending=true}
  }catch{failures=Math.min(failures+1,8);console.error('GLOBE_AUTHORITY_REVIEW_BLOCKED')}
  finally{busy=false;if(!stopped)wake(failures?Math.min(300000,1000*2**failures):pending?0:30000)}
 }
 // Watch events are only hints; periodic reconciliation guarantees missed-event
 // recovery. A failed sequence stays in place and is retried with bounded backoff.
 const watcher=watch(input.queueDir,()=>wake());watcher.on('error',()=>{console.error('GLOBE_AUTHORITY_WATCH_DEGRADED');watcher.close();wake()})
 const stop=()=>{stopped=true;if(timer!==undefined)clearTimeout(timer);watcher.close()}
 process.once('SIGTERM',stop);process.once('SIGINT',stop);wake()
}
void main().catch(()=>{console.error('GLOBE_AUTHORITY_STARTUP_BLOCKED');process.exitCode=1})
