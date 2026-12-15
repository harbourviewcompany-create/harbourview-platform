import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest'
const {read,witness,Temporary}=vi.hoisted(()=>({read:vi.fn(),witness:vi.fn(),Temporary:class extends Error{}}))
vi.mock('@/lib/globe/publication-freshness-server',()=>({discoverIndependentFreshness:witness,matchFreshnessProof:vi.fn(),WitnessTemporarilyUnavailable:Temporary}))
vi.mock('@/lib/globe/certified-publication-server',()=>({readCertifiedPublicationAt:read}))
import {POST} from '@/app/api/globe/publication/route'
const token={version:'2',digest:'a'.repeat(64)}
const fields={tier:'medical_limited_trade',evidenceKey:'fixture',verifiedAt:'2026-01-01',expiresAt:'2027-01-01'}
const post=(body:unknown)=>POST(new Request('http://fixture.invalid/api/globe/publication',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}))
beforeEach(()=>{vi.stubEnv('HARBOURVIEW_GLOBE_VERSIONED_PUBLICATION','1');vi.stubEnv('HARBOURVIEW_GLOBE_CERTIFIED_HISTORY_DIR','/fixture/history');vi.stubEnv('HARBOURVIEW_GLOBE_CERTIFIED_FLOOR_PATH','/fixture/floor/current.json');vi.stubEnv('HARBOURVIEW_GLOBE_CHECKPOINT_PUBLIC_KEY','fixture');vi.stubEnv('HARBOURVIEW_GLOBE_WITNESS_URL','https://fixture.invalid/v1/freshness');vi.stubEnv('HARBOURVIEW_GLOBE_WITNESS_PUBLIC_KEY','fixture-witness');vi.clearAllMocks();witness.mockReset();witness.mockResolvedValue({sequence:1,digest:'b'.repeat(64)});read.mockReset();read.mockResolvedValue({manifest:{XA:token},fields:{XA:fields},checkpoint:{sequence:1}})})
afterEach(()=>vi.unstubAllEnvs())
describe('certified globe API',()=>{
 it('disabled by default',async()=>{vi.stubEnv('HARBOURVIEW_GLOBE_VERSIONED_PUBLICATION','');expect((await post({})).status).toBe(404);expect(read).not.toHaveBeenCalled()})
 it('rejects malformed cursors before trust access',async()=>{expect((await post({XA:{version:'0',digest:'x'}})).status).toBe(400);expect(read).not.toHaveBeenCalled()})
 it('serves only certified delta without caching',async()=>{const r=await post({});expect(r.status).toBe(200);expect(r.headers.get('Cache-Control')).toBe('no-store');expect((await r.json()).changes.XA).toEqual(fields);expect((await (await post({XA:token})).json()).changes).toEqual({})})
 it('selects the witness-acknowledged immutable record rather than the publisher floor',async()=>{vi.stubEnv('HARBOURVIEW_GLOBE_CERTIFIED_FLOOR_PATH','');witness.mockResolvedValueOnce({sequence:7,digest:'c'.repeat(64)});expect((await post({})).status).toBe(200);expect(read).toHaveBeenCalledWith('/fixture/history',{sequence:7,digest:'c'.repeat(64)},'fixture')})
 it('fails closed without certified history',async()=>{vi.stubEnv('HARBOURVIEW_GLOBE_CERTIFIED_HISTORY_DIR','');expect((await post({})).status).toBe(503);expect(read).not.toHaveBeenCalled()})
 it('fails closed on missing witness or inconsistent witness head',async()=>{vi.stubEnv('HARBOURVIEW_GLOBE_WITNESS_URL','');expect((await post({})).status).toBe(503);expect(read).not.toHaveBeenCalled();vi.stubEnv('HARBOURVIEW_GLOBE_WITNESS_URL','https://fixture.invalid/v1/freshness');witness.mockRejectedValueOnce(Error('rollback'));expect((await post({})).status).toBe(503)})
 it('distinguishes explicit witness interruption without sending data',async()=>{witness.mockRejectedValueOnce(new Temporary('busy'));const res=await post({});expect(res.status).toBe(503);expect(await res.json()).toEqual({error:'publication_temporarily_unavailable'})})
 it('sanitizes trust read failures',async()=>{read.mockRejectedValue(Error('private'));const r=await post({});expect(r.status).toBe(503);expect(await r.json()).toEqual({error:'publication_unavailable'})})
})
