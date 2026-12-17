// Isolated, real Supabase SDK and application loader; no mock database or fallback.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { getGlobeLiveData } from '../../lib/globe/supabaseGlobeData'

const secret='hv-recovery-fixture-only-jwt-signing-secret-not-for-production'
const base='http://127.0.0.1:54321'
const enc=(value: unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url')
function token(role: 'anon'|'authenticated'){
  const payload=enc({role,sub:'00000000-0000-4000-8000-000000000001',iss:'supabase',iat:1700000000,exp:4102444800})
  const input=enc({alg:'HS256',typ:'JWT'})+'.'+payload
  return input+'.'+createHmac('sha256',secret).update(input).digest('base64url')
}

// Only translate the local Supabase gateway prefix. No response substitution,
// caching, query rewriting, privileged credentials or outbound traffic.
const requests=new Map<string,number>()
const gateway=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url??'/',base)
    const relation=url.pathname
    if(req.method!=='GET'||!['/rest/v1/countries','/rest/v1/signals'].includes(relation)||req.headers['accept-profile']!=='api'){
      res.writeHead(403).end();return
    }
    const headers=new Headers()
    for(const key of ['authorization','apikey','accept-profile','accept','range','range-unit','prefer']){
      const value=req.headers[key]
      if(typeof value==='string')headers.set(key,value)
    }
    const response=await fetch('http://127.0.0.1:3000'+relation.slice('/rest/v1'.length)+url.search,{headers,redirect:'error',signal:AbortSignal.timeout(30000)})
    requests.set(relation,(requests.get(relation)??0)+1)
    const contentType=response.headers.get('content-type')
    const range=response.headers.get('content-range')
    if(contentType)res.setHeader('content-type',contentType)
    if(range)res.setHeader('content-range',range)
    res.writeHead(response.status).end(Buffer.from(await response.arrayBuffer()))
  }catch{res.writeHead(502).end()}
})
async function main(){
  await new Promise<void>((resolve,reject)=>{gateway.once('error',reject);gateway.listen(54321,'127.0.0.1',resolve)})
  try{
    for(const role of ['anon','authenticated'] as const){
      const jwt=token(role)
      const client=createClient(base,jwt,{db:{schema:'api'},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},accessToken:async()=>jwt})
      const direct=await client.from('countries').select('iso_alpha2,lat,lng')
      assert.equal(direct.error,null,'actual country projection rejected')
      assert.equal(direct.data?.length,291,'incomplete jurisdiction projection')
      const rows=direct.data??[]
      const ids=new Set(rows.map(row=>row.iso_alpha2))
      assert.equal(ids.size,291,'duplicate jurisdiction identity')
      const beforeCountries=requests.get('/rest/v1/countries')??0
      const beforeSignals=requests.get('/rest/v1/signals')??0
      const loaded=await getGlobeLiveData(client)
      assert.notEqual(loaded.countriesUnavailable,true,'application used static fallback')
      assert.notEqual(loaded.signalsUnavailable,true,'application used signal failure fallback')
      assert.ok((requests.get('/rest/v1/countries')??0)>beforeCountries,'no actual country HTTP request')
      assert.ok((requests.get('/rest/v1/signals')??0)>beforeSignals,'no actual signal HTTP request')
      const markers=new Set(loaded.countries.map(c=>c.iso2))
      assert.equal(markers.size,loaded.countries.length,'duplicate rendered marker')
      assert.ok(markers.size>0,'no application country markers')
      assert.ok(loaded.countries.every(c=>ids.has(c.iso2)&&Number.isFinite(c.lat)&&Number.isFinite(c.lng)),'invalid marker identity or coordinates')
      assert.ok(rows.filter(row=>Number.isFinite(row.lat)&&Number.isFinite(row.lng)).every(row=>markers.has(row.iso_alpha2)),'stored coordinate lost')
      console.log('HV002_GLOBE_HTTP_ROLE='+JSON.stringify({role,jurisdictions:ids.size,markers:markers.size,signals:Object.values(loaded.signalsByIso2).reduce((n,v)=>n+v.length,0)}))
    }
    console.log('HV002_GLOBE_HTTP_CONTRACT=PASS')
  }finally{gateway.closeAllConnections();gateway.close()}
}
main().catch(()=>{console.error('HV002_GLOBE_HTTP_CONTRACT=FAIL');process.exitCode=1})
