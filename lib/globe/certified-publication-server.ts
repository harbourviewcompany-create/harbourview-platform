import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { constants } from 'node:fs'
import { open, mkdir, rmdir, link, rename, unlink, readdir, realpath } from 'node:fs/promises'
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
function verifyRecord(raw:string,floor:Floor,publicKey:string,now:number,historyOnly=false):Certified{
 if(hash(raw)!==floor.digest)throw Error('certified floor digest mismatch')
 const bundle=JSON.parse(raw) as Bundle
 if(bundle.format!==1)throw Error('bundle format')
 const rows=normalizedRows(bundle.rows),{manifest,fields}=projection(rows)
 const p=signedPayload(bundle.checkpoint,publicKey) as TrustedCheckpoint & {previousDigest:string|null;reviewDigest:string;evidenceRoot:string;keyId:string}
 if(!hex(p.reviewDigest)||!hex(p.evidenceRoot)||p.keyId!==hash(createPublicKey(publicKey).export({type:'spki',format:'der'}).toString('base64'))||(p.sequence===1?p.previousDigest!==null:!hex(p.previousDigest))||p.sequence!==floor.sequence)throw Error('checkpoint continuity fields')
 const checkpoint=verifyPublicationCheckpoint(JSON.stringify(bundle.checkpoint),publicKey,p.epoch,manifest,historyOnly?p.issuedAt:now)
 return {manifest,fields,checkpoint,bundle:{...bundle,rows},digest:floor.digest}
}
async function readAt(store:Store,floor:Floor,publicKey:string,now:number,historyOnly=false):Promise<Certified>{
 return verifyRecord(await readBounded(recordPath(store,floor.sequence)),floor,publicKey,now,historyOnly)
}
/** Read-only application boundary. Never query the unanchored candidate database. */
export async function readCertifiedPublication(store:Store,publicKey:string,now=Date.now()):Promise<Certified>{
 checkStore(store)
 return readAt(store,await readFloor(store),publicKey,now)
}
/** Public read by a verified witness pin. The caller must verify a fresh signed
 * challenge before selecting this immutable record. No mutable floor is read. */
