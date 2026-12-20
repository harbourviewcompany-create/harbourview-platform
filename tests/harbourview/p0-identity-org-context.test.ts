import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')

const migration = read('supabase/migrations/20260814122000_p0_identity_org_context.sql')
const orgCreateTransaction = read('supabase/migrations/20260920154810_create_atomic_org_onboarding.sql')
const orgCreate = read('app/api/org/create/route.ts')
const orgMe = read('app/api/org/me/route.ts')
const preferences = read('app/api/dashboard/preferences/route.ts')
const invite = read('app/api/org/invitations/route.ts')
const inviteAccept = read('app/api/org/invitations/accept/route.ts')
const activeWorkspace = read('lib/hv/active-workspace.ts')
const watchRules = read('app/api/watchlist/rules/route.ts')
const watchItems = read('app/api/watchlist/items/route.ts')
const licenceSubmit = read('app/api/org/licences/submit/route.ts')
const globeReducer = read('components/globe/useGlobeRouterState.ts')
const globeResolver = read('lib/globe/route-resolver.ts')
const routingSearch = read('components/globe/CountrySearchOverlay.tsx')
const marketOverview = read('components/globe/MarketOverviewSheet.tsx')
const mobileCommand = read('components/dashboard/MobileCommandCentreRebuild.tsx')
const mobileCommandModel = read('components/dashboard/mobile-command/useMobileCommandModel.ts')
const dashboardPage = read('app/dashboard/page.tsx')
const orgContext = read('components/dashboard/OrganizationContextControl.tsx')
const orgCreateForm = read('app/organization/new/OrganizationCreateForm.tsx')
const orgJoinForm = read('app/organization/join/OrganizationJoinForm.tsx')
const shellWrapper = read('components/ShellWrapper.tsx')

