import { spawnSync } from 'node:child_process'
if (!process.env.VERCEL_TOKEN) { console.error('VERCEL_TOKEN is required to verify live production environment'); process.exit(1) }
try {
 const response=await fetch('https://api.vercel.com/v10/projects/prj_Zp8HBDstqAAOCN6W7LAElahsq3qS/env?teamId=team_0rK4jTvMLlSufR0ZzX4LCKYi&decrypt=true',{headers:{Authorization:`Bearer ${process.env.VERCEL_TOKEN}`},signal:AbortSignal.timeout(30000)})
 if (!response.ok) throw new Error(`Unable to verify production environment (HTTP ${response.status})`)
 const body=await response.json()
 if (!Array.isArray(body.envs)) throw new Error('Invalid production environment response')
 const values={}
 for(const entry of body.envs) {
  if (entry.target?.includes('production') && typeof entry.key==='string' && typeof entry.value==='string') values[entry.key]=entry.value
 }
 // Do not inherit mirrored provider credentials: this gate verifies Vercel only.
 const child=spawnSync(process.execPath,['scripts/check-critical-env.mjs'],{env:{PATH:process.env.PATH,...values},stdio:'inherit'})
 process.exitCode=child.status ?? 1
} catch(error) { console.error(error.message); process.exitCode=1 }
