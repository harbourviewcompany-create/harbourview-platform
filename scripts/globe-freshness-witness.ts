/** Separate operator process, behind separately managed TLS. No candidate DB access. */
import {createServer} from 'node:http'
import {createPrivateKey,createPublicKey,sign} from 'node:crypto'
import {open} from 'node:fs/promises'
import {constants} from 'node:fs'
import {isAbsolute} from 'node:path'
import {readAnchoredWitness,type WitnessPin} from '../lib/globe/certified-publication-server'
import {freshnessStatement} from '../lib/globe/publication-freshness-server'
function path(name:string){const p=process.env[name];if(!p||!isAbsolute(p))throw Error('absolute witness path required');return p}
async function keyFile(p:string,privateKey:boolean){
 const f=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW)
 try{const s=await f.stat();if(!s.isFile()||s.size<1||s.size>8192||(privateKey&&((s.mode&0o077)!==0||(typeof process.getuid==='function'&&s.uid!==process.getuid()))))throw Error('key permissions');return await f.readFile('utf8')}finally{await f.close()}
}
function archiveSelection(){
 const path=process.env.HV_WITNESS_ARCHIVE_SEAL_PATH,digest=process.env.HV_WITNESS_ARCHIVE_SEAL_DIGEST
 if(!path&&!digest)return undefined
 if(!path||!isAbsolute(path)||!digest||! /^[0-9a-f]{64}$/.test(digest))throw Error('incomplete archive seal configuration')
 return {path,digest}
}
async function main(){
 const journal={journalDir:path('HV_WITNESS_JOURNAL_DIR'),anchorPath:path('HV_WITNESS_ANCHOR_PATH'),receiptDir:path('HV_WITNESS_RECEIPT_DIR'),archive:archiveSelection()}
 const checkpointKey=await keyFile(path('HV_WITNESS_CHECKPOINT_PUBLIC_KEY_PATH'),false),witnessKey=createPrivateKey(await keyFile(path('HV_WITNESS_SIGNING_KEY_PATH'),true))
 const w=createPublicKey(witnessKey),c=createPublicKey(checkpointKey)
 if(w.asymmetricKeyType!=='ed25519'||c.asymmetricKeyType!=='ed25519'||w.export({type:'spki',format:'der'}).equals(c.export({type:'spki',format:'der'})))throw Error('distinct witness required')
 const reviewerPublicKey=await keyFile(path('HV_WITNESS_REVIEWER_PUBLIC_KEY_PATH'),false)
 const anchorPublicKey=await keyFile(path('HV_WITNESS_ANCHOR_PUBLIC_KEY_PATH'),false)
 const keys={checkpointPublicKey:checkpointKey,reviewerPublicKey,anchorPublicKey}
 const allKeys=[checkpointKey,reviewerPublicKey,anchorPublicKey,w.export({type:'spki',format:'pem'}).toString()].map(k=>createPublicKey(k).export({type:'spki',format:'der'}).toString('base64'))
 if(new Set(allKeys).size!==4)throw Error('four independent trust roles required')
 const initial=await readAnchoredWitness(journal,keys)
 let pin:WitnessPin={sequence:initial.checkpoint.sequence,digest:initial.digest}
 // Serialize verification so concurrent requests cannot regress the process pin.
 let verification=Promise.resolve()
 const port=Number(process.env.HV_WITNESS_PORT??'8787')
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('invalid port')
 let active=0
 const server=createServer({requestTimeout:5000,headersTimeout:5000,maxHeaderSize:4096},async(req,res)=>{
  const reply=(status:number,body:unknown)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body))}
  if(req.method!=='POST'||req.url!=='/v1/freshness'||req.headers['content-type']!=='application/json'){reply(404,{error:'not_found'});return}
  if(active>=16){reply(429,{error:'busy'});return}
  active++
  try{
   let size=0;const chunks:Buffer[]=[]
   for await(const chunk of req){const bytes=Buffer.from(chunk);size+=bytes.length;if(size>256){reply(413,{error:'invalid_request'});return}chunks.push(bytes)}
   const q=JSON.parse(Buffer.concat(chunks).toString('utf8'))
   if(typeof q.nonce!=='string'||! /^[0-9a-f]{64}$/.test(q.nonce)||Object.keys(q).length!==1){reply(400,{error:'invalid_request'});return}
   const read=verification.then(async()=>{
    const head=await readAnchoredWitness(journal,keys,Date.now(),pin)
    pin={sequence:head.checkpoint.sequence,digest:head.digest}
    return head
   })
   verification=read.then(()=>{},()=>{})
   const head=await read
   const payload=JSON.stringify(freshnessStatement(head,q.nonce,Date.now()))
   reply(200,{payload,signature:sign(null,Buffer.from(payload),witnessKey).toString('base64')})
  }catch{if(!res.headersSent)reply(409,{error:'witness_state_unverified'})}finally{active--}
 })
 server.listen(port,'127.0.0.1',()=>console.log('GLOBE_WITNESS_READY'))
 const stop=()=>server.close()
 process.once('SIGTERM',stop);process.once('SIGINT',stop)
}
void main().catch(()=>{console.error('GLOBE_WITNESS_STARTUP_BLOCKED');process.exitCode=1})