export async function readCertifiedPublicationAt(historyDir:string,pin:WitnessPin,publicKey:string,now=Date.now()):Promise<Certified>{
 if(!isAbsolute(historyDir)||!validSeq(pin.sequence)||!hex(pin.digest))throw Error('invalid witnessed record selection')
 const raw=await readBounded(join(historyDir,String(pin.sequence).padStart(16,'0')+'.json'))
 return verifyRecord(raw,{sequence:pin.sequence,digest:pin.digest},publicKey,now)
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


// Independent witness journal: no mutable local head pointer. The external
// anchor is supplied by a separately administered protected monotonic store.
// This filesystem adapter cannot protect against rollback of ALL trust stores.
export type WitnessJournal={journalDir:string;anchorPath:string}
export type WitnessPin={sequence:number;digest:string}
type JournalEntry={record:string;review:Envelope}
type JournalKeys={checkpointPublicKey:string;reviewerPublicKey:string}
const JOURNAL_MAX_RECORDS=100000
const JOURNAL_AUDIT_BYTES=128*1024*1024
const journalPath=(j:WitnessJournal,sequence:number)=>join(j.journalDir,String(sequence).padStart(16,'0')+'.json')
async function checkJournal(j:WitnessJournal){
 if(!isAbsolute(j.journalDir)||!isAbsolute(j.anchorPath))throw Error('absolute witness paths required')
 const dir=await realpath(j.journalDir),anchorDir=await realpath(dirname(j.anchorPath))
 if(dir===anchorDir||anchorDir.startsWith(dir+'/')||dir.startsWith(anchorDir+'/'))throw Error('separate witness anchor required')
}
async function readAnchor(j:WitnessJournal):Promise<WitnessPin>{
 const a=JSON.parse(await readBounded(j.anchorPath))
 if(!validSeq(a.sequence)||!hex(a.digest))throw Error('invalid external witness anchor')
 return {sequence:a.sequence,digest:a.digest}
}
function reviewedRecord(entry:JournalEntry,keys:JournalKeys,now:number,historyOnly:boolean):Certified{
 if(!entry||typeof entry.record!=='string'||Buffer.byteLength(entry.record)>LIMIT)throw Error('invalid journal entry')
 const signer=createPublicKey(keys.checkpointPublicKey),reviewer=createPublicKey(keys.reviewerPublicKey)
 if(signer.asymmetricKeyType!=='ed25519'||reviewer.asymmetricKeyType!=='ed25519'||signer.export({type:'spki',format:'der'}).equals(reviewer.export({type:'spki',format:'der'})))throw Error('independent reviewer required')
 const bundle=JSON.parse(entry.record) as Bundle
 const p=signedPayload(bundle.checkpoint,keys.checkpointPublicKey) as TrustedCheckpoint & {previousDigest:string|null;reviewDigest:string;evidenceRoot:string}
 if(!validSeq(p.sequence))throw Error('invalid record sequence')
 const record=verifyRecord(entry.record,{sequence:p.sequence,digest:hash(entry.record)},keys.checkpointPublicKey,now,historyOnly)
 const review=signedPayload(entry.review,keys.reviewerPublicKey) as Review
 if(review.format!==1||review.scope!=='harbourview-globe-review-v1'||review.epoch!==p.epoch||review.sequence!==p.sequence||review.previousDigest!==p.previousDigest||
 review.issuedAt!==p.issuedAt||review.expiresAt!==p.expiresAt||review.evidenceRoot!==p.evidenceRoot||!hex(review.evidenceRoot)||
 hash(JSON.stringify(entry.review))!==p.reviewDigest||JSON.stringify(normalizedRows(review.rows))!==JSON.stringify(record.bundle.rows))throw Error('review does not authorize exact record')
 for(const {fields:f} of Object.values(record.bundle.rows)){
  if(f.tier!==null&&(!f.evidenceKey||!f.verifiedAt||!f.expiresAt||!Number.isFinite(Date.parse(f.verifiedAt))||Date.parse(f.verifiedAt)>p.issuedAt||
  !Number.isFinite(Date.parse(f.expiresAt))||Date.parse(f.expiresAt)<=p.issuedAt))throw Error('review evidence not current at issuance')
 }
 return record
}
function witnessSuccessor(prior:Certified|undefined,next:Certified){
 const p=JSON.parse(next.bundle.checkpoint.payload) as {previousDigest:string|null}
 if(!prior){if(next.checkpoint.sequence!==1||p.previousDigest!==null)throw Error('invalid witness genesis');return}
 if(next.checkpoint.sequence!==prior.checkpoint.sequence+1||next.checkpoint.epoch!==prior.checkpoint.epoch||p.previousDigest!==prior.digest||next.checkpoint.issuedAt<prior.checkpoint.issuedAt)throw Error('witness history discontinuity')
 for(const [key,old] of Object.entries(prior.manifest)){
  const token=next.manifest[key]
  if(!token||compare(token.version,old.version)<0||(token.version===old.version&&token.digest!==old.digest))throw Error('witness jurisdiction rollback or omission')
 }
}
async function journalCount(j:WitnessJournal){
 const names=(await readdir(j.journalDir)).filter(n=>/^\d{16}\.json$/.test(n)).sort()
 if(names.length>JOURNAL_MAX_RECORDS||names.some((n,i)=>n!==String(i+1).padStart(16,'0')+'.json'))throw Error('witness journal gap or bounds')
 return names.length
}
async function readJournalRecord(j:WitnessJournal,sequence:number,keys:JournalKeys,now:number,historyOnly:boolean){
 const raw=await readBounded(journalPath(j,sequence)),entry=JSON.parse(raw) as JournalEntry
 const record=reviewedRecord(entry,keys,now,historyOnly)
 if(record.checkpoint.sequence!==sequence)throw Error('journal filename mismatch')
 return {record,bytes:Buffer.byteLength(raw),entryDigest:hash(raw)}
}
/** Cold start audits every record. A live witness may resume from its own verified
 * in-memory pin, which is rechecked on disk. The external anchor is checked each
 * time. No fresh-device guarantee if both journal and external anchor roll back. */
export async function readWitnessJournal(j:WitnessJournal,keys:JournalKeys,now=Date.now(),pin?:WitnessPin,historyOnly=false):Promise<Certified>{
 await checkJournal(j)
 const anchor=await readAnchor(j),count=await journalCount(j)
 if(count<anchor.sequence||!count||(pin&&count<pin.sequence))throw Error('witness journal below trusted anchor')
 const anchored=(await readJournalRecord(j,anchor.sequence,keys,now,true)).record
 if(anchored.digest!==anchor.digest)throw Error('external anchor digest mismatch')
 let prior:Certified|undefined,bytes=0,start=1
 if(pin){
  const pinned=await readJournalRecord(j,pin.sequence,keys,now,true)
  if(pinned.record.digest!==pin.digest)throw Error('witness pin rollback')
  prior=pinned.record;bytes=pinned.bytes;start=pin.sequence+1
 }
 for(let seq=start;seq<=count;seq++){
  const item=await readJournalRecord(j,seq,keys,now,true)
  bytes+=item.bytes
  if(bytes>JOURNAL_AUDIT_BYTES)throw Error('witness audit capacity')
  witnessSuccessor(prior,item.record);prior=item.record
 }
 if(!prior)throw Error('empty witness journal')
 if(historyOnly)return prior
 const current=(await readJournalRecord(j,count,keys,now,false)).record
 if(current.digest!==prior.digest)throw Error('witness head changed during verification')
 return current
}
/** Operator-only import. Never reads or trusts the candidate database or the
 * publisher's mutable floor. Exact retry is safe; conflicting entry is rejected. */
export async function appendWitnessJournal(j:WitnessJournal,keys:JournalKeys,entry:JournalEntry,now=Date.now()){
 await checkJournal(j)
 const lock=join(j.journalDir,'.writer-lock')
 await mkdir(lock,{mode:0o700})
 try{
  const next=reviewedRecord(entry,keys,now,true),count=await journalCount(j),anchor=await readAnchor(j)
  let prior:Certified|undefined
  if(count)prior=await readWitnessJournal(j,keys,now,undefined,true)
  else if(anchor.sequence!==1||anchor.digest!==next.digest)throw Error('externally pinned genesis required')
  if(next.checkpoint.sequence<=count){
   const old=(await readJournalRecord(j,next.checkpoint.sequence,keys,now,true)).record
   if(old.digest!==next.digest)throw Error('witness immutable record conflict')
   return {sequence:old.checkpoint.sequence,digest:old.digest}
  }
  witnessSuccessor(prior,next)
  const raw=JSON.stringify(entry)
  if(Buffer.byteLength(raw)>LIMIT)throw Error('witness record bounds')
  await durableFile(journalPath(j,next.checkpoint.sequence),raw,false)
  return {sequence:next.checkpoint.sequence,digest:next.digest}
 }finally{await rmdir(lock)}
}


// Independently administered receipt store. The pointer is a compatibility
// projection, not the authority: immutable receipts are checked before use.
export type ArchiveSelection={path:string;digest:string}
export type AnchorStore=WitnessJournal & {receiptDir:string;archive?:ArchiveSelection}
type AnchorReceipt={format:1;scope:'harbourview-globe-anchor-v1';epoch:string;sequence:number;digest:string;root:string;previousReceiptDigest:string|null}
type AnchorKeys=JournalKeys & {anchorPublicKey:string}
const receiptPath=(store:AnchorStore,sequence:number)=>join(store.receiptDir,String(sequence).padStart(16,'0')+'.json')
async function checkAnchorStore(store:AnchorStore,keys:AnchorKeys){
 await checkJournal(store)
 if(!isAbsolute(store.receiptDir))throw Error('absolute receipt directory required')
 const dirs=await Promise.all([store.journalDir,dirname(store.anchorPath),store.receiptDir].map(p=>realpath(p)))
 if(dirs.some((p,i)=>dirs.some((q,k)=>i!==k&&(p===q||p.startsWith(q+'/')))))throw Error('separate receipt storage required')
 const publicKeys=[keys.checkpointPublicKey,keys.reviewerPublicKey,keys.anchorPublicKey].map(k=>createPublicKey(k))
 if(publicKeys.some(k=>k.asymmetricKeyType!=='ed25519')||new Set(publicKeys.map(k=>k.export({type:'spki',format:'der'}).toString('base64'))).size!==3)throw Error('distinct anchor key required')
}
async function auditReceipts(store:AnchorStore,keys:AnchorKeys,boundary?:VerifiedArchiveBoundary){
 const names=(await readdir(store.receiptDir)).filter(n=>/^\d{16}\.json$/.test(n)).sort()
 if(names.length>JOURNAL_MAX_RECORDS||names.some((n,i)=>n!==String(i+1).padStart(16,'0')+'.json'))throw Error('anchor receipt gap or bounds')
 let last:AnchorReceipt|undefined=boundary?.receipt,digest:string|null=boundary?.seal.receiptDigest??null
 const start=boundary?.seal.sequence??0
 if(names.length<start)throw Error('receipt history below archive boundary')
 for(let i=start;i<names.length;i++){
  const raw=await readBounded(receiptPath(store,i+1))
  if(Buffer.byteLength(raw)>8192)throw Error('receipt bounds')
  const p=signedPayload(JSON.parse(raw),keys.anchorPublicKey) as AnchorReceipt
  if(p.format!==1||p.scope!=='harbourview-globe-anchor-v1'||!uuid(p.epoch)||p.sequence!==i+1||!hex(p.digest)||!hex(p.root)||p.previousReceiptDigest!==digest||(last&&p.epoch!==last.epoch))throw Error('anchor receipt continuity')
  last=p;digest=hash(raw)
 }
 return {last,digest}
}
async function matchReceipt(store:AnchorStore,keys:AnchorKeys,receipt:AnchorReceipt,now:number,historyOnly:boolean){
 const {record}=await readJournalRecord(store,receipt.sequence,keys,now,historyOnly)
 if(record.digest!==receipt.digest||record.checkpoint.root!==receipt.root||record.checkpoint.epoch!==receipt.epoch)throw Error('receipt journal mismatch')
 return record
}
/** Witness must not attest an unacknowledged journal successor or a restored
 * pointer. Only the independently signed receipt head is eligible. */
export async function readAnchoredWitness(store:AnchorStore,keys:AnchorKeys,now=Date.now(),pin?:WitnessPin){
 await checkAnchorStore(store,keys)
 const boundary=await loadArchiveBoundary(store,keys,now)
 const {last}=await auditReceipts(store,keys,boundary),anchor=await readAnchor(store)
 if(!last||last.sequence!==anchor.sequence||last.digest!==anchor.digest)throw Error('anchor pointer not acknowledged')
 if(pin&&(last.sequence<pin.sequence||(last.sequence===pin.sequence&&last.digest!==pin.digest)))throw Error('anchor process rollback')
 const base=boundary?{sequence:boundary.seal.sequence,digest:boundary.seal.publicationDigest}:undefined
 const effectivePin=pin&&(!base||pin.sequence>=base.sequence)?pin:base
 const head=await readWitnessJournal(store,keys,now,effectivePin,true)
 if(head.checkpoint.sequence<last.sequence)throw Error('anchor beyond verified journal')
 return matchReceipt(store,keys,last,now,false)
}
/** Separate anchor operator. Receipt first, pointer last. On interruption,
 * verify the exact orphan receipt and finish the pointer update, never resign
 * a different record at an existing sequence. Only explicit genesis is allowed. */
export async function advanceWitnessAnchor(input:{store:AnchorStore;keys:AnchorKeys;anchorPrivateKey:string;allowGenesis?:boolean},now=Date.now()){
 const {store,keys}=input
 await checkAnchorStore(store,keys)
 const privateKey=createPrivateKey(input.anchorPrivateKey)
 if(privateKey.asymmetricKeyType!=='ed25519'||!createPublicKey(privateKey).export({type:'spki',format:'der'}).equals(createPublicKey(keys.anchorPublicKey).export({type:'spki',format:'der'})))throw Error('anchor signing key mismatch')
 const lock=join(store.receiptDir,'.anchor-lock')
 await mkdir(lock,{mode:0o700})
 try{
  const boundary=await loadArchiveBoundary(store,keys,now)
  const anchor=await readAnchor(store),{last,digest}=await auditReceipts(store,keys,boundary)
  // Full journal audit includes original reviewer authorization and predecessor links.
  const head=await readWitnessJournal(store,keys,now,boundary?{sequence:boundary.seal.sequence,digest:boundary.seal.publicationDigest}:undefined,true)
  if(last){
   await matchReceipt(store,keys,last,now,true)
   if(anchor.sequence>last.sequence||(anchor.sequence===last.sequence&&anchor.digest!==last.digest)||anchor.sequence<last.sequence-1)throw Error('anchor pointer divergence')
   if(anchor.sequence===last.sequence-1){
    const previous=JSON.parse(await readBounded(receiptPath(store,anchor.sequence)))
    const p=signedPayload(previous,keys.anchorPublicKey) as AnchorReceipt
    if(p.digest!==anchor.digest)throw Error('anchor recovery predecessor mismatch')
    await durableFile(store.anchorPath,JSON.stringify({sequence:last.sequence,digest:last.digest}),true)
    return {sequence:last.sequence,digest:last.digest,recovered:true}
   }
   if(head.checkpoint.sequence===last.sequence)return {sequence:last.sequence,digest:last.digest,recovered:false}
  }else if(!input.allowGenesis||anchor.sequence!==1)throw Error('explicit pinned anchor genesis required')
  const sequence=last?last.sequence+1:1
  const next=(await readJournalRecord(store,sequence,keys,now,true)).record
  if(!last&&next.digest!==anchor.digest)throw Error('anchor genesis digest mismatch')
  if(last&&next.checkpoint.epoch!==last.epoch)throw Error('anchor epoch transition forbidden')
  const receipt:AnchorReceipt={format:1,scope:'harbourview-globe-anchor-v1',epoch:next.checkpoint.epoch,sequence,digest:next.digest,root:next.checkpoint.root,previousReceiptDigest:digest}
  const payload=JSON.stringify(receipt)
  const envelope=JSON.stringify({payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64')})
  await durableFile(receiptPath(store,sequence),envelope,false)
  await durableFile(store.anchorPath,JSON.stringify({sequence,digest:next.digest}),true)
  return {sequence,digest:next.digest,recovered:false}
 }finally{await rmdir(lock)}
}


// Audit seals are offline, dual-authorized archive boundaries, not new
// publication authority. All original records and receipts remain retained.
type ArchiveSeal={format:1;scope:'harbourview-globe-archive-v1';epoch:string;sequence:number;publicationDigest:string;root:string;receiptDigest:string;historyCommitment:string;previousSealDigest:string|null}
type VerifiedArchiveBoundary={seal:ArchiveSeal;receipt:AnchorReceipt;record:Certified}
const ARCHIVE_MAX_ENTRIES=2048
const ARCHIVE_MAX_BYTES=128*1024*1024
function validateSeal(p:ArchiveSeal){
 if(!p||p.format!==1||p.scope!=='harbourview-globe-archive-v1'||!uuid(p.epoch)||!validSeq(p.sequence)||!hex(p.publicationDigest)||!hex(p.root)||!hex(p.receiptDigest)||!hex(p.historyCommitment)||(p.previousSealDigest!==null&&!hex(p.previousSealDigest)))throw Error('invalid archive seal')
 return p
}
function receiptForRecord(raw:string,keys:AnchorKeys,record:Certified,previous:string|null|undefined){
 if(Buffer.byteLength(raw)>8192)throw Error('receipt bounds')
 const receipt=signedPayload(JSON.parse(raw),keys.anchorPublicKey) as AnchorReceipt
 if(receipt.format!==1||receipt.scope!=='harbourview-globe-anchor-v1'||receipt.sequence!==record.checkpoint.sequence||receipt.epoch!==record.checkpoint.epoch||receipt.root!==record.checkpoint.root||receipt.digest!==record.digest||
 (previous!==undefined&&receipt.previousReceiptDigest!==previous)||(receipt.sequence===1?receipt.previousReceiptDigest!==null:!hex(receipt.previousReceiptDigest)))throw Error('archive receipt continuity or record mismatch')
 return receipt
}
/** Both signatures authorize the same bytes. The exact seal digest is pinned
 * outside journal and receipt restoration boundaries; never auto-discover it. */
async function loadArchiveBoundary(store:AnchorStore,keys:AnchorKeys,now:number):Promise<VerifiedArchiveBoundary|undefined>{
 if(!store.archive)return undefined
 const {path,digest}=store.archive
 if(!isAbsolute(path)||!hex(digest))throw Error('invalid archive selection')
 const archiveDir=await realpath(dirname(path))
 const dirs=await Promise.all([store.journalDir,store.receiptDir,dirname(store.anchorPath)].map(p=>realpath(p)))
 if(dirs.some(p=>p===archiveDir||p.startsWith(archiveDir+'/')||archiveDir.startsWith(p+'/')))throw Error('separate archive seal location required')
 const raw=await readBounded(path)
 if(Buffer.byteLength(raw)>16384||hash(raw)!==digest)throw Error('archive seal pin mismatch')
 const e=JSON.parse(raw) as {payload:string;reviewerSignature:string;anchorSignature:string}
 const seal=validateSeal(signedPayload({payload:e.payload,signature:e.reviewerSignature},keys.reviewerPublicKey) as ArchiveSeal)
 signedPayload({payload:e.payload,signature:e.anchorSignature},keys.anchorPublicKey)
 const anchor=await readAnchor(store)
 if(anchor.sequence<seal.sequence)throw Error('anchor below archive boundary')
 const item=await readJournalRecord(store,seal.sequence,keys,now,true)
 const receiptRaw=await readBounded(receiptPath(store,seal.sequence))
 const receipt=receiptForRecord(receiptRaw,keys,item.record,undefined)
 if(item.record.digest!==seal.publicationDigest||item.record.checkpoint.root!==seal.root||item.record.checkpoint.epoch!==seal.epoch||hash(receiptRaw)!==seal.receiptDigest)throw Error('archive boundary mismatch')
 if(anchor.sequence===seal.sequence&&anchor.digest!==seal.publicationDigest)throw Error('archive anchor mismatch')
 return {seal,receipt,record:item.record}
}
/** Produce deterministic unsigned bytes for independent reviewer and anchor
 * operators to inspect/sign. No keys are accepted and no files are mutated.
 * Each segment re-verifies exact journal and receipt bytes and all transitions. */
export async function prepareArchiveSeal(store:AnchorStore,keys:AnchorKeys,now=Date.now()):Promise<string>{
 await checkAnchorStore(store,keys)
 const base=await loadArchiveBoundary(store,keys,now)
 const anchor=await readAnchor(store),count=await journalCount(store)
 const start=(base?.seal.sequence??0)+1
 if(anchor.sequence<start||anchor.sequence>count||anchor.sequence-start+1>ARCHIVE_MAX_ENTRIES)throw Error('archive segment bounds or no advancement')
 let prior=base?.record,receiptDigest=base?.seal.receiptDigest??null,commitment=base?.seal.historyCommitment??hash('harbourview-globe-archive-genesis-v1'),bytes=0
 for(let sequence=start;sequence<=anchor.sequence;sequence++){
  const item=await readJournalRecord(store,sequence,keys,now,true)
  const receiptRaw=await readBounded(receiptPath(store,sequence))
  bytes+=item.bytes+Buffer.byteLength(receiptRaw)
  if(bytes>ARCHIVE_MAX_BYTES)throw Error('archive segment byte bounds')
  witnessSuccessor(prior,item.record)
  receiptForRecord(receiptRaw,keys,item.record,receiptDigest)
  receiptDigest=hash(receiptRaw)
  commitment=hash(JSON.stringify(['harbourview-globe-archive-entry-v1',commitment,sequence,item.entryDigest,receiptDigest]))
  prior=item.record
 }
 if(!prior||prior.digest!==anchor.digest||!receiptDigest)throw Error('archive anchor changed or incomplete')
 const last=await readAnchor(store)
 if(last.sequence!==anchor.sequence||last.digest!==anchor.digest)throw Error('archive anchor changed during audit')
 const seal:ArchiveSeal={format:1,scope:'harbourview-globe-archive-v1',epoch:prior.checkpoint.epoch,sequence:prior.checkpoint.sequence,publicationDigest:prior.digest,root:prior.checkpoint.root,receiptDigest,historyCommitment:commitment,previousSealDigest:store.archive?.digest??null}
 return JSON.stringify(seal)
}
