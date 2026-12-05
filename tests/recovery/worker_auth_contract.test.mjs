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
test('embedding worker skips jobs lost to a concurrent claimant',async()=>{
  let updated=0;
  let attempted=0;
  const row={id:'fixture-job',artifact_id:'fixture-artifact',attempt_count:0,max_attempts:3};
  const client={from(table){
    if(table==='hv_job_attempts'||table==='hv_embeddings')return {select(){return {limit:async()=>({data:[],error:null})};},insert(){attempted++;throw Error('lost job must not be processed');}};
    assert.equal(table,'hv_processing_jobs');
    return {select(){return {eq(){return this;},order(){return this;},limit:async()=>({data:[row],error:null})};},
      update(){updated++;return {in(){return this;},eq(){return this;},select:async()=>({data:[],error:null})};}};
  }};
  const mock=load('hv-embed-worker','HV_EMBED_CRON_SECRET',()=>client);
  const response=await mock.handler(request(secret));
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.total_jobs,0);
  assert.equal(result.processed,0);
  assert.equal(updated,1);
  assert.equal(attempted,0);
});

function embeddingFixture({missing=false,badVector=false,writeError=false,existing=false}={}){
  const writes=[];let providerCalls=0;
  const job={id:'fixture-job',artifact_id:'fixture-artifact',attempt_count:0,max_attempts:3};
  const ok=data=>({data,error:null});
  const err=()=>({data:null,error:{message:'fixture persistence failure'}});
  const client={from(table){
    let op='read',payload,limit,filters={};
    const q={
      select(){return q},eq(k,v){filters[k]=v;return q},in(){return q},order(){return q},
      limit(n){limit=n;return q},single(){return q},
      insert(v){op='insert';payload=v;return q},
      update(v){op='update';payload=v;return q},
      then(resolve){
        if(op==='read'){
          if(table==='hv_processing_jobs')return Promise.resolve(resolve(ok([job])));
          if(table==='hv_artifacts')return Promise.resolve(resolve(ok({id:job.artifact_id,workspace_id:'fixture-workspace',title:'fixture title',body:'fixture body'})));
          if(table==='hv_embeddings')return Promise.resolve(resolve(limit===0&&missing?err():ok(limit===1&&existing?[{id:'old'}]:[])));
          if(table==='hv_job_attempts')return Promise.resolve(resolve(ok([])));
        }
        writes.push({table,op,payload,filters});
        if(table==='hv_processing_jobs')return Promise.resolve(resolve(ok([job])));
        if(table==='hv_job_attempts')return Promise.resolve(resolve(ok([{job_id:job.id}])));
        if(table==='hv_embeddings'&&op==='insert')return Promise.resolve(resolve(writeError?err():ok(payload.map((r,i)=>({id:'vector-'+i,artifact_id:r.artifact_id,chunk_index:r.chunk_index})))));
        return Promise.resolve(resolve(ok([])));
      }
    };return q;
  }};
  const mock=load('hv-embed-worker','HV_EMBED_CRON_SECRET',()=>client,async()=>{providerCalls++;return badVector?[1]:Array(384).fill(0.5)});
  return {mock,writes,providerCalls:()=>providerCalls};
}
test('embedding worker fails closed on absent API storage before claim or inference',async()=>{
  const f=embeddingFixture({missing:true});
  const r=await f.mock.handler(request(secret));
  assert.equal(r.status,503);assert.equal((await r.json()).error,'embedding_storage_unavailable');
  assert.equal(f.writes.length,0);assert.equal(f.providerCalls(),0);
});
for(const mode of ['badVector','writeError','existing']){
  test('embedding worker does not report completion after '+mode,async()=>{
    const f=embeddingFixture({[mode]:true});
    const r=await f.mock.handler(request(secret));const body=await r.json();
    assert.equal(r.status,503);assert.equal(body.processed,0);assert.equal(body.errored,1);
    assert.ok(!f.writes.some(w=>w.table==='hv_processing_jobs'&&w.payload.status==='completed'));
    assert.ok(!f.writes.some(w=>w.table==='hv_embeddings'&&w.op==='update'));
    if(mode==='existing')assert.equal(f.providerCalls(),0);
    if(mode==='badVector')assert.ok(!f.writes.some(w=>w.table==='hv_embeddings'&&w.op==='insert'));
  });
}
test('embedding worker confirms bulk chunk persistence before reporting completion',async()=>{
  const f=embeddingFixture({});
  const r=await f.mock.handler(request(secret));const body=await r.json();
  assert.equal(r.status,200);assert.equal(body.processed,1);
  const inserts=f.writes.filter(w=>w.table==='hv_embeddings'&&w.op==='insert');
  assert.equal(inserts.length,1);assert.equal(inserts[0].payload.length,2);
  assert.ok(f.writes.indexOf(inserts[0])<f.writes.findIndex(w=>w.table==='hv_processing_jobs'&&w.payload.status==='completed'));
});
