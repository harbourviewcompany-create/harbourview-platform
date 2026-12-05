// Execute with Node 22+ --experimental-strip-types. All network is mocked.
import test from 'node:test';
import assert from 'node:assert/strict';
test('SMS handler denies untrusted callers before credential access and validates authorized payloads', async () => {
  const expected='fixture-only-secret-1234567890-abcdef';
  let handler;
  let calls=0;
  const originalFetch=globalThis.fetch;
  const originalDeno=globalThis.Deno;
  const env=new Map([['HV_SMS_CRON_SECRET',expected],['SUPABASE_URL','https://fixture.invalid'],['SUPABASE_SERVICE_ROLE_KEY','fixture-only-service-key']]);
  globalThis.Deno={env:{get:k=>env.get(k)},serve:fn=>{handler=fn;}};
  globalThis.fetch=async (input)=>{
    calls++;
    assert.equal(String(input),'https://fixture.invalid/rest/v1/rpc/hv_get_twilio_creds');
    return Response.json(null);
  };
  try {
    await import('../../supabase/functions/hv-send-sms/index.ts');
    const request=(secret,body,method='POST')=>new Request('https://fixture.invalid/sms',{
      method,headers:{'content-type':'application/json',...(secret?{'x-harbourview-cron-secret':secret}:{})},
      ...(method==='POST'?{body:JSON.stringify(body)}:{})
    });
    assert.equal((await handler(request(null,{body:'test'}))).status,401);
    assert.equal((await handler(request('wrong',{body:'test'}))).status,401);
    assert.equal((await handler(request(expected,null))).status,400);
    assert.equal((await handler(request(expected,{body:' '}))).status,400);
    assert.equal((await handler(request(expected,{body:'x'.repeat(1501)}))).status,400);
    assert.equal((await handler(request(expected,null,'GET'))).status,405);
    assert.equal(calls,0);
    const accepted=await handler(request(expected,{body:'test'}));
    assert.equal(accepted.status,200);
    assert.equal((await accepted.json()).skipped,true);
    assert.equal(calls,1);
  } finally {globalThis.fetch=originalFetch; if(originalDeno===undefined)delete globalThis.Deno;else globalThis.Deno=originalDeno;}
});
