import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { verifyPublicationCheckpoint } from '@/lib/globe/publication-trust-server'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseUrl,getSupabasePublicClientKey,SUPABASE_DB_SCHEMA } from '@/lib/supabase/env'
import { parsePublicationVector,parsePublicationFields,PUBLICATION_MAX_KEYS,type PublicationToken,type PublicationFields } from '@/lib/globe/versioned-publication'
export const dynamic='force-dynamic'
export const runtime='nodejs'
const headers={'Cache-Control':'no-store'}
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers})
async function boundedJson(request:Request):Promise<unknown>{
 const reader=request.body?.getReader()
 if(!reader)throw Error('body required')
 const decoder=new TextDecoder('utf-8',{fatal:true})
 let size=0,body=''
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>131072)throw Error('body too large');body+=decoder.decode(value,{stream:true})}
  return JSON.parse(body+decoder.decode())
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export async function POST(request:Request){
 if(process.env.HARBOURVIEW_GLOBE_VERSIONED_PUBLICATION!=='1')return reply({error:'publication_disabled'},404)
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reply({error:'invalid_content_type'},415)
 let known:Record<string,PublicationToken>
 try{known=parsePublicationVector(await boundedJson(request))}catch{return reply({error:'invalid_version_vector'},400)}
 try{
  const client=createClient(getSupabaseUrl(),getSupabasePublicClientKey(),{auth:{persistSession:false},db:{schema:SUPABASE_DB_SCHEMA}})
  const {data,error}=await client.rpc('globe_publication_manifest')
  if(error||!data||!Array.isArray(data.rows)||!Number.isSafeInteger(data.count)||data.count<1||data.count>PUBLICATION_MAX_KEYS||data.rows.length!==data.count)throw Error('publication manifest incomplete')
  const manifest:Record<string,PublicationToken>={},changes:Record<string,PublicationFields>={}
  for(const row of data.rows){
   const key=row.jurisdiction
   const fields=parsePublicationFields({tier:row.tier,evidenceKey:row.evidence_key,verifiedAt:row.verified_at,expiresAt:row.expires_at})
   const token={version:row.version,digest:createHash('sha256').update(JSON.stringify(fields)).digest('hex')}
   const checked=parsePublicationVector({[key]:token})
   if(Object.prototype.hasOwnProperty.call(manifest,key))throw Error('duplicate jurisdiction')
   manifest[key]=checked[key]
   if(known[key]?.version!==token.version||known[key]?.digest!==token.digest)changes[key]=fields
  }
  const checkpoint=verifyPublicationCheckpoint(process.env.HARBOURVIEW_GLOBE_SIGNED_CHECKPOINT,process.env.HARBOURVIEW_GLOBE_CHECKPOINT_PUBLIC_KEY,data.epoch,manifest,Date.now())
  return reply({manifest,changes,checkpoint})
 }catch{return reply({error:'publication_unavailable'},503)}
}
