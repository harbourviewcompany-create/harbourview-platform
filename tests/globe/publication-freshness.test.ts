import {describe,it,expect} from 'vitest'
import {generateKeyPairSync,sign} from 'node:crypto'
import {freshnessStatement,verifyFreshness,requireIndependentFreshness} from '@/lib/globe/publication-freshness-server'
const now=Date.parse('2026-12-15T00:00:00Z'),signer=generateKeyPairSync('ed25519'),witness=generateKeyPairSync('ed25519')
const pub=(k:typeof signer.publicKey)=>k.export({type:'spki',format:'pem'}).toString()
const config={url:'https://witness.invalid/v1/freshness',checkpointKey:pub(signer.publicKey),witnessKey:pub(witness.publicKey)}
const head={checkpoint:{epoch:'12345678-1234-1234-1234-123456789abc',sequence:9,root:'a'.repeat(64),issuedAt:now-1000,expiresAt:now+60000},digest:'b'.repeat(64)},nonce='c'.repeat(64)
const envelope=(s:unknown,k=witness.privateKey)=>{const payload=JSON.stringify(s);return {payload,signature:sign(null,Buffer.from(payload),k).toString('base64')}}
const verify=(e:unknown,h=head,n=nonce,t=now)=>verifyFreshness(e,h,n,config.witnessKey,config.checkpointKey,t)
describe('independent freshness witness',()=>{
 it('accepts exact fresh challenge and rejects replay',()=>{const e=envelope(freshnessStatement(head,nonce,now));expect(verify(e).sequence).toBe(9);expect(()=>verify(e,head,'d'.repeat(64))).toThrow()})
 it('rejects rollback and divergent record even with valid signature',()=>{const e=envelope(freshnessStatement(head,nonce,now));expect(()=>verify(e,{...head,checkpoint:{...head.checkpoint,sequence:8}})).toThrow();expect(()=>verify(e,{...head,digest:'e'.repeat(64)})).toThrow()})
 it('rejects wrong key, shared signer, expired or excessive freshness',()=>{const s=freshnessStatement(head,nonce,now);expect(()=>verify(envelope(s,signer.privateKey))).toThrow();expect(()=>verifyFreshness(envelope(s,signer.privateKey),head,nonce,config.checkpointKey,config.checkpointKey,now)).toThrow();expect(()=>verify(envelope(s),head,nonce,now+30000)).toThrow();expect(()=>verify(envelope({...s,expiresAt:now+31000}))).toThrow()})
 it('uses random challenge and no redirects/cache',async()=>{const f=(async(url,options)=>{expect(String(url)).toBe(config.url);expect(options.redirect).toBe('error');expect(options.cache).toBe('no-store');const {nonce}=JSON.parse(String(options.body));return new Response(JSON.stringify(envelope(freshnessStatement(head,nonce,now))))}) as typeof fetch;expect((await requireIndependentFreshness(head,config,f,()=>now)).sequence).toBe(9);await expect(requireIndependentFreshness(head,{...config,url:'http://witness.invalid'},f,()=>now)).rejects.toThrow();await expect(requireIndependentFreshness(head,{...config,url:'https://user:pass@witness.invalid'},f,()=>now)).rejects.toThrow()})
 it('fails closed if witness unavailable',async()=>{const f=(async()=>new Response('{}',{status:503})) as typeof fetch;await expect(requireIndependentFreshness(head,config,f,()=>now)).rejects.toThrow()})
})
