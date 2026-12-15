import { NextResponse } from 'next/server'
import { readCertifiedPublicationAt } from '@/lib/globe/certified-publication-server'
import { discoverIndependentFreshness,matchFreshnessProof,WitnessTemporarilyUnavailable } from '@/lib/globe/publication-freshness-server'
import { TEMPORARY_PUBLICATION_ERROR } from '@/lib/globe/certified-availability'
import { parsePublicationVector,type PublicationToken,type PublicationFields } from '@/lib/globe/versioned-publication'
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
  const historyDir=process.env.HARBOURVIEW_GLOBE_CERTIFIED_HISTORY_DIR
  const key=process.env.HARBOURVIEW_GLOBE_CHECKPOINT_PUBLIC_KEY
  if(!historyDir||!key)throw Error('independent trust store unavailable')
  const witnessUrl=process.env.HARBOURVIEW_GLOBE_WITNESS_URL,witnessKey=process.env.HARBOURVIEW_GLOBE_WITNESS_PUBLIC_KEY
  if(!witnessUrl||!witnessKey)throw Error('independent witness unavailable')
  const proof=await discoverIndependentFreshness({url:witnessUrl,witnessKey,checkpointKey:key})
  const certified=await readCertifiedPublicationAt(historyDir,{sequence:proof.sequence,digest:proof.digest},key)
  matchFreshnessProof(proof,certified,Date.now())
  const {manifest,fields,checkpoint}=certified
  const changes:Record<string,PublicationFields>={}
  for(const [k,t] of Object.entries(manifest)){
   if(known[k]?.version!==t.version||known[k]?.digest!==t.digest)changes[k]=fields[k]
  }
  return reply({manifest,changes,checkpoint})
 }catch(error){return reply({error:error instanceof WitnessTemporarilyUnavailable?TEMPORARY_PUBLICATION_ERROR:'publication_unavailable'},503)}
}
