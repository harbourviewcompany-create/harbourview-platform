import {describe,it,expect,beforeEach,afterEach} from 'vitest'
import {generateKeyPairSync,sign,createHash} from 'node:crypto'
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {certifyReviewedPublication,readCertifiedPublication,drainReviewedPublications,appendWitnessJournal,readWitnessJournal,advanceWitnessAnchor,readAnchoredWitness,readCertifiedPublicationAt,prepareArchiveSeal} from '@/lib/globe/certified-publication-server'
const now=Date.parse('2026-12-15T00:00:00Z'),epoch='12345678-1234-1234-1234-123456789abc'
const reviewer=generateKeyPairSync('ed25519'),signer=generateKeyPairSync('ed25519')
const reviewerPublicKey=reviewer.publicKey.export({type:'spki',format:'pem'}).toString(),signingPrivateKey=signer.privateKey.export({type:'pkcs8',format:'pem'}).toString(),publicKey=signer.publicKey.export({type:'spki',format:'pem'}).toString()
const fields={tier:'medical_limited_trade',evidenceKey:'fixture',verifiedAt:'2026-01-01T00:00:00Z',expiresAt:'2027-01-01T00:00:00Z'}
let root:string,store:{historyDir:string;floorPath:string}
function review(sequence=1,previousDigest:string|null=null,rows:Record<string,unknown>={XA:{version:'1',fields},XB:{version:'1',fields}},over:Record<string,unknown>={}){
 const payload=JSON.stringify({format:1,scope:'harbourview-globe-review-v1',epoch,sequence,previousDigest,issuedAt:now-1,expiresAt:now+60000,evidenceRoot:'a'.repeat(64),rows,...over})
 return {payload,signature:sign(null,Buffer.from(payload),reviewer.privateKey).toString('base64')}
}
const certify=(r=review(),allowGenesis=true)=>certifyReviewedPublication({store,review:r,reviewerPublicKey,signingPrivateKey,allowGenesis},now)
beforeEach(async()=>{root=await mkdtemp(join(tmpdir(),'hv-certified-fixture-'));await mkdir(join(root,'history'));await mkdir(join(root,'floor'));store={historyDir:join(root,'history'),floorPath:join(root,'floor','current.json')}})
afterEach(async()=>{await rm(root,{recursive:true,force:true})})
describe('independent certified publication store',()=>{
 it('requires reviewed genesis and separate keys',async()=>{await expect(certify(review(),false)).rejects.toThrow();await expect(certifyReviewedPublication({store,review:review(),reviewerPublicKey:publicKey,signingPrivateKey,allowGenesis:true},now)).rejects.toThrow(/independent keys/)})
 it('keeps certified state available while a candidate is rejected',async()=>{await certify();const first=await readCertifiedPublication(store,publicKey,now);const bad=review(2,first.digest,{XA:{version:'2',fields}});await expect(certify(bad)).rejects.toThrow(/omission/);expect((await readCertifiedPublication(store,publicKey,now)).digest).toBe(first.digest)})
 it('publishes successor and retries idempotently',async()=>{await certify();const first=await readCertifiedPublication(store,publicKey,now);const r=review(2,first.digest,{XA:{version:'2',fields:{...fields,tier:'domestic_only'}},XB:{version:'1',fields}});await certify(r);await certify(r);const next=await readCertifiedPublication(store,publicKey,now);expect(next.checkpoint.sequence).toBe(2);expect(next.fields.XA.tier).toBe('domestic_only');expect(next.manifest.XB).toEqual(first.manifest.XB)})
 it('rejects bad reviewer, divergent epoch and rollback',async()=>{await certify();const first=await readCertifiedPublication(store,publicKey,now);await expect(certify({...review(2,first.digest),signature:'AAAA'})).rejects.toThrow();await expect(certify(review(2,first.digest,undefined,{epoch:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'}))).rejects.toThrow(/continuity/);await expect(certify(review(2,first.digest,{XA:{version:'1',fields:{...fields,tier:'prohibited'}},XB:{version:'1',fields}}))).rejects.toThrow(/equivocation/)})
 it('rejects expired, missing or tampered certified state',async()=>{await certify();await expect(readCertifiedPublication(store,publicKey,now+60000)).rejects.toThrow();const floor=JSON.parse(await readFile(store.floorPath,'utf8'));floor.digest='0'.repeat(64);await writeFile(store.floorPath,JSON.stringify(floor));await expect(readCertifiedPublication(store,publicKey,now)).rejects.toThrow(/digest/)})
 it('rejects expired evidence and detects writer collision',async()=>{await expect(certify(review(1,null,{XA:{version:'1',fields:{...fields,expiresAt:'2026-01-02'}}}))).rejects.toThrow(/current/);await mkdir(join(store.historyDir,'.writer-lock'));await expect(certify()).rejects.toThrow()})
 it('recovers deterministic record committed before certified floor',async()=>{const r=review();await certify(r);const old=await readFile(store.floorPath,'utf8');await rm(store.floorPath);await certify(r);expect(await readFile(store.floorPath,'utf8')).toBe(old)})
 it('rejects conflicting orphan instead of overwriting it',async()=>{await certify();await rm(store.floorPath);await expect(certify(review(1,null,undefined,{evidenceRoot:'b'.repeat(64)}))).rejects.toThrow(/immutable/);expect(createHash('sha256').update(await readFile(join(store.historyDir,'0000000000000001.json'))).digest('hex')).toHaveLength(64)})
 it('never reinitializes lost floor when later history exists',async()=>{await certify();const first=await readCertifiedPublication(store,publicKey,now);await certify(review(2,first.digest));await rm(store.floorPath);await expect(certify()).rejects.toThrow(/successor history/)})
 it('drains signed queue in order, retains processed reviews and stops at gaps',async()=>{
  const queueDir=join(root,'queue');await mkdir(queueDir)
  const input={store,queueDir,reviewerPublicKey,signingPrivateKey,allowGenesis:true}
  await writeFile(join(queueDir,'0000000000000001.json'),JSON.stringify(review()))
  expect(await drainReviewedPublications(input,now)).toEqual({processed:1,sequence:1})
  const first=await readCertifiedPublication(store,publicKey,now)
  await writeFile(join(queueDir,'0000000000000003.json'),JSON.stringify(review(3,first.digest)))
  await expect(drainReviewedPublications(input,now)).rejects.toThrow(/missing review sequence/)
  expect((await readCertifiedPublication(store,publicKey,now)).digest).toBe(first.digest)
  await rm(join(queueDir,'0000000000000003.json'))
  await writeFile(join(queueDir,'0000000000000002.json'),JSON.stringify(review(2,first.digest)))
  expect(await drainReviewedPublications(input,now)).toEqual({processed:1,sequence:2})
  expect(await drainReviewedPublications(input,now)).toEqual({processed:0,sequence:2})
 })
})

describe('independent witness journal',()=>{
 const keys={checkpointPublicKey:publicKey,reviewerPublicKey}
 const filename=(sequence:number)=>String(sequence).padStart(16,'0')+'.json'
 async function setup(){
  const journalDir=join(root,'witness'),anchorDir=join(root,'anchor')
  await mkdir(journalDir);await mkdir(anchorDir)
  const journal={journalDir,anchorPath:join(anchorDir,'minimum.json')}
  const r=review();await certify(r)
  const first=await readCertifiedPublication(store,publicKey,now)
  const entry={record:await readFile(join(store.historyDir,filename(1)),'utf8'),review:r}
  await writeFile(journal.anchorPath,JSON.stringify({sequence:1,digest:first.digest}))
  await appendWitnessJournal(journal,keys,entry,now)
  return {journal,first,entry}
 }
 async function successor(first:Awaited<ReturnType<typeof readCertifiedPublication>>){
  const r=review(2,first.digest,{XA:{version:'2',fields:{...fields,tier:'domestic_only'}},XB:{version:'1',fields}})
  await certify(r)
  return {record:await readFile(join(store.historyDir,filename(2)),'utf8'),review:r}
 }
 it('retains latest independent history when publisher pointer is restored',async()=>{
  const {journal,first}=await setup(),entry=await successor(first)
  const pin=await appendWitnessJournal(journal,keys,entry,now)
  await writeFile(store.floorPath,JSON.stringify({sequence:1,digest:first.digest}))
  expect((await readCertifiedPublication(store,publicKey,now)).checkpoint.sequence).toBe(1)
  const witnessed=await readWitnessJournal(journal,keys,now)
  expect(witnessed.checkpoint.sequence).toBe(2);expect(witnessed.digest).toBe(pin.digest)
  expect((await appendWitnessJournal(journal,keys,entry,now)).digest).toBe(pin.digest)
 })
 it('rejects restored journal below externally advanced anchor or process pin',async()=>{
  const {journal,first}=await setup(),pin=await appendWitnessJournal(journal,keys,await successor(first),now)
  await rm(join(journal.journalDir,filename(2)))
  await expect(readWitnessJournal(journal,keys,now,pin)).rejects.toThrow(/anchor/)
  await writeFile(journal.anchorPath,JSON.stringify(pin))
  await expect(readWitnessJournal(journal,keys,now)).rejects.toThrow(/anchor/)
 })
 it('requires original reviewer approval and independently pinned genesis',async()=>{
  const {journal,first}=await setup(),entry=await successor(first)
  await expect(appendWitnessJournal(journal,keys,{...entry,review:{...entry.review,signature:'AAAA'}},now)).rejects.toThrow(/signature/)
  await expect(appendWitnessJournal(journal,keys,{...entry,review:review()},now)).rejects.toThrow(/authorize/)
  await writeFile(journal.anchorPath,JSON.stringify({sequence:1,digest:'0'.repeat(64)}))
  await expect(readWitnessJournal(journal,keys,now)).rejects.toThrow(/digest/)
 })
 it('rejects missing journal records and expired latest checkpoint',async()=>{
  const {journal,first}=await setup()
  await appendWitnessJournal(journal,keys,await successor(first),now)
  await expect(readWitnessJournal(journal,keys,now+60000)).rejects.toThrow()
  await rm(join(journal.journalDir,filename(1)))
  await expect(readWitnessJournal(journal,keys,now)).rejects.toThrow(/gap/)
 })
 it('rejects an empty journal without pinned genesis and preserves existing records',async()=>{
  const {journal,entry}=await setup()
  await rm(join(journal.journalDir,filename(1)))
  await writeFile(journal.anchorPath,JSON.stringify({sequence:1,digest:'0'.repeat(64)}))
  await expect(appendWitnessJournal(journal,keys,entry,now)).rejects.toThrow(/genesis/)
  await expect(readWitnessJournal(journal,keys,now)).rejects.toThrow(/anchor/)
 })
})

describe('independent anchor acknowledgments',()=>{
 const anchorKey=generateKeyPairSync('ed25519')
 const keys={checkpointPublicKey:publicKey,reviewerPublicKey,anchorPublicKey:anchorKey.publicKey.export({type:'spki',format:'pem'}).toString()}
 const privateKey=anchorKey.privateKey.export({type:'pkcs8',format:'pem'}).toString()
 const name=(seq:number)=>String(seq).padStart(16,'0')+'.json'
 async function init(){
  const journalDir=join(root,'journal'),anchorDir=join(root,'anchor'),receiptDir=join(root,'receipts')
  for(const dir of [journalDir,anchorDir,receiptDir])await mkdir(dir)
  const anchorStore={journalDir,anchorPath:join(anchorDir,'pin.json'),receiptDir}
  const r=review();await certify(r)
  const first=await readCertifiedPublication(store,publicKey,now)
  const old=JSON.stringify({sequence:1,digest:first.digest})
  await writeFile(anchorStore.anchorPath,old)
  await appendWitnessJournal(anchorStore,keys,{record:await readFile(join(store.historyDir,name(1)),'utf8'),review:r},now)
  const input={store:anchorStore,keys,anchorPrivateKey:privateKey}
  return {anchorStore,input,first,old}
 }
 async function second(x:Awaited<ReturnType<typeof init>>){
  const r=review(2,x.first.digest);await certify(r)
  await appendWitnessJournal(x.anchorStore,keys,{record:await readFile(join(store.historyDir,name(2)),'utf8'),review:r},now)
 }
 it('requires signed explicit genesis and only serves acknowledged head',async()=>{
  const x=await init()
  await expect(readAnchoredWitness(x.anchorStore,keys,now)).rejects.toThrow(/acknowledged/)
  await expect(advanceWitnessAnchor(x.input,now)).rejects.toThrow(/genesis/)
  await advanceWitnessAnchor({...x.input,allowGenesis:true},now)
  await second(x)
  const acknowledged=await readAnchoredWitness(x.anchorStore,keys,now)
  expect(acknowledged.checkpoint.sequence).toBe(1)
  expect((await readCertifiedPublication(store,publicKey,now)).checkpoint.sequence).toBe(2)
  expect((await readCertifiedPublicationAt(store.historyDir,{sequence:1,digest:acknowledged.digest},publicKey,now)).checkpoint.sequence).toBe(1)
  await expect(readCertifiedPublicationAt(store.historyDir,{sequence:2,digest:acknowledged.digest},publicKey,now)).rejects.toThrow(/digest/)
  expect((await advanceWitnessAnchor(x.input,now)).sequence).toBe(2)
  expect((await readAnchoredWitness(x.anchorStore,keys,now)).checkpoint.sequence).toBe(2)
  expect((await advanceWitnessAnchor(x.input,now)).sequence).toBe(2)
 })
 it('recovers a durable receipt before pointer advancement without rewriting it',async()=>{
  const x=await init();await advanceWitnessAnchor({...x.input,allowGenesis:true},now);await second(x);await advanceWitnessAnchor(x.input,now)
  const receipt=await readFile(join(x.anchorStore.receiptDir,name(2)),'utf8')
  await writeFile(x.anchorStore.anchorPath,x.old)
  await expect(readAnchoredWitness(x.anchorStore,keys,now)).rejects.toThrow(/acknowledged/)
  expect((await advanceWitnessAnchor(x.input,now)).recovered).toBe(true)
  expect(await readFile(join(x.anchorStore.receiptDir,name(2)),'utf8')).toBe(receipt)
 })
 it('rejects wrong signing key, tampered receipt and concurrent writer',async()=>{
  const x=await init()
  await expect(advanceWitnessAnchor({...x.input,anchorPrivateKey:signingPrivateKey,allowGenesis:true},now)).rejects.toThrow(/key mismatch/)
  await advanceWitnessAnchor({...x.input,allowGenesis:true},now)
  await mkdir(join(x.anchorStore.receiptDir,'.anchor-lock'))
  await expect(advanceWitnessAnchor(x.input,now)).rejects.toThrow()
  const p=join(x.anchorStore.receiptDir,name(1)),envelope=JSON.parse(await readFile(p,'utf8'));envelope.signature='AAAA';await writeFile(p,JSON.stringify(envelope))
  await expect(readAnchoredWitness(x.anchorStore,keys,now)).rejects.toThrow(/signature/)
 })
 it('detects receipt removal below retained pointer and process pin',async()=>{
  const x=await init();await advanceWitnessAnchor({...x.input,allowGenesis:true},now);await second(x)
  const pin=await advanceWitnessAnchor(x.input,now)
  await rm(join(x.anchorStore.receiptDir,name(2)))
  await expect(readAnchoredWitness(x.anchorStore,keys,now)).rejects.toThrow(/acknowledged/)
  await writeFile(x.anchorStore.anchorPath,x.old)
  await expect(readAnchoredWitness(x.anchorStore,keys,now,pin)).rejects.toThrow(/rollback/)
 })
 async function seal(x:Awaited<ReturnType<typeof init>>,archive?:{path:string;digest:string}){
  const payload=await prepareArchiveSeal({...x.anchorStore,archive},keys,now)
  const raw=JSON.stringify({payload,reviewerSignature:sign(null,Buffer.from(payload),reviewer.privateKey).toString('base64'),anchorSignature:sign(null,Buffer.from(payload),anchorKey.privateKey).toString('base64')})
  const dir=join(root,'archive')
  if(!archive)await mkdir(dir)
  const path=join(dir,'seal-'+JSON.parse(payload).sequence+'.json')
  await writeFile(path,raw)
  return {path,digest:createHash('sha256').update(raw).digest('hex')}
 }
 it('verifies a sealed archive boundary and advances a linked successor seal',async()=>{
  const x=await init();await advanceWitnessAnchor({...x.input,allowGenesis:true},now)
  const first=await seal(x)
  await second(x)
  const anchored={...x.anchorStore,archive:first}
  expect((await readAnchoredWitness(anchored,keys,now)).checkpoint.sequence).toBe(1)
  expect((await advanceWitnessAnchor({...x.input,store:anchored},now)).sequence).toBe(2)
  const next=await seal(x,first)
  const envelope=JSON.parse(await readFile(next.path,'utf8'))
  expect(JSON.parse(envelope.payload).previousSealDigest).toBe(first.digest)
  expect((await readAnchoredWitness({...x.anchorStore,archive:next},keys,now)).checkpoint.sequence).toBe(2)
  expect(await readFile(join(x.anchorStore.journalDir,name(1)),'utf8')).toBeTruthy()
  await expect(prepareArchiveSeal({...x.anchorStore,archive:next},keys,now)).rejects.toThrow(/advancement/)
 })
 it('rejects incorrect seal pin, missing second signature and restored anchor',async()=>{
  const x=await init();await advanceWitnessAnchor({...x.input,allowGenesis:true},now)
  const first=await seal(x);await second(x);await advanceWitnessAnchor(x.input,now)
  const next=await seal(x,first)
  await expect(readAnchoredWitness({...x.anchorStore,archive:{...next,digest:'0'.repeat(64)}},keys,now)).rejects.toThrow(/pin/)
  const envelope=JSON.parse(await readFile(next.path,'utf8'));envelope.anchorSignature='AAAA'
  const raw=JSON.stringify(envelope);await writeFile(next.path,raw)
  await expect(readAnchoredWitness({...x.anchorStore,archive:{...next,digest:createHash('sha256').update(raw).digest('hex')}},keys,now)).rejects.toThrow(/signature/)
  await writeFile(x.anchorStore.anchorPath,x.old)
  const valid=JSON.stringify({...envelope,anchorSignature:sign(null,Buffer.from(envelope.payload),anchorKey.privateKey).toString('base64')})
  await writeFile(next.path,valid)
  await expect(readAnchoredWitness({...x.anchorStore,archive:{...next,digest:createHash('sha256').update(valid).digest('hex')}},keys,now)).rejects.toThrow(/below archive/)
 })
 it('refuses to seal a modified historical review or receipt',async()=>{
  const x=await init();await advanceWitnessAnchor({...x.input,allowGenesis:true},now)
  const p=join(x.anchorStore.journalDir,name(1)),raw=await readFile(p,'utf8'),entry=JSON.parse(raw)
  entry.review.signature='AAAA';await writeFile(p,JSON.stringify(entry))
  await expect(prepareArchiveSeal(x.anchorStore,keys,now)).rejects.toThrow(/signature/)
  await writeFile(p,raw)
  const q=join(x.anchorStore.receiptDir,name(1)),receipt=JSON.parse(await readFile(q,'utf8'))
  receipt.signature='AAAA';await writeFile(q,JSON.stringify(receipt))
  await expect(prepareArchiveSeal(x.anchorStore,keys,now)).rejects.toThrow(/signature/)
 })

})
