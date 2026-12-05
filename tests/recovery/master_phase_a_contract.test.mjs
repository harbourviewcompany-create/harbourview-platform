import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('diagnostic denies untrusted callers before network access and preserves anon-scoped queries', async () => {
  const originalFetch=globalThis.fetch, originalDeno=globalThis.Deno;
  const key='fixture-only-service-credential', anon='fixture-only-anon-key';
  const env=new Map([['SUPABASE_URL','https://fixture.invalid'],['SUPABASE_ANON_KEY',anon],['SUPABASE_SERVICE_ROLE_KEY',key]]);
  let handler, calls=0;
  globalThis.Deno={env:{get:name=>env.get(name)},serve:fn=>{handler=fn;}};
  globalThis.fetch=async(input,init)=>{
    calls++;
    assert.equal(new URL(input).origin,'https://fixture.invalid');
    assert.equal(init.headers.apikey,anon);
    assert.equal(init.headers.authorization,'Bearer '+anon);
    return Response.json({fixture:true});
  };
  try {
    await import('../../supabase/functions/diag-briefing-check/index.ts');
    const req=authorization=>new Request('https://fixture.invalid/diagnostic',{headers:authorization?{authorization}:{}});
    for(const value of [null,'Bearer '+anon,'Bearer wrong','Basic '+key,'Bearer '+key+', extra','Bearer '+key+' extra'])
      assert.equal((await handler(req(value))).status,401);
    env.delete('SUPABASE_SERVICE_ROLE_KEY');
    assert.equal((await handler(req('Bearer '+key))).status,401);
    env.set('SUPABASE_SERVICE_ROLE_KEY','');
    assert.equal((await handler(req('Bearer '+key))).status,401);
    assert.equal(calls,0);
    env.set('SUPABASE_SERVICE_ROLE_KEY',key);
    const accepted=await handler(req('Bearer '+key));
    assert.equal(accepted.status,200);
    assert.equal(calls,3);
    assert.equal(Object.keys(await accepted.json()).length,3);
  } finally {
    globalThis.fetch=originalFetch;
    if(originalDeno===undefined)delete globalThis.Deno;else globalThis.Deno=originalDeno;
  }
});

test('explicit quarantine launcher covers all configured quarantined suites exactly once',()=>{
  const config=readFileSync(new URL('../../vitest.config.ts',import.meta.url),'utf8');
  const pkg=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8'));
  const block=config.match(/const QUARANTINED_SUITES = \[([\s\S]*?)\n\]/)?.[1];
  assert.ok(block);
  const expected=[...block.matchAll(/^\s*'([^']+)',/gm)].map(x=>x[1]);
  const actual=pkg.scripts['test:quarantined'].split(/\s+/).slice(2);
  assert.ok(expected.length>0);
  assert.equal(new Set(actual).size,actual.length);
  assert.deepEqual(actual.sort(),expected.sort());
});
