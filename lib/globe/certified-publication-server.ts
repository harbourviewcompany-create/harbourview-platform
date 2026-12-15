import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { constants } from 'node:fs'
import { open, mkdir, rmdir, link, rename, unlink, readdir } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parsePublicationFields, parsePublicationVector, PUBLICATION_MAX_KEYS, type PublicationFields, type PublicationToken } from './versioned-publication'
import { manifestRoot, verifyPublicationCheckpoint, type TrustedCheckpoint } from './publication-trust-server'

const LIMIT=2*1024*1024
const hex=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
const compare=(a:string,b:string)=>a.length===b.length?(a===b?0:a<b?-1:1):a.length-b.length
const missing=(e:unknown)=>(e as NodeJS.ErrnoException)?.code==='ENOENT'
type Envelope={payload:string;signature:string}
type Rows=Record<string,{version:string;fields:PublicationFields}>
type Floor={sequence:number;digest:string}
type Store={historyDir:string;floorPath:string}
type Review={format:1;scope:'harbourview-globe-review-v1';epoch:string;sequence:number;previousDigest:string|null;issuedAt:number;expiresAt:number;evidenceRoot:string;rows:Rows}
type Bundle={format:1;rows:Rows;checkpoint:Envelope}
type Certified={manifest:Record<string,PublicationToken>;fields:Record<string,PublicationFields>;checkpoint:TrustedCheckpoint;bundle:Bundle;digest:string}
const validSeq=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0
function signedPayload(envelope:Envelope,key:string):unknown{
 if(!envelope||typeof envelope.payload!=='string'||envelope.payload.length>LIMIT||typeof envelope.signature!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.signature))throw Error('invalid envelope')
 const pub=createPublicKey(key)
 if(pub.asymmetricKeyType!=='ed25519'||!verify(null,Buffer.from(envelope.payload),pub,Buffer.from(envelope.signature,'base64')))throw Error('invalid signature')
 return JSON.parse(envelope.payload)
}
function normalizedRows(raw:unknown):Rows{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('invalid rows')
 const entries=Object.entries(raw)
 if(entries.length<1||entries.length>PUBLICATION_MAX_KEYS)throw Error('inventory bounds')
 const rows:Rows={}
 for(const [key,value] of entries.sort(([a],[b])=>a<b?-1:a>b?1:0)){
  const fields=parsePublicationFields(value?.fields)
  const token=parsePublicationVector({[key]:{version:value?.version,digest:hash(JSON.stringify(fields))}})[key]
  rows[key]={version:token.version,fields}
 }
 return rows
}
function projection(rows:Rows){
 const manifest:Record<string,PublicationToken>={},fields:Record<string,PublicationFields>={}
 for(const [k,r] of Object.entries(rows)){fields[k]=r.fields;manifest[k]={version:r.version,digest:hash(JSON.stringify(r.fields))}}
 return {manifest,fields}
}
function checkStore(store:Store){
 if(!isAbsolute(store.historyDir)||!isAbsolute(store.floorPath)||resolve(store.historyDir)===dirname(resolve(store.floorPath)))throw Error('separate absolute trust paths required')
}
async function readBounded(path:string){
 const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW)
 try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>LIMIT)throw Error('trust file bounds')
  const bytes=await f.readFile();if(bytes.length>LIMIT)throw Error('trust file bounds');return bytes.toString('utf8')
 }finally{await f.close()}
}
async function readFloor(store:Store):Promise<Floor>{
 const p=JSON.parse(await readBounded(store.floorPath))
 if(!validSeq(p.sequence)||!hex(p.digest))throw Error('invalid trusted floor')
 return {sequence:p.sequence,digest:p.digest}
}
const recordPath=(store:Store,seq:number)=>join(store.historyDir,String(seq).padStart(16,'0')+'.json')
async function syncDir(path:string){const f=await open(path,'r');try{await f.sync()}finally{await f.close()}}
async function durableFile(path:string,contents:string,replace:boolean){
 const dir=dirname(path),temp=join(dir,'.publication-'+randomUUID())
 const f=await open(temp,'wx',0o600)
 try{await f.writeFile(contents,'utf8');await f.sync()}finally{await f.close()}
 try{
  if(replace)await rename(temp,path)
  else{try{await link(temp,path)}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST'||await readBounded(path)!==contents)throw Error('immutable checkpoint conflict')}}
  await syncDir(dir)
 }finally{await unlink(temp).catch(()=>{})}
}
async function readAt(store:Store,floor:Floor,publicKey:string,now:number,historyOnly=false):Promise<Certified>{
 const raw=await readBounded(recordPath(store,floor.sequence))
 if(hash(raw)!==floor.digest)throw Error('certified floor digest mismatch')
 const bundle=JSON.parse(raw) as Bundle
 if(bundle.format!==1)throw Error('bundle format')
 const rows=normalizedRows(bundle.rows),{manifest,fields}=projection(rows)
 const p=signedPayload(bundle.checkpoint,publicKey) as TrustedCheckpoint & {previousDigest:string|null;reviewDigest:string;evidenceRoot:string;keyId:string}
 if(!hex(p.reviewDigest)||!hex(p.evidenceRoot)||p.keyId!==hash(createPublicKey(publicKey).export({type:'spki',format:'der'}).toString('base64'))||(p.sequence===1?p.previousDigest!==null:!hex(p.previousDigest))||p.sequence!==floor.sequence)throw Error('checkpoint continuity fields')
 const checkpoint=verifyPublicationCheckpoint(JSON.stringify(bundle.checkpoint),publicKey,p.epoch,manifest,historyOnly?p.issuedAt:now)
 return {manifest,fields,checkpoint,bundle:{...bundle,rows},digest:floor.digest}
}
/** Read-only application boundary. Never query the unanchored candidate database. */
export async function readCertifiedPublication(store:Store,publicKey:string,now=Date.now()):Promise<Certified>{
 checkStore(store)
 return readAt(store,await readFloor(store),publicKey,now)
}
/** Separate authority process only. The reviewer signs an exact complete inventory
 * after independent evidence review; the signer cannot silently approve a candidate.
 * Filesystem implementation is a fixture/adapter, not administrator-proof storage.
 */
export async function certifyReviewedPublication(input:{store:Store;review:Envelope;reviewerPublicKey:string;signingPrivateKey:string;allowGenesis?:boolean},now=Date.now()){
 const {store}=input;checkStore(store)
 const signingKey=createPrivateKey(input.signingPrivateKey),signingPub=createPublicKey(signingKey)
 const reviewerPub=createPublicKey(input.reviewerPublicKey)
 if(signingKey.asymmetricKeyType!=='ed25519'||reviewerPub.asymmetricKeyType!=='ed25519'||signingPub.export({type:'spki',format:'der'}).equals(reviewerPub.export({type:'spki',format:'der'})))throw Error('independent keys required')
 const publicKey=signingPub.export({type:'spki',format:'pem'}).toString()
 const review=signedPayload(input.review,input.reviewerPublicKey) as Review
 if(review.format!==1||review.scope!=='harbourview-globe-review-v1'||!uuid(review.epoch)||!validSeq(review.sequence)||!hex(review.evidenceRoot)||!Number.isSafeInteger(review.issuedAt)||!Number.isSafeInteger(review.expiresAt)||review.issuedAt>now||review.expiresAt<=now||review.expiresAt-review.issuedAt>900000)throw Error('invalid review')
 const rows=normalizedRows(review.rows),{manifest}=projection(rows)
 for(const {fields:f} of Object.values(rows)){
  if(f.tier!==null&&(!f.evidenceKey||!f.verifiedAt||!f.expiresAt||!Number.isFinite(Date.parse(f.verifiedAt))||Date.parse(f.verifiedAt)>now||!Number.isFinite(Date.parse(f.expiresAt))||Date.parse(f.expiresAt)<=now))throw Error('classification not current')
 }
 const lock=join(store.historyDir,'.writer-lock')
 await mkdir(lock,{mode:0o700})
 try{
  let prior:Certified|undefined
  try{prior=await readAt(store,await readFloor(store),publicKey,now,true)}catch(e){if(!missing(e)||!input.allowGenesis)throw e;try{await readFloor(store);throw Error('floor exists but record missing')}catch(inner){if(!missing(inner))throw inner}
   // Explicit genesis may recover only an exact sequence-1 orphan; never reset
   // a missing trusted pointer when a successor already exists.
   const records=(await readdir(store.historyDir)).filter(n=>/^\d{16}\.json$/.test(n))
   if(records.some(n=>n!=='0000000000000001.json'))throw Error('missing floor with successor history')
  }
  const reviewDigest=hash(JSON.stringify(input.review))
  if(prior){
   const old=signedPayload(prior.bundle.checkpoint,publicKey) as {reviewDigest:string}
   if(old.reviewDigest===reviewDigest)return prior.checkpoint
   if(review.epoch!==prior.checkpoint.epoch||review.sequence!==prior.checkpoint.sequence+1||review.previousDigest!==prior.digest||review.issuedAt<prior.checkpoint.issuedAt)throw Error('review continuity rejected')
   for(const [k,t] of Object.entries(prior.manifest)){
    const n=manifest[k]
    if(!n||compare(n.version,t.version)<0||(n.version===t.version&&n.digest!==t.digest))throw Error('inventory omission, rollback or equivocation')
   }
  }else if(!input.allowGenesis||review.sequence!==1||review.previousDigest!==null)throw Error('genesis authorization required')
  const payload=JSON.stringify({format:1,scope:'harbourview-globe-market-access-v1',epoch:review.epoch,sequence:review.sequence,issuedAt:review.issuedAt,expiresAt:review.expiresAt,root:manifestRoot(manifest),previousDigest:review.previousDigest,reviewDigest,evidenceRoot:review.evidenceRoot,keyId:hash(signingPub.export({type:'spki',format:'der'}).toString('base64'))})
  const checkpoint={payload,signature:sign(null,Buffer.from(payload),signingKey).toString('base64')}
  const record=JSON.stringify({format:1,rows,checkpoint})
  if(Buffer.byteLength(record)>LIMIT)throw Error('record bounds')
  // Record first; floor last. A crash between them leaves the previous certified
  // state available. Exact deterministic retry reuses the immutable orphan record.
  await durableFile(recordPath(store,review.sequence),record,false)
  await durableFile(store.floorPath,JSON.stringify({sequence:review.sequence,digest:hash(record)}),true)
  return verifyPublicationCheckpoint(JSON.stringify(checkpoint),publicKey,review.epoch,manifest,now)
 }finally{await rmdir(lock)}
}

/** Drain independently signed review packages in sequence. No candidate database
 * access, no implicit approval, no skipped sequence, and no queue deletion.
 * A failed review remains quarantined by stopping advancement at that sequence.
 */
export async function drainReviewedPublications(input:{store:Store;queueDir:string;reviewerPublicKey:string;signingPrivateKey:string;allowGenesis?:boolean},now=Date.now()){
 checkStore(input.store)
 if(!isAbsolute(input.queueDir)||resolve(input.queueDir)===resolve(input.store.historyDir))throw Error('separate absolute review queue required')
 let floor:Floor|undefined
 try{floor=await readFloor(input.store)}catch(e){if(!missing(e)||!input.allowGenesis)throw e}
 const names=(await readdir(input.queueDir)).filter(n=>/^\d{16}\.json$/.test(n)).sort()
 if(names.length>100000)throw Error('review queue capacity')
 const next=(floor?.sequence??0)+1
 const expected=String(next).padStart(16,'0')+'.json'
 if(!names.includes(expected)){
  if(names.some(n=>n>expected))throw Error('missing review sequence')
  return {processed:0,sequence:floor?.sequence??0}
 }
 // One checkpoint per cycle: bounded work; callers reconcile again while
 // progress exists. No private key or raw evidence goes to the public API.
 const review=JSON.parse(await readBounded(join(input.queueDir,expected))) as Envelope
 const checkpoint=await certifyReviewedPublication({...input,review},now)
 return {processed:1,sequence:checkpoint.sequence}
}
