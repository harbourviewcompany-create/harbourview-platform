import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest'
const {rpc,client}=vi.hoisted(()=>{const rpc=vi.fn();return {rpc,client:vi.fn(()=>({rpc}))}})
vi.mock('@/lib/globe/publication-trust-server',()=>({verifyPublicationCheckpoint:()=>({epoch:'fixture',sequence:1,expiresAt:123})}))
vi.mock('@supabase/supabase-js',()=>({createClient:client}))
vi.mock('@/lib/supabase/env',()=>({getSupabaseUrl:()=> 'http://fixture.invalid',getSupabasePublicClientKey:()=> 'fixture-anon',SUPABASE_DB_SCHEMA:'api'}))
import {POST} from '@/app/api/globe/publication/route'
const row={jurisdiction:'XA',version:'2',tier:'medical_limited_trade',evidence_key:'fixture',verified_at:'2026-01-01T00:00:00Z',expires_at:'2027-01-01T00:00:00Z',private_value:'must-not-leak'}
const post=(body:unknown)=>POST(new Request('http://fixture.invalid/api/globe/publication',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}))
describe('versioned publication API',()=>{
 beforeEach(()=>{vi.stubEnv('HARBOURVIEW_GLOBE_VERSIONED_PUBLICATION','1');vi.clearAllMocks();rpc.mockResolvedValue({data:{epoch:'fixture',count:1,rows:[row]},error:null})})
 afterEach(()=>vi.unstubAllEnvs())
 it('defaults closed without database call',async()=>{vi.stubEnv('HARBOURVIEW_GLOBE_VERSIONED_PUBLICATION','');expect((await post({})).status).toBe(404);expect(client).not.toHaveBeenCalled()})
 it('validates cursor before database call',async()=>{expect((await post({XA:{version:'0',digest:'x'}})).status).toBe(400);expect(client).not.toHaveBeenCalled()})
 it('uses public key and only returns allowlisted fields, with no-store',async()=>{const res=await post({});expect(res.status).toBe(200);expect(res.headers.get('Cache-Control')).toBe('no-store');const body=await res.json();expect(body.changes.XA.private_value).toBeUndefined();expect(body.manifest.XA.version).toBe('2');expect(client).toHaveBeenCalledWith('http://fixture.invalid','fixture-anon',{auth:{persistSession:false},db:{schema:'api'}});const next=await (await post(body.manifest)).json();expect(next.manifest).toEqual(body.manifest);expect(next.changes).toEqual({})})
 it('rejects truncated counted manifest',async()=>{rpc.mockResolvedValue({data:{epoch:'fixture',count:2,rows:[row]},error:null});expect((await post({})).status).toBe(503)})
 it('fails closed for missing version',async()=>{rpc.mockResolvedValue({data:{epoch:'fixture',count:1,rows:[{...row,version:null}]},error:null});expect((await post({})).status).toBe(503)})
 it('fails closed on duplicate rows and backend failure',async()=>{rpc.mockResolvedValue({data:{epoch:'fixture',count:2,rows:[row,row]},error:null});expect((await post({})).status).toBe(503);rpc.mockResolvedValue({data:null,error:{message:'private'}});const res=await post({});expect(res.status).toBe(503);expect(await res.json()).toEqual({error:'publication_unavailable'})})
})
