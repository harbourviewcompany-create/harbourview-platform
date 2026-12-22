/** Migration contract checks, not live PostgreSQL RLS execution. Actual role
 * enforcement is verified by the local database security gate. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const base = readFileSync('supabase/migrations/20260821120000_talent_job_board.sql','utf8')
const repair = readFileSync('supabase/migrations/20260822172000_talent_production_integration_repair.sql','utf8')
function policy(sql: string, name: string) {
  const start = sql.indexOf(`create policy "${name}"`)
  expect(start, `policy ${name} exists`).toBeGreaterThan(-1)
  return sql.slice(start,sql.indexOf(';',start)+1).replace(/\s+/g,' ')
}
describe('talent migration security contract', () => {
  it('enables RLS for all four job-board tables', () => {
    for (const table of ['talent_opportunities','talent_applications','talent_saved_jobs','talent_alerts']) expect(base).toContain(`alter table public.${table} enable row level security;`)
  })
  it('public opportunities require publication while owners can read their own drafts', () => {
    expect(policy(base,'talent_opportunities_select_published')).toContain("using (status = 'published' or created_by = auth.uid())")
    expect(repair).toContain('grant select on table public.talent_opportunities to anon, authenticated;')
    expect(repair).toContain('grant insert, update on table public.talent_opportunities to authenticated;')
  })
  it('repair restricts inserts to owned drafts and updates exclude publication', () => {
    const insert = policy(repair,'talent_opportunities_insert_own')
    expect(insert).toContain('to authenticated'); expect(insert).toContain('created_by = (select auth.uid())'); expect(insert).toContain("status = 'draft'")
    const update = policy(base,'talent_opportunities_update_own')
    expect(update).toContain("with check (created_by = auth.uid() and status in ('draft', 'pending_review', 'closed', 'archived'))")
  })
  it('application reads are owner-only and inserts separate guest and signed-in ownership', () => {
    expect(policy(base,'talent_applications_select_own')).toContain('using (user_id = auth.uid())')
    const insert = policy(repair,'talent_applications_insert_own')
    expect(insert).toContain("status = 'submitted'")
    expect(insert).toContain('(select auth.uid()) is null and user_id is null')
    expect(insert).toContain('(select auth.uid()) is not null and user_id = (select auth.uid())')
  })
  it('saved jobs and alerts constrain both visible and new rows to their owner', () => {
    for (const name of ['talent_saved_jobs_own','talent_alerts_own']) {
      const p = policy(base,name)
      expect(p).toContain('using (user_id = auth.uid())'); expect(p).toContain('with check (user_id = auth.uid())')
    }
  })
})
