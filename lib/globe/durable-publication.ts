import {applyPublicationDelta,emptyPublication,parsePublicationVector,parsePublicationFields,type PublicationState} from './versioned-publication'
export type PublicationCheckpoint={epoch:string;sequence:number;issuedAt:number;expiresAt:number;root:string}
export type DurablePublication={checkpoint:PublicationCheckpoint;state:PublicationState}
const DB='harbourview-publication-pins-v1', STORE='pin', KEY='market-access'
function validCheckpoint(value:unknown,now:number):PublicationCheckpoint{
 const c=value as PublicationCheckpoint
 if(!c||typeof c.epoch!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(c.epoch)||!Number.isSafeInteger(c.sequence)||c.sequence<1||!Number.isSafeInteger(c.issuedAt)||!Number.isSafeInteger(c.expiresAt)||c.issuedAt>now||c.expiresAt<=now||c.expiresAt-c.issuedAt>900000||typeof c.root!=='string'||! /^[0-9a-f]{64}$/.test(c.root))throw Error('invalid publication checkpoint')
 return c
}
export function advanceDurablePublication(prior:DurablePublication|undefined,raw:unknown,now:number):DurablePublication{
 const payload=raw as {checkpoint:unknown}
 const checkpoint=validCheckpoint(payload?.checkpoint,now)
 if(prior&&(prior.checkpoint.epoch!==checkpoint.epoch||checkpoint.sequence<prior.checkpoint.sequence||(checkpoint.sequence===prior.checkpoint.sequence&&checkpoint.root!==prior.checkpoint.root)))throw Error('checkpoint rollback or epoch change')
 const state=applyPublicationDelta(prior?.state??emptyPublication(),raw,now)
 return {checkpoint,state:{...state,trustedUntil:checkpoint.expiresAt}}
}
async function sha(text:string):Promise<string>{
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
export async function verifyDeltaDigests(raw:unknown,now:number){
 const v=raw as {manifest:unknown;changes:Record<string,unknown>;checkpoint:unknown}
 const checkpoint=validCheckpoint(v?.checkpoint,now),manifest=parsePublicationVector(v.manifest)
 if(!v.changes||typeof v.changes!=='object'||Array.isArray(v.changes))throw Error('invalid changes')
 if(await sha(JSON.stringify(Object.keys(manifest).sort().map(k=>[k,manifest[k].version,manifest[k].digest])))!==checkpoint.root)throw Error('manifest digest mismatch')
 for(const [k,f] of Object.entries(v.changes)){
  if(!manifest[k]||await sha(JSON.stringify(parsePublicationFields(f)))!==manifest[k].digest)throw Error('field digest mismatch')
 }
}
function openPins():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,1)
  req.onupgradeneeded=()=>req.result.createObjectStore(STORE)
  req.onerror=()=>reject(Error('pin storage unavailable'))
  req.onblocked=()=>reject(Error('pin storage blocked'))
  req.onsuccess=()=>resolve(req.result)
 })
}
export async function readDurablePublication():Promise<DurablePublication|undefined>{
 const db=await openPins()
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readonly'),req=tx.objectStore(STORE).get(KEY)
  tx.oncomplete=()=>resolve(req.result as DurablePublication|undefined)
  tx.onabort=()=>reject(Error('pin read failed'))
 })}finally{db.close()}
}
/** Read, compare and persist in one IDB readwrite transaction across tabs.
 * Do not render until the transaction commits. Never use cached fields as a fresh observation.
 */
export async function commitDurablePublication(raw:unknown,now:number):Promise<DurablePublication>{
 await verifyDeltaDigests(raw,now)
 const db=await openPins()
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),req=store.get(KEY)
  let accepted:DurablePublication|undefined
  tx.oncomplete=()=>accepted?resolve(accepted):reject(Error('pin not committed'))
  tx.onabort=()=>reject(Error('publication pin rejected'))
  req.onsuccess=()=>{
   try{accepted=advanceDurablePublication(req.result as DurablePublication|undefined,raw,now);store.put(accepted,KEY)}
   catch{tx.abort()}
  }
 })}finally{db.close()}
}
