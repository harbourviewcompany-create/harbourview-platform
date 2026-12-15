import { createHash, createPublicKey, verify } from 'node:crypto'
import { parsePublicationVector, type PublicationToken } from './versioned-publication'

export const MAX_CHECKPOINT_LIFETIME_MS=15*60*1000
export type TrustedCheckpoint={epoch:string; sequence:number; issuedAt:number; expiresAt:number; root:string}
export const manifestRoot=(manifest:Record<string,PublicationToken>)=>createHash('sha256').update(JSON.stringify(Object.keys(manifest).sort().map(key=>[key,manifest[key].version,manifest[key].digest]))).digest('hex')
export function verifyPublicationCheckpoint(envelope:string|undefined,key:string|undefined,epoch:unknown,manifest:Record<string,PublicationToken>,now:number):TrustedCheckpoint{
 if(!envelope||!key||envelope.length>16384||key.length>8192)throw Error('trust anchor unavailable')
 const outer=JSON.parse(envelope)
 if(typeof outer.payload!=='string'||typeof outer.signature!=='string'||! /^[A-Za-z0-9+/]+={0,2}$/.test(outer.signature))throw Error('checkpoint envelope')
 const pub=createPublicKey(key)
 if(pub.asymmetricKeyType!=='ed25519'||!verify(null,Buffer.from(outer.payload,'utf8'),pub,Buffer.from(outer.signature,'base64')))throw Error('checkpoint signature')
 const p=JSON.parse(outer.payload)
 if(p.format!==1||p.scope!=='harbourview-globe-market-access-v1'||typeof p.epoch!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.epoch)||p.epoch!==epoch||
 !Number.isSafeInteger(p.sequence)||p.sequence<1||!Number.isSafeInteger(p.issuedAt)||!Number.isSafeInteger(p.expiresAt)||p.issuedAt>now||p.expiresAt<=now||p.expiresAt-p.issuedAt>MAX_CHECKPOINT_LIFETIME_MS||
 p.root!==manifestRoot(parsePublicationVector(manifest)))throw Error('checkpoint mismatch or expiry')
 return {epoch:p.epoch,sequence:p.sequence,issuedAt:p.issuedAt,expiresAt:p.expiresAt,root:p.root}
}
