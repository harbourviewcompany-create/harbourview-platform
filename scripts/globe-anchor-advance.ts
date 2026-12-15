/** Run under the separate anchor administrator, never as signer or witness.
 * The existing protected genesis pin is an explicit prerequisite. */
import {open} from 'node:fs/promises'
import {constants} from 'node:fs'
import {isAbsolute} from 'node:path'
import {advanceWitnessAnchor} from '../lib/globe/certified-publication-server'
function path(name:string){const value=process.env[name];if(!value||!isAbsolute(value))throw Error('absolute anchor path required');return value}
async function key(name:string,secret=false){
 const f=await open(path(name),constants.O_RDONLY|constants.O_NOFOLLOW)
 try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>8192||(secret&&((s.mode&0o077)!==0||(typeof process.getuid==='function'&&s.uid!==process.getuid()))))throw Error('anchor key permissions');const raw=await f.readFile();if(raw.length>8192)throw Error('key bounds');return raw.toString('utf8')}finally{await f.close()}
}
async function main(){
 const args=process.argv.slice(2)
 if(args.length>1||args.some(x=>x!=='--initialize'))throw Error('invalid anchor mode')
 const store={journalDir:path('HV_WITNESS_JOURNAL_DIR'),anchorPath:path('HV_WITNESS_ANCHOR_PATH'),receiptDir:path('HV_WITNESS_RECEIPT_DIR')}
 const keys={checkpointPublicKey:await key('HV_WITNESS_CHECKPOINT_PUBLIC_KEY_PATH'),reviewerPublicKey:await key('HV_WITNESS_REVIEWER_PUBLIC_KEY_PATH'),anchorPublicKey:await key('HV_WITNESS_ANCHOR_PUBLIC_KEY_PATH')}
 const result=await advanceWitnessAnchor({store,keys,anchorPrivateKey:await key('HV_ANCHOR_SIGNING_KEY_PATH',true),allowGenesis:args.includes('--initialize')})
 console.log('GLOBE_ANCHOR_SEQUENCE='+result.sequence+' RECOVERED='+result.recovered)
}
void main().catch(()=>{console.error('GLOBE_ANCHOR_ADVANCEMENT_BLOCKED');process.exitCode=1})
