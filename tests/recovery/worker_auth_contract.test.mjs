// Executes the committed worker handlers with only their external imports mocked.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
import {matchesRequiredSecret} from '../../supabase/functions/_shared/harbourview-auth.ts';

const secret='fixture-only-worker-secret-123456789012';
const workers=[
 ['hv-classify','HV_CLASSIFY_CRON_SECRET'],
 ['hv-embed-worker','HV_EMBED_CRON_SECRET'],
 ['source-discovery-engine','HV_DISCOVERY_CRON_SECRET'],
];
function load(worker,key,client,provider=async()=>{throw Error('unexpected provider call');}){
  const env=new Map([[key,secret],['SUPABASE_URL','https://fixture.invalid'],['SUPABASE_SERVICE_ROLE_KEY','fixture-service-key']]);
  let handler;
  let calls=0;
  const source=readFileSync(new URL('../../supabase/functions/'+worker+'/index.ts',import.meta.url),'utf8');
  // All current worker imports are single-line declarations. Fail if this changes.
  const stripped=source.replace(/^import [^\n]+\n/gm,'');
  const executable=stripTypeScriptTypes(stripped,{mode:'strip'});
  const context={Deno:{env:{get:k=>env.get(k)},serve:fn=>{handler=fn;}},
    Supabase:{ai:{Session:class {async run(text){return provider(text);}}}},
    matchesRequiredSecret,createClient:(...args)=>{calls++;return client(...args);},
    fetch:async()=>{throw Error('unexpected external fetch');},
    Request,Response,Headers,URL,URLSearchParams,TextEncoder,crypto,console,AbortSignal};
  vm.runInNewContext(executable,context,{filename:worker+'/index.ts'});
  assert.equal(typeof handler,'function');
  return {handler,env,calls:()=>calls};
}
function request(value,body={},method='POST'){
  return new Request('https://fixture.invalid/worker',{method,
    headers:{'content-type':'application/json',...(value?{'x-harbourview-cron-secret':value}:{})},
    ...(method==='POST'?{body:JSON.stringify(body)}:{})});
}
for(const [worker,key] of workers){
  test(worker+' rejects untrusted requests before privileged database access',async()=>{
    const mock=load(worker,key,()=>{throw Error('authorized fixture boundary');});
    for(const value of [null,'wrong-secret','fixture-service-key']){
      assert.equal((await mock.handler(request(value))).status,401);
    }
    assert.equal((await mock.handler(request(secret,{},'GET'))).status,405);
    mock.env.delete(key);
    assert.equal((await mock.handler(request(secret))).status,503);
    mock.env.set(key,'short');
    assert.equal((await mock.handler(request('short'))).status,503);
    assert.equal(mock.calls(),0);
    mock.env.set(key,secret);
    await assert.rejects(mock.handler(request(secret)),/authorized fixture boundary/);
    assert.equal(mock.calls(),1);
  });
}
// The RPC is the authoritative atomic claim boundary. Test the actual
// handler with synthetic RPC responses and a fake local inference runtime.
const fixtureJob='20000000-0000-4000-8000-000000000001';
const fixtureArtifact='20000000-0000-4000-8000-000000000002';
const fixtureToken='hv-embed-v2:20000000-0000-4000-8000-000000000003';
function embeddingFixture({missing=false,badVector=false,writeError=false,existing=false,lostResponse=false,failSettlement=false}={}){
  const calls=[];let providerCalls=0,claims=0,finals=0;
  const client={from(){throw Error('worker must not use direct table access');},async rpc(fn,params){
    calls.push({fn,params});
    if(fn==='hv_claim_artifact_embedding_v2'){
      if(missing)return {error:{message:'fixture missing RPC'}};
      if(claims++||existing)return {data:null,error:null};
      return {data:{status:'claimed',job_id:fixtureJob,artifact_id:fixtureArtifact,claim_token:fixtureToken,
        input_sha256:'a'.repeat(64),chunks:[{field:'title',text:'fixture title'},{field:'body',text:'fixture body'}]},error:null};
    }
    if(fn==='hv_finalize_artifact_embedding_v2'){
      finals++;
      if(writeError||(lostResponse&&finals===1))return {error:{message:'fixture persistence failure'}};
      return {data:{status:lostResponse?'already_completed':'completed',job_id:fixtureJob,chunks_embedded:2},error:null};
    }
    if(fn==='hv_fail_artifact_embedding_v2')return failSettlement?{error:{message:'fixture failure'}}:{data:'reconciliation_required',error:null};
    throw Error('unexpected RPC');
  }};
  const mock=load('hv-embed-worker','HV_EMBED_CRON_SECRET',()=>client,async()=>{providerCalls++;return badVector?[1]:Array(384).fill(0.5)});
  return {mock,calls,providerCalls:()=>providerCalls};
}
test('embedding worker skips jobs not returned by the atomic claimant',async()=>{
  const f=embeddingFixture({existing:true});
  const response=await f.mock.handler(request(secret));
  assert.equal(response.status,200);const body=await response.json();
  assert.equal(body.total_jobs,0);assert.equal(body.processed,0);
  assert.equal(f.calls.length,1);assert.equal(f.providerCalls(),0);
});
test('embedding worker fails closed on missing transaction RPC before inference',async()=>{
  const f=embeddingFixture({missing:true});
  const r=await f.mock.handler(request(secret));
  assert.equal(r.status,503);assert.equal(f.calls.length,1);assert.equal(f.providerCalls(),0);
});
for(const mode of ['badVector','writeError']){
  test('embedding worker does not report completion after '+mode,async()=>{
    const f=embeddingFixture({[mode]:true});
    const r=await f.mock.handler(request(secret));const body=await r.json();
    assert.equal(r.status,503);assert.equal(body.processed,0);assert.equal(body.errored,1);
    const failure=f.calls.find(x=>x.fn==='hv_fail_artifact_embedding_v2');
    assert.equal(failure.params.p_claim_token,fixtureToken);
    assert.equal(failure.params.p_reason,mode==='badVector'?'invalid_vectors':'finalization_unconfirmed');
    if(mode==='badVector')assert.ok(!f.calls.some(x=>x.fn==='hv_finalize_artifact_embedding_v2'));
  });
}
test('embedding worker confirms transactional chunk receipt before reporting completion',async()=>{
  const f=embeddingFixture({});
  const r=await f.mock.handler(request(secret));const body=await r.json();
  assert.equal(r.status,200);assert.equal(body.processed,1);
  const writes=f.calls.filter(x=>x.fn==='hv_finalize_artifact_embedding_v2');
  assert.equal(writes.length,1);assert.equal(writes[0].params.p_vectors.length,2);
  assert.equal(writes[0].params.p_claim_token,fixtureToken);
  assert.ok(!f.calls.some(x=>x.fn==='hv_fail_artifact_embedding_v2'));
});
test('lost finalization response replays identical vectors without further inference',async()=>{
  const f=embeddingFixture({lostResponse:true});
  const r=await f.mock.handler(request(secret));assert.equal(r.status,200);
  const writes=f.calls.filter(x=>x.fn==='hv_finalize_artifact_embedding_v2');
  assert.equal(writes.length,2);assert.deepEqual(writes[0].params,writes[1].params);
  assert.equal(f.providerCalls(),2);assert.equal((await r.json()).processed,1);
});
test('unconfirmed failure settlement remains explicit',async()=>{
  const f=embeddingFixture({writeError:true,failSettlement:true});
  const r=await f.mock.handler(request(secret));assert.equal(r.status,503);
  assert.equal((await r.json()).results[0].status,'settlement_unconfirmed');
});

