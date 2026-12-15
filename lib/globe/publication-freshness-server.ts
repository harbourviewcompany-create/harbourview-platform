import {createPublicKey,randomBytes,verify} from 'node:crypto'
import type {TrustedCheckpoint} from './publication-trust-server'
const SCOPE='harbourview-globe-freshness-v1'
const LIMIT=16384
export class WitnessTemporarilyUnavailable extends Error {}
const transportCodes=new Set(['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EHOSTUNREACH','ENETUNREACH','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'])
function temporaryTransport(error:unknown){const cause=(error as {cause?:{code?:string}})?.cause;return typeof cause?.code==='string'&&transportCodes.has(cause.code)}
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
export type WitnessHead={checkpoint:TrustedCheckpoint;digest:string}
export function freshnessStatement(head:WitnessHead,nonce:string,now:number){
 if(!hex(nonce)||!hex(head.digest)||!hex(head.checkpoint.root)||!Number.isSafeInteger(now)||head.checkpoint.expiresAt<=now)throw Error('invalid witness head')
 return {format:1,scope:SCOPE,nonce,epoch:head.checkpoint.epoch,sequence:head.checkpoint.sequence,root:head.checkpoint.root,digest:head.digest,issuedAt:now,expiresAt:Math.min(now+30000,head.checkpoint.expiresAt)}
}
export type FreshnessProof={format:1;scope:typeof SCOPE;nonce:string;epoch:string;sequence:number;root:string;digest:string;issuedAt:number;expiresAt:number}
export function verifyFreshnessProof(raw:unknown,nonce:string,witnessKey:string,checkpointKey:string,now:number):FreshnessProof{
 const w=createPublicKey(witnessKey),c=createPublicKey(checkpointKey)
 if(w.asymmetricKeyType!=='ed25519'||c.asymmetricKeyType!=='ed25519'||w.export({type:'spki',format:'der'}).equals(c.export({type:'spki',format:'der'})))throw Error('distinct witness required')
 const e=raw as {payload?:unknown;signature?:unknown}
 if(!e||typeof e.payload!=='string'||e.payload.length>LIMIT||typeof e.signature!=='string'||! /^[A-Za-z0-9+/]+={0,2}$/.test(e.signature)||!verify(null,Buffer.from(e.payload),w,Buffer.from(e.signature,'base64')))throw Error('witness signature')
 const s=JSON.parse(e.payload) as FreshnessProof
 if(!hex(nonce)||s.format!==1||s.scope!==SCOPE||s.nonce!==nonce||typeof s.epoch!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s.epoch)||!Number.isSafeInteger(s.sequence)||s.sequence<1||!hex(s.root)||!hex(s.digest)||!Number.isSafeInteger(s.issuedAt)||!Number.isSafeInteger(s.expiresAt)||s.issuedAt>now+5000||s.expiresAt<=now||s.expiresAt<=s.issuedAt||s.expiresAt-s.issuedAt>30000)throw Error('witness continuity or freshness mismatch')
 return s
}
export function matchFreshnessProof(proof:FreshnessProof,head:WitnessHead,now:number){
 if(proof.epoch!==head.checkpoint.epoch||proof.sequence!==head.checkpoint.sequence||proof.root!==head.checkpoint.root||proof.digest!==head.digest||proof.expiresAt>head.checkpoint.expiresAt||proof.expiresAt<=now||head.checkpoint.expiresAt<=now)throw Error('witness continuity or freshness mismatch')
 return proof
}
export function verifyFreshness(raw:unknown,head:WitnessHead,nonce:string,witnessKey:string,checkpointKey:string,now:number){
 return matchFreshnessProof(verifyFreshnessProof(raw,nonce,witnessKey,checkpointKey,now),head,now)
}
/** HTTPS configuration only. No user-supplied destination, forwarded credentials or redirects. */
export async function discoverIndependentFreshness(config:{url:string;witnessKey:string;checkpointKey:string},fetcher:typeof fetch=fetch,clock:()=>number=Date.now){
 const url=new URL(config.url)
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('invalid witness URL')
 const nonce=randomBytes(32).toString('hex')
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000)
 try{
  let response:Response
  try{response=await fetcher(url,{method:'POST',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({nonce}),signal:controller.signal})}
  catch(error){if(controller.signal.aborted||temporaryTransport(error))throw new WitnessTemporarilyUnavailable('witness transport interrupted');throw error}
  if(response.status===429)throw new WitnessTemporarilyUnavailable('witness overloaded')
  if(!response.ok||!response.body)throw Error('witness integrity or availability unclassified')
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
  let size=0,body=''
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>LIMIT)throw Error('witness response bounds');body+=decoder.decode(value,{stream:true})}body+=decoder.decode()}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  return verifyFreshnessProof(JSON.parse(body),nonce,config.witnessKey,config.checkpointKey,clock())
 }finally{clearTimeout(timer)}
}

export async function requireIndependentFreshness(head:WitnessHead,config:{url:string;witnessKey:string;checkpointKey:string},fetcher:typeof fetch=fetch,clock:()=>number=Date.now){
 const proof=await discoverIndependentFreshness(config,fetcher,clock)
 return matchFreshnessProof(proof,head,clock())
}
