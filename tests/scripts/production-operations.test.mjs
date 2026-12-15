import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
const read = p => readFileSync(p, 'utf8')
test('dependency gate rejects registry error JSON and malformed counts', () => {
 const workflow=read('.github/workflows/dependency-security-audit.yml')
 const start=workflow.indexOf('          if (report.error')
 const end=workflow.indexOf('          const summary',start)
 assert.ok(start>0 && end>start)
 const code=workflow.slice(start,end)
 for(const report of [{error:{code:'E401'}},{metadata:{vulnerabilities:{total:0}}}]) assert.throws(()=>vm.runInNewContext(code,{report}))
 assert.doesNotThrow(()=>vm.runInNewContext(code,{report:{metadata:{vulnerabilities:{total:0,critical:0,high:0,moderate:0,low:0,info:0}}}}))
})
test('worker package includes static shared configuration dependency and locked install',()=>{
 const docker=read('Dockerfile.worker')
 assert.match(docker,/COPY lib\/supabase\/env.ts/)
 assert.match(docker,/COPY package.json package-lock.json .npmrc/)
 assert.match(docker,/npm ci --include=dev/)
})
test('promotion required environment check has a main-only fail-closed producer',()=>{
 const ci=read('.github/workflows/ci.yml')
 assert.match(ci,/name: Critical Env Secrets/)
 assert.match(ci,/if: github.event_name == 'push' && github.ref == 'refs\/heads\/main'/)
 assert.match(ci,/run: node scripts\/check-vercel-production-env.mjs/)
 assert.match(read('.github/workflows/promote-production.yml'),/"Critical Env Secrets"/)
})
test('read-only management ledger validates response and never leaks API errors',async()=>{
 const {readLedger,ledgerTsv}=await import('../../scripts/read-production-migration-ledger.mjs')
 assert.throws(()=>ledgerTsv([]))
 assert.throws(()=>ledgerTsv([{version:'bad',name:'x'}]))
 assert.throws(()=>ledgerTsv([{version:'20261214120000',name:'x\ny'}]))
 let request
 const value=await readLedger({SUPABASE_ACCESS_TOKEN:'fixture'},async(url,options)=>{request={url,...options};return {ok:true,json:async()=>[{version:'20261214120000',name:'example'}]}})
 assert.equal(value,'20261214120000\texample')
 assert.equal(JSON.parse(request.body).read_only,true)
 assert.match(JSON.parse(request.body).query,/^select version, name/)
 await assert.rejects(()=>readLedger({SUPABASE_ACCESS_TOKEN:'fixture'},async()=>({ok:false,status:403})),/HTTP 403/)
})
test('Sentry runtime initialization excludes confidential data after v11 migration', async () => {
 const ts = await import('typescript')
 for (const runtime of ['client', 'server', 'edge']) {
  let options
  const source=ts.transpileModule(read(`sentry.${runtime}.config.ts`),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText
  const sdk={init: value=>{options=value}, browserTracingIntegration:()=>({}), replayIntegration:()=>({})}
  vm.runInNewContext(source,{exports:{},require:()=>sdk,process:{env:{NODE_ENV:'production'}}})
  for(const key of ['userInfo','cookies','urlQueryParams','databaseQueryData','queues']) assert.equal(options.dataCollection[key],false)
  assert.equal(options.dataCollection.httpBodies.length,0)
  assert.equal(options.dataCollection.httpHeaders.request,false)
  assert.equal(options.dataCollection.httpHeaders.response,false)
  assert.equal(options.dataCollection.genAI.inputs,false)
  assert.equal(options.dataCollection.genAI.outputs,false)
  assert.equal(options.dataCollection.graphQL.document,false)
  assert.equal(options.dataCollection.graphQL.variables,false)
 }
})

test('historical migration placeholders preserve version with empty attribution', async () => {
 const { ledgerTsv } = await import('../../scripts/read-production-migration-ledger.mjs')
 assert.equal(ledgerTsv([{version:'20260727160000',name:null}]), '20260727160000\t')
 assert.throws(() => ledgerTsv([{version:'20260727160000',name:12}]))
})
