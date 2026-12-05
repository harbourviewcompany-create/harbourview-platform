// CI guard (audit P1-4): every route under app/api/**/admin/** must call an
// admin auth helper. Client admin UIs are only as safe as these APIs.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const API_ROOT = join(process.cwd(), 'app', 'api')

const AUTH_MARKERS = [
  'requireAdminAuth',
  'getAdminAuthCheck',
  'getAdminAuth',
  'requireAdminApiAuth',
  // Verified-legitimate patterns found in real routes, not a single shared helper:
  'CRON_SECRET', // bearer-token check for ops/cron-triggered admin routes
  'requireClinicalUser', // clinical-admin auth helper
  'isPlatformStaff', // platform-staff role check
  "role !== 'admin'", // inline profile-role check after auth.getUser()
]

function walkAdminRoutes(dir: string, out: string[] = []): string[] {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return out
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkAdminRoutes(full, out)
    } else if (name === 'route.ts') {
      const repoPath = relative(process.cwd(), full).replace(/\\/g, '/')
      if (repoPath.includes('/admin/')) out.push(full)
    }
  }
  return out
}

describe('admin API route auth guard', () => {
  it('every app/api/**/admin/**/route.ts calls an admin auth helper', () => {
    const files = walkAdminRoutes(API_ROOT)
    const violations: string[] = []

    for (const file of files) {
      const repoPath = relative(process.cwd(), file).replace(/\\/g, '/')
      const src = readFileSync(file, 'utf8')
      const hasMarker = AUTH_MARKERS.some((m) => src.includes(m))
      // Only the dedicated review endpoint uses this verified session helper.
      // Do not broadly allow a new marker in unrelated routes.
      const verifiedReviewPath = repoPath === 'app/api/admin/snapshot-review/route.ts'
        && /import\s*\{\s*getAdminReviewSession\s*\}\s*from\s*['"]@\/lib\/auth\/adminGuard['"]/.test(src)
        && /const session = await getAdminReviewSession\(req\)/.test(src)
        && /if \(!session\.ok\)/.test(src)
        && /if \(!session\.auth\.roles\.includes\('admin'\)\)/.test(src)
      if (!hasMarker && !verifiedReviewPath) violations.push(repoPath)
    }

    expect(
      violations,
      `Admin API routes missing admin auth helper:\n${violations.join('\n')}`,
    ).toEqual([])
  })
})
