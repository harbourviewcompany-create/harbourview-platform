import fs from 'node:fs'
import { describe, expect, it } from 'vitest'

type DeploymentRules = boolean | Record<string, boolean>

type VercelConfig = {
  git?: {
    deploymentEnabled?: DeploymentRules
  }
  ignoreCommand?: string
}

const config = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as VercelConfig
const manualPreviewWorkflow = fs.readFileSync('.github/workflows/deploy-preview.yml', 'utf8')
const productionPromotionWorkflow = fs.readFileSync('.github/workflows/promote-production.yml', 'utf8')

const expectedRules: Record<string, boolean> = {
  '**': false,
  main: false,
  'preview/*': true,
}

function matchesKnownRule(pattern: string, branch: string): boolean {
  if (pattern === '**') return true
  if (pattern === 'main') return branch === 'main'
  if (pattern === 'preview/*') return /^preview\/[^/]+$/.test(branch)
  throw new Error(`Unexpected deploymentEnabled pattern in contract test: ${pattern}`)
}

function deploymentEnabledFor(branch: string): boolean {
  const rules = config.git?.deploymentEnabled
  if (typeof rules === 'boolean') return rules
  if (!rules) return true

  const matches = Object.entries(rules).filter(([pattern]) => matchesKnownRule(pattern, branch))

  // Current Vercel semantics: an unmatched branch defaults to enabled, and if
  // multiple patterns match, any matching true rule enables the deployment.
  if (matches.length === 0) return true
  return matches.some(([, enabled]) => enabled)
}

describe('Vercel deployment admission policy', () => {
  it('is fail-closed and allows only one-level preview/* branches to auto-deploy', () => {
    expect(config.git?.deploymentEnabled).toEqual(expectedRules)
  })

  it.each([
    ['main', false],
    ['preview/manual-release-candidate', true],
    ['sync/intel-main-3', false],
    ['dependabot/npm_and_yarn/next-16.3.3', false],
    ['feat/new-surface', false],
    ['fix/runtime-repair', false],
    ['agent/autonomous-change', false],
    ['future-prefix/something-new', false],
    ['release-candidate', false],
    ['preview/team/nested-branch', false],
  ])('resolves %s to deploymentEnabled=%s', (branch, expected) => {
    expect(deploymentEnabledFor(branch)).toBe(expected)
  })

  it('keeps main disabled so production can only be created by the verified promotion workflow', () => {
    expect(deploymentEnabledFor('main')).toBe(false)
  })

  it('preserves the explicit manual preview workflow contract', () => {
    expect(manualPreviewWorkflow).toContain('workflow_dispatch:')
    expect(manualPreviewWorkflow).toContain("SAFE_BRANCH=$(echo \"$SOURCE_BRANCH\" | tr '/' '-')")
    expect(manualPreviewWorkflow).toContain('PREVIEW_BRANCH="preview/${SAFE_BRANCH}"')
  })

  it('requires production to flow through the exact-SHA promotion workflow', () => {
    expect(productionPromotionWorkflow).toContain('vars.HARBOURVIEW_PRODUCTION_RELEASE_AUTHORIZED')
    expect(productionPromotionWorkflow).toContain('"$RELEASE_AUTHORIZED" != "true"')
    expect(productionPromotionWorkflow).toContain("node-version: '24'")
    expect(productionPromotionWorkflow).toContain('"https://api.vercel.com/v13/deployments?teamId=${TEAM_ID}&forceNew=1"')
    expect(productionPromotionWorkflow).toContain('gitSource:{type:"github",repoId:1214598473,ref:$ref}')
    expect(productionPromotionWorkflow).toContain('target:"production"')
    expect(productionPromotionWorkflow).toContain('Compare repository and live migration ledgers')
    expect(productionPromotionWorkflow).not.toContain('"Critical Env Secrets"')
    expect(productionPromotionWorkflow).toContain('npm run check:critical-env')
    expect(productionPromotionWorkflow).toContain('HF_TOKEN_SERVER: ${{ secrets.HF_TOKEN_SERVER }}')
    expect(productionPromotionWorkflow).toContain('SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}')
  })

  it('keeps ignoreCommand only as a second-layer build control', () => {
    expect(config.ignoreCommand).toBe('bash scripts/vercel-ignore-wbcc-only.sh')
  })
})
