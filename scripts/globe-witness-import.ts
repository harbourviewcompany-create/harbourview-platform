/** Explicit independent-operator import of one signed review and certified record.
 * No signer keys, DB clients, or mutable publisher pointer. */
import {open} from 'node:fs/promises'
import {constants} from 'node:fs'
import {isAbsolute} from 'node:path'
import {appendWitnessJournal} from '../lib/globe/certified-publication-server'
function path(name:string){const value=process.env[name];if(!value||!isAbsolute(value))throw Error('absolute import path required');return value}
async function bounded(p:string,max:number){
 const f=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW)
 try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>max)throw Error('import file bounds');const raw=await f.readFile();if(raw.length>max)throw Error('import file bounds');return raw.toString('utf8')}finally{await f.close()}
}
async function main(){
 if(process.argv.length!==2)throw Error('unexpected arguments')
 const journal={journalDir:path('HV_WITNESS_JOURNAL_DIR'),anchorPath:path('HV_WITNESS_ANCHOR_PATH')}
 const keys={checkpointPublicKey:await bounded(path('HV_WITNESS_CHECKPOINT_PUBLIC_KEY_PATH'),8192),reviewerPublicKey:await bounded(path('HV_WITNESS_REVIEWER_PUBLIC_KEY_PATH'),8192)}
 const entry={record:await bounded(path('HV_WITNESS_IMPORT_RECORD_PATH'),2097152),review:JSON.parse(await bounded(path('HV_WITNESS_IMPORT_REVIEW_PATH'),2097152))}
 const pin=await appendWitnessJournal(journal,keys,entry)
 console.log('GLOBE_WITNESS_IMPORTED_SEQUENCE='+pin.sequence+' DIGEST='+pin.digest)
}
void main().catch(()=>{console.error('GLOBE_WITNESS_IMPORT_BLOCKED');process.exitCode=1})
