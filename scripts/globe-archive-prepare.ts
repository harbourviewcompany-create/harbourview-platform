/** Read-only archive audit preparation. No signing keys or mutation. */
import {open} from 'node:fs/promises'
import {constants} from 'node:fs'
import {isAbsolute} from 'node:path'
import {prepareArchiveSeal} from '../lib/globe/certified-publication-server'
function path(name:string){const p=process.env[name];if(!p||!isAbsolute(p))throw Error('absolute archive path required');return p}
async function key(name:string){
 const f=await open(path(name),constants.O_RDONLY|constants.O_NOFOLLOW)
 try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>8192)throw Error('key bounds');const raw=await f.readFile();if(raw.length>8192)throw Error('key bounds');return raw.toString('utf8')}finally{await f.close()}
}
function archiveSelection(){
 const path=process.env.HV_WITNESS_ARCHIVE_SEAL_PATH,digest=process.env.HV_WITNESS_ARCHIVE_SEAL_DIGEST
 if(!path&&!digest)return undefined
 if(!path||!isAbsolute(path)||!digest||! /^[0-9a-f]{64}$/.test(digest))throw Error('incomplete archive seal configuration')
 return {path,digest}
}

async function main(){
 if(process.argv.length!==2)throw Error('invalid archive mode')
 const store={journalDir:path('HV_WITNESS_JOURNAL_DIR'),anchorPath:path('HV_WITNESS_ANCHOR_PATH'),receiptDir:path('HV_WITNESS_RECEIPT_DIR'),archive:archiveSelection()}
 const keys={checkpointPublicKey:await key('HV_WITNESS_CHECKPOINT_PUBLIC_KEY_PATH'),reviewerPublicKey:await key('HV_WITNESS_REVIEWER_PUBLIC_KEY_PATH'),anchorPublicKey:await key('HV_WITNESS_ANCHOR_PUBLIC_KEY_PATH')}
 process.stdout.write(await prepareArchiveSeal(store,keys))
}
void main().catch(()=>{console.error('GLOBE_ARCHIVE_AUDIT_BLOCKED');process.exitCode=1})