// Exercise the actual private pipeline runner, not just its static auth markers.
function loadPrivateRunner(configuredSecret, outcomes=[true,true]) {
  const env=new Map([['SUPABASE_URL','https://fixture.invalid'],['SUPABASE_SERVICE_ROLE_KEY','fixture-service-key'],['HV_PRIVATE_PIPELINE_RUNNER_SECRET',configuredSecret]]);
  let handler; const calls=[];
  const source=readFileSync(new URL('../../supabase/functions/hv-private-pipeline-runner/index.ts',import.meta.url),'utf8');
  vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import [^\n]+\n/gm,''),{mode:'strip'}),{
    Deno:{env:{get:k=>env.get(k)},serve:fn=>{handler=fn;}},matchesRequiredSecret,Request,Response,Headers,URL,URLSearchParams,
    fetch:async(url,options)=>{calls.push({url,options});return Response.json({ok:outcomes[calls.length-1]===true});}
  });
  return {handler,calls};
}
test('private runner denies legacy caller labels, absent or incorrect credentials, and weak configuration before fetch',async()=>{
  const mock=loadPrivateRunner(secret);
  for(const headers of [{},{'x-harbourview-cron-caller':'pg_cron_hv_private_pipeline_runner'},{'x-harbourview-cron-secret':'wrong-secret'},{authorization:'Bearer fixture-service-key'}]){
    assert.equal((await mock.handler(new Request('https://fixture.invalid/worker',{method:'POST',headers}))).status,403);
  }
  for(const configured of ['', 'short']){
    const bad=loadPrivateRunner(configured);
    assert.equal((await bad.handler(request(configured))).status,503);
    assert.equal(bad.calls.length,0);
  }
  assert.equal((await mock.handler(request(secret,{},'GET'))).status,405);
  assert.equal(mock.calls.length,0);
});
test('private runner accepts configured secret, preserves dry run, and stops on first unsuccessful stage',async()=>{
  const mock=loadPrivateRunner(secret);
  const response=await mock.handler(new Request('https://fixture.invalid/worker?dry_run=true',{method:'POST',headers:{'x-harbourview-cron-secret':secret}}));
  assert.equal(response.status,200);
  assert.equal(mock.calls.length,2);
  assert.deepEqual(mock.calls.map(x=>new URL(x.url).pathname),['/functions/v1/hv-extract','/functions/v1/hv-score']);
  assert.ok(mock.calls.every(x=>new URL(x.url).searchParams.get('dry_run')==='true'));
  const failed=loadPrivateRunner(secret,[false,true]);
  assert.equal((await failed.handler(request(secret))).status,500);
  assert.equal(failed.calls.length,1);
});
