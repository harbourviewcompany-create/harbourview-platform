import {describe,it,expect} from 'vitest'
import {generateKeyPairSync,sign,createHash} from 'node:crypto'
import {verifyPublicationCheckpoint,manifestRoot} from '@/lib/globe/publication-trust-server'
import {advanceDurablePublication} from '@/lib/globe/durable-publication'
const epoch='12345678-1234-1234-1234-123456789abc', now=Date.parse('2026-12-15T00:00:00Z')
const keys=generateKeyPairSync('ed25519'), pub=keys.publicKey.export({type:'spki',format:'pem'}).toString()
const fields={tier:'medical_limited_trade',evidenceKey:'fixture',verifiedAt:'2026-01-01T00:00:00Z',expiresAt:'2027-01-01T00:00:00Z'}
const manifest={XA:{version:'2',digest:createHash('sha256').update(JSON.stringify(fields)).digest('hex')}}
const cp={format:1,scope:'harbourview-globe-market-access-v1',epoch,sequence:2,issuedAt:now-1,expiresAt:now+1000,root:manifestRoot(manifest)}
const envelope=(over={})=>{const payload=JSON.stringify({...cp,...over});return JSON.stringify({payload,signature:sign(null,Buffer.from(payload),keys.privateKey).toString('base64')})}
describe('independent publication checkpoint',()=>{
 it('accepts signed exact manifest',()=>expect(verifyPublicationCheckpoint(envelope(),pub,epoch,manifest,now).sequence).toBe(2))
 it('rejects missing, expired, wrong epoch, divergent history and wrong key',()=>{
  expect(()=>verifyPublicationCheckpoint(undefined,pub,epoch,manifest,now)).toThrow()
  expect(()=>verifyPublicationCheckpoint(envelope({expiresAt:now}),pub,epoch,manifest,now)).toThrow()
  expect(()=>verifyPublicationCheckpoint(envelope(),pub,'different',manifest,now)).toThrow()
  expect(()=>verifyPublicationCheckpoint(envelope(),pub,epoch,{XA:{...manifest.XA,version:'1'}},now)).toThrow()
  expect(()=>verifyPublicationCheckpoint(envelope(),generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'}).toString(),epoch,manifest,now)).toThrow()
 })
 it('persisted pin rejects epoch, sequence and version rollback',()=>{
  const prior=advanceDurablePublication(undefined,{checkpoint:cp,manifest,changes:{XA:fields}},now)
  const restored=JSON.parse(JSON.stringify(prior))
  expect(()=>advanceDurablePublication(restored,{checkpoint:{...cp,sequence:1},manifest,changes:{}},now)).toThrow()
  expect(()=>advanceDurablePublication(restored,{checkpoint:{...cp,epoch:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'},manifest,changes:{}},now)).toThrow()
  expect(()=>advanceDurablePublication(restored,{checkpoint:{...cp,sequence:3},manifest:{XA:{...manifest.XA,version:'1'}},changes:{XA:fields}},now)).toThrow()
  expect(advanceDurablePublication(restored,{checkpoint:cp,manifest,changes:{}},now).state.trustedUntil).toBe(cp.expiresAt)
 })
})
