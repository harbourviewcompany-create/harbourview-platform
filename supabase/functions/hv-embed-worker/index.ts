import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { matchesRequiredSecret } from "../_shared/harbourview-auth.ts";

const WORKER_VERSION = "6.0.0";
const BATCH_SIZE = 10;
const LOCAL_MODEL = "gte-small";
const LOCAL_DIM = 384;
const jsonHeaders = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Claim = { status: "claimed"; job_id: string; artifact_id: string; claim_token: string;
  input_sha256: string; chunks: { field: string; text: string }[] };

function validClaim(x: unknown): x is Claim {
  if (!x || typeof x !== "object") return false;
  const c = x as Claim;
  return c.status === "claimed" && uuid.test(c.job_id) && uuid.test(c.artifact_id) &&
    typeof c.claim_token === "string" && c.claim_token.startsWith("hv-embed-v2:") &&
    uuid.test(c.claim_token.slice("hv-embed-v2:".length)) &&
    typeof c.input_sha256 === "string" && /^[0-9a-f]{64}$/.test(c.input_sha256) &&
    Array.isArray(c.chunks) && c.chunks.length >= 1 && c.chunks.length <= 2 &&
    new Set(c.chunks.map(chunk => chunk?.field)).size === c.chunks.length &&
    c.chunks.every(chunk => chunk && ["title","body"].includes(chunk.field) &&
      typeof chunk.text === "string" && chunk.text.length > 0 && Array.from(chunk.text).length <= 8000);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...jsonHeaders,
    "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, x-harbourview-cron-caller, x-harbourview-cron-secret" } });
  if (req.method !== "POST") return new Response(JSON.stringify({ok:false,error:"POST only"}), {status:405,headers:jsonHeaders});
  const secret = Deno.env.get("HV_EMBED_CRON_SECRET");
  if (!secret || secret.length < 32) return new Response(JSON.stringify({ok:false,error:"service_not_configured"}), {status:503,headers:jsonHeaders});
  if (!matchesRequiredSecret(secret, req.headers.get("x-harbourview-cron-secret"))) return new Response(JSON.stringify({ok:false,error:"unauthorized"}), {status:401,headers:jsonHeaders});
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return new Response(JSON.stringify({ok:false,error:"service_not_configured"}), {status:503,headers:jsonHeaders});

  const supabase = createClient(supabaseUrl, serviceKey, {auth:{persistSession:false},db:{schema:"api"}});
  const results: object[] = [];
  let processed=0, errored=0, totalJobs=0;
  let session: Supabase.ai.Session | undefined;
  // Fixed RPC contract only. Missing migration fails closed before inference.
  // Local runtime only; no external paid embedding provider or direct table writes.
  for(let i=0;i<BATCH_SIZE;i++){
    let claim: unknown;
    try {
      const result = await supabase.rpc("hv_claim_artifact_embedding_v2");
      if(result.error) throw new Error("embedding_storage_unavailable");
      claim=result.data;
    } catch {
      errored++; results.push({status:"embedding_storage_unavailable"}); break;
    }
    if(claim === null) break;
    totalJobs++;
    if(!validClaim(claim)){
      errored++; results.push({status:"claim_requires_reconciliation"}); break;
    }
    let reason="provider_failure";
    try {
      session ??= new Supabase.ai.Session(LOCAL_MODEL);
      const vectors:number[][]=[];
      for(const chunk of claim.chunks){
        vectors.push(Array.from(await session.run(chunk.text,{mean_pool:true,normalize:true}) as number[]));
      }
      reason="invalid_vectors";
      if(vectors.some(v=>v.length!==LOCAL_DIM||v.some(x=>typeof x!=="number"||!Number.isFinite(x))||!v.some(x=>x!==0)))
        throw new Error("invalid_vectors");
      reason="finalization_unconfirmed";
      const params={p_job_id:claim.job_id,p_claim_token:claim.claim_token,p_vectors:vectors};
      // One idempotent replay with the same vectors after an unconfirmed response;
      // never regenerate vectors or blindly replay a different payload.
      let confirmed=false;
      for(let attempt=0;attempt<2;attempt++){
        try {
          const result=await supabase.rpc("hv_finalize_artifact_embedding_v2",params);
          if(!result.error && result.data?.job_id===claim.job_id &&
            ["completed","already_completed"].includes(result.data?.status) &&
            result.data?.chunks_embedded===vectors.length){confirmed=true;break;}
        } catch { /* uncertain response; replay same payload once */ }
      }
      if(!confirmed)throw new Error("finalization_unconfirmed");
      processed++;
      results.push({job_id:claim.job_id,status:"completed",chunks:vectors.length});
    } catch {
      errored++;
      // Failure settlement is fenced; completed work cannot be overwritten.
      let settled=false;
      try{
        const failed=await supabase.rpc("hv_fail_artifact_embedding_v2",{
          p_job_id:claim.job_id,p_claim_token:claim.claim_token,p_reason:reason});
        settled=!failed.error&&failed.data==="reconciliation_required";
      }catch{/* keep unconfirmed state explicit */}
      results.push({job_id:claim.job_id,status:settled?"reconciliation_required":"settlement_unconfirmed",reason});
    }
  }
  return new Response(JSON.stringify({ok:errored===0,worker_version:WORKER_VERSION,processed,errored,total_jobs:totalJobs,results}),
    {status:errored?503:200,headers:jsonHeaders});
});