describe('Harbourview P0 identity, organization, membership and operating context', () => {
  it('extends the canonical preference contract with nullable active workspace and RLS membership plus workspace validation', () => {
    expect(migration).toContain('active_workspace_id uuid null references public.workspaces(id) on delete set null')
    expect(migration).toContain('active_workspace_id is null')
    expect(migration).toContain('wm.workspace_id = active_workspace_id')
    expect(migration).toContain("wm.status = 'active'")
    expect(migration).toContain('join public.workspaces w on w.id = wm.workspace_id')
    expect(migration).toContain("w.status = 'active'")
    expect(migration).toContain('with (security_invoker = true)')
    expect(migration).toMatch(/updated_at,\s+active_workspace_id\s+from public\.user_dashboard_preferences;/)
  })

  it('keeps invitations private and atomically preserves canonical workspace membership roles', () => {
    expect(migration).toContain('create table if not exists public.workspace_invitations')
    expect(migration).toContain('token_hash text not null unique')
    expect(migration).toContain('revoke all on table public.workspace_invitations from public, anon, authenticated')
    expect(migration).toContain('grant all on table public.workspace_invitations to service_role')
    expect(migration).toContain('create or replace view api.workspace_invitations')
    expect(migration).toContain('revoke all on api.workspace_invitations from public, anon, authenticated')
    expect(migration).toContain('grant select, insert, update, delete on api.workspace_invitations to service_role')
    expect(migration).toContain('create or replace function api.accept_workspace_invitation')
    expect(migration).toContain('for update of wi')
    expect(migration).toContain("existing_membership.status <> 'active'")
    expect(migration).toContain("'outcome', 'already_member'")
    expect(migration).toContain("'role', existing_membership.role")
    expect(migration).toContain("set search_path = ''")
    expect(migration).toContain('revoke all on function api.accept_workspace_invitation(text, uuid, text) from public, anon, authenticated')
    expect(migration).toContain('grant execute on function api.accept_workspace_invitation(text, uuid, text) to service_role')
    expect(invite).toContain("createHash('sha256')")
    expect(invite).toContain("randomBytes(32)")
    expect(invite).not.toContain('listUsers')
    expect(invite).toContain('independent of auth population size')
    expect(invite).not.toContain("schema('public')")
    expect(inviteAccept).not.toContain("schema('public')")
    expect(orgMe).not.toContain("schema('public')")
    expect(orgMe).toContain('supabase.from("workspace_invitations")')
    expect(inviteAccept).toContain("supabase.rpc('accept_workspace_invitation'")
    expect(inviteAccept).not.toContain("from('workspace_members').upsert")
    expect(inviteAccept).toContain(".eq('status', 'pending')\n      .select('id')")
    expect(inviteAccept).toContain('INVITATION_EMAIL_MISMATCH')
    expect(inviteAccept).toContain('INVITATION_EXPIRED')
    expect(inviteAccept).toContain('EXISTING_MEMBERSHIP_INACTIVE')
  })

  it('removes the one-organization API assumption and returns deterministic memberships', () => {
    expect(orgCreate).not.toContain('USER_ALREADY_HAS_ORG')
    expect(orgCreate).toContain('create_workspace_for_user')
    // The route delegates context binding to the atomic creation transaction.
    expect(orgCreate).toContain('p_user_id: user.id')
    expect(orgCreateTransaction).toContain('insert into public.user_dashboard_preferences')
    expect(orgCreateTransaction).toContain('active_workspace_id = excluded.active_workspace_id')
    expect(orgCreateTransaction).toContain("'active_workspace_id', v_workspace.id")
    expect(orgCreate).not.toContain('MEMBERSHIP_FAILED')
    expect(orgMe).toContain('memberships')
    expect(orgMe).toContain('.sort((a, b) =>')
    expect(orgMe).toContain('active_mode: activeMembership ? "organization" : "personal"')
    expect(orgMe).toContain('stale_active_workspace_id')
    expect(orgMe).not.toContain('.eq("user_id", user.id).eq("status", "active").single()')
  })

  it('replays the atomic creation transaction against its complete isolated passport fixture', () => {
    const workflow = read('.github/workflows/p0-org-onboarding-regression-verify.yml')
    const fixture = read('tests/fixtures/p0-org-onboarding-baseline.sql')
    expect(workflow).toContain('cp /tmp/harbourview-production-migrations/20260920154810_create_atomic_org_onboarding.sql')
    expect(fixture).toContain("public_snapshot jsonb not null default '{}'::jsonb")
    expect(fixture).toContain('updated_at timestamptz not null default now()')
  })

  it('validates active workspace selection against active membership and active workspace status', () => {
    expect(preferences).toContain('active_workspace_id')
    expect(preferences).toContain(".eq('workspace_id', activeWorkspaceId)")
    expect(preferences).toContain(".eq('user_id', user.id)")
    expect(preferences).toContain(".eq('status', 'active')")
    expect(preferences).toContain(".from('workspaces')")
    expect(preferences).toContain(".eq('id', activeWorkspaceId)")
    expect(preferences).toContain('Active organization membership and active workspace required.')
  })

  it('routes organization-scoped operations only through an active selected operating workspace', () => {
    expect(activeWorkspace).toContain("select('active_workspace_id')")
    expect(activeWorkspace).toContain(".eq('workspace_id', requestedWorkspaceId)")
    expect(activeWorkspace).toContain(".from('workspaces')")
    expect(activeWorkspace).toContain(".eq('id', requestedWorkspaceId)")
    expect(activeWorkspace).toContain(".eq('status', 'active')")
    expect(dashboardPage).toContain(".from('workspaces')")
    expect(dashboardPage).toContain("if (!hasOrg && createdWorkspaceId)")
    expect(dashboardPage).toContain(".eq('workspace_id', createdWorkspaceId)")
    expect(dashboardPage).toContain(".eq('id', createdWorkspaceId)")
    expect(dashboardPage).toContain("activeWorkspaceId = createdWorkspaceId")
    for (const source of [watchRules, watchItems, licenceSubmit]) {
      expect(source).toContain('resolveActiveWorkspace')
      expect(source).not.toContain(".select('workspace_id')\n    .eq('user_id', userId)\n    .limit(1)")
    }
  })

  it('requires a globe role before public market routing while preserving nullable All roles inside Command', () => {
    const marketEnter = globeReducer.slice(globeReducer.indexOf("case 'MARKET_ENTER':"), globeReducer.indexOf("case 'COUNTRY_CLEAR':"))
    expect(marketEnter).toContain("step: 'role'")
    expect(marketEnter).not.toContain("step: 'routing'")
    expect(globeResolver).toContain("href: appendGlobeQuery('/dashboard', input)")
    expect(mobileCommand).toContain('<option value="">All roles</option>')
    expect(mobileCommand).toContain('{ role_id: value || null }')
  })

  it('restores the signed-in saved role while allowing a no-role Command context', () => {
    expect(dashboardPage).toContain('const roleId = urlRole ?? storedRoleId')
    // Asserted per column rather than as one literal select string: the guard
    // here is that the saved country, role and workspace are all restored, and
    // that intent survives a column being added to the same select (as
    // command_last_viewed_at was, per docs/COMMAND_SURFACE_SPEC.md 4.1).
    const prefsSelect = dashboardPage.match(/(?:\.schema\('public'\)\s*\n\s*)?\.from\('user_dashboard_preferences'\)\s*\n\s*\.select\('([^']+)'\)/)
    expect(prefsSelect).not.toBeNull()
    const selectedPrefColumns = (prefsSelect?.[1] ?? '').split(',').map(column => column.trim())
    expect(selectedPrefColumns).toEqual(expect.arrayContaining(['country_iso2', 'role_id', 'active_workspace_id']))
    expect(dashboardPage).toContain("activeWorkspaceId ?? 'personal'")
  })

  it('surfaces identity and organization onboarding from Market Routing and preserves the selected market', () => {
    expect(routingSearch).toContain('Sign in')
    expect(routingSearch).toContain('Create account')
    expect(routingSearch).toContain('Create organization')
    expect(routingSearch).toContain('Join organization')
    expect(routingSearch).toContain('joinOrgHref')
    expect(routingSearch).toContain('returnTo=${encodeURIComponent(authReturnHref)}')
    expect(marketOverview).toContain('Create account')
    expect(marketOverview).toContain('Create organization')
    expect(marketOverview).toContain('commandReturn')
    expect(marketOverview).toContain('countryIso2')
    expect(orgCreateForm).toContain('mode=signup&next=')
    expect(orgCreateForm).toContain("fetch('/api/org/create'")
  })

  it('keeps a single Command onboarding priority and exposes create and join in organization context', () => {
    expect(mobileCommandModel).toContain("id: 'organization-create'")
    expect(mobileCommandModel).not.toContain("id: 'organization-join'")
    expect(orgContext).toContain('Join organization')
    expect(mobileCommandModel).toContain("href: `/organization/new?country=${encodeURIComponent(countryParam)}&returnTo=${returnParam}`")
    expect(orgContext).toContain('/organization/join?returnTo=${encodedReturnTo}')
    expect(mobileCommandModel).toContain("if (!params.has('section')) params.set('section', model.activeSection)")
  })

  it('keeps organization onboarding out of the public marketing shell', () => {
    expect(shellWrapper).toContain("'/organization'")
    expect(shellWrapper).toContain("const NO_SHELL_PREFIXES = ['/dashboard', '/country', '/organization', '/admin']")
  })

  it('provides Personal, multi-organization switching, join and stale-context recovery in Command', () => {
    expect(orgContext).toContain('<option value="">Personal</option>')
    expect(orgContext).toContain('Create organization')
    expect(orgContext).toContain('Join organization')
    expect(orgContext).toContain('Your previous organization is no longer available')
    expect(orgContext).toContain('active_workspace_id: value || null')
    expect(orgContext).toContain('/organization/join?returnTo=')
    expect(mobileCommand).toContain('<OrganizationContextControl')
  })

  it('preserves invitation token and Command return context through account creation or sign-in', () => {
    expect(orgJoinForm).toContain('mode=signup&next=')
    expect(orgJoinForm).toContain("fetch('/api/org/invitations/accept'")
    expect(orgJoinForm).toContain('INVITATION_EMAIL_MISMATCH')
    expect(orgJoinForm).toContain('INVITATION_EXPIRED')
    expect(orgJoinForm).toContain("safeInternalPath(searchParams.get('returnTo'))")
    // A full document navigation reloads the server's newly active workspace.
    expect(orgJoinForm).toContain('window.location.replace(returnTo)')
    expect(orgJoinForm).toContain('<Link href={returnTo}')
  })
})
