import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
export function ledgerTsv(rows) {
 if (!Array.isArray(rows) || rows.length === 0) throw new Error('Migration ledger response is empty or invalid')
 return rows.map(row => {
  const name = row.name === null ? '' : row.name
  if (!/^\d{14}$/.test(row.version) || typeof name !== 'string' || /[\t\r\n]/.test(name)) throw new Error('Malformed migration ledger row')
  return `${row.version}\t${name}`
 }).join('\n')
}
export async function readLedger(env = process.env, fetcher = fetch) {
 const query='select version, name from supabase_migrations.schema_migrations order by version;'
 if (env.SUPABASE_DB_URL) {
  const result=spawnSync('psql',[env.SUPABASE_DB_URL,'-X','-v','ON_ERROR_STOP=1','-At','-F','\t','-c',query],{encoding:'utf8',env:{...env,PGOPTIONS:'-c default_transaction_read_only=on'}})
  if (result.status !== 0) throw new Error('Read-only PostgreSQL migration ledger query failed')
  const rows=result.stdout.trim().split('\n').map(line=>{const [version,name]=line.split('\t');return {version,name}})
  return ledgerTsv(rows)
 }
 if (!env.SUPABASE_ACCESS_TOKEN) throw new Error('SUPABASE_DB_URL or SUPABASE_ACCESS_TOKEN is required')
 const response=await fetcher('https://api.supabase.com/v1/projects/zvxdgdkukjrrwamdpqrg/database/query',{method:'POST',headers:{Authorization:`Bearer ${env.SUPABASE_ACCESS_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({query,read_only:true}),signal:AbortSignal.timeout(30000)})
 if (!response.ok) throw new Error(`Read-only Management API migration ledger query failed (HTTP ${response.status})`)
 return ledgerTsv(await response.json())
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 try { console.log(await readLedger()) } catch(error) { console.error(error.message); process.exitCode=1 }
}
