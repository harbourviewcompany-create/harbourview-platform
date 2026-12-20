import { createElement, type ComponentType } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { parseHTML } from 'linkedom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MobileCommandCentreRebuild from '@/components/dashboard/MobileCommandCentreRebuild'
import {
  confidenceFractionToPercent,
  defaultListingTypeForView,
  MARKET_TABS,
  normalizeListing,
  PAGE_TO_SECTION,
  parseConfidence,
  parseMobileCommandTool,
  PRIMARY_NAV,
  SECTION_GROUPS,
  SECTION_NAV,
  SECTION_TO_DESKTOP_PAGE,
  SECTION_TO_GROUP,
  type PrimarySectionId,
} from '@/components/dashboard/mobile-command/contracts'
import type { MobileCommandCentreProps } from '@/components/dashboard/mobile-command/props'
import type { MarketRow } from '@/components/dashboard/CommandCentre'

// Resolve the real section modules through Suspense instead of asserting on
// next/dynamic's synchronous server loading placeholders.
vi.mock('next/dynamic', async () => {
  const { lazy } = await import('react')
  return { default: (loader: Parameters<typeof lazy>[0]) => lazy(loader) }
})

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  search: { value: 'country=CA&role=exporter' },
}))

// Model Next's split loading boundary with real React lazy/Suspense. Awaiting
// the server stream then exercises the actual section rather than its boot UI.
vi.mock('next/dynamic', async () => {
  const { createElement, lazy, Suspense } = await import('react')
  return {
    default: (loader: () => Promise<{ default: ComponentType<Record<string, unknown>> }>) => {
      const Section = lazy(loader)
      return (props: Record<string, unknown>) => createElement(Suspense, { fallback: null }, createElement(Section, props))
    },
  }
})

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: navigation.push,
    replace: navigation.replace,
  }),
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(navigation.search.value),
}))

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    channel: () => ({
      on() { return this },
      subscribe() { return this },
    }),
    removeChannel: vi.fn(),
  }),
}))

const supplyListing: MarketRow = [
  'Export-ready flower lot',
  'Reviewed Canadian supply for qualified buyers.',
  'Canada',
  'Cannabis',
  'approved',
  'Harbourview mediated',
  '78',
  'listing-1',
  '',
  '',
]

const opportunityListing: MarketRow = [
  'EU-GMP export requirement',
  'Reviewed buyer-led commercial opportunity',
  'Germany',
  'Business opportunity',
  'approved',
  'Harbourview mediated',
  '82',
  'opportunity-1',
  '',
  '',
]

function mobileProps(overrides: Partial<MobileCommandCentreProps> = {}): MobileCommandCentreProps {
  return {
    signals: [{
      id: 'signal-1',
      title: 'German import requirements updated',
      // The active context is Canada. Global is intentionally retained by the
      // canonical selected-jurisdiction + Global intelligence contract.
      market: 'Global',
      type: 'Regulatory',
      commercialImpact: 'Review export pathway implications.',
      timeAgo: '2h ago',
      confidence: 90,
      tag: { label: 'REGULATION', color: '#D9A441', bg: 'rgba(217,164,65,0.15)', border: 'rgba(217,164,65,0.35)' },
    }] as unknown as MobileCommandCentreProps['signals'],
    eduCategories: [],
    initialCountryIso2: 'CA',
    initialRoleId: 'exporter',
    marketplaceRows: {
      cannabis: [supplyListing],
      opportunities: [opportunityListing],
    },
    wantedCount: 1,
    pipeline: {
      wanted: 1,
      matched: 0,
      proof_review: 1,
      inquiry: 1,
      deal_room: 0,
    },
    countryIntel: {
      public_summary: 'Canada operating context with active export and market-access considerations.',
      review_status: 'approved',
    } as MobileCommandCentreProps['countryIntel'],
    hasOrg: true,
    ...overrides,
  }
}

async function renderMobileCommand(overrides: Partial<MobileCommandCentreProps> = {}) {
  const stream = await renderToReadableStream(createElement(MobileCommandCentreRebuild, mobileProps(overrides)))
  await stream.allReady
  const markup = await new Response(stream).text()
  return parseHTML(`<!doctype html><html><body>${markup}</body></html>`).document
}

beforeEach(() => {
  navigation.push.mockReset()
  navigation.replace.mockReset()
  navigation.search.value = 'country=CA&role=exporter'
})

describe('Mobile Command Centre operator architecture', () => {
  it('defines exactly the approved four primary platform modes', async () => {
    expect(PRIMARY_NAV.map(item => item.label)).toEqual(['Command', 'Market', 'Intel', 'Actions'])
    expect(PRIMARY_NAV.map(item => item.id)).toEqual(['overview', 'marketplace', 'weekly-signals', 'next-actions'])
    expect(PRIMARY_NAV.some(item => item.label === 'Clinical')).toBe(false)
    expect(PRIMARY_NAV.some(item => item.label === 'Context')).toBe(false)
  })

  it('keeps every section mapped exactly once with operational domains owned by Command', async () => {
    const grouped = Object.values(SECTION_GROUPS).flat()
    const sectionIds = SECTION_NAV.map(section => section.id)

    expect(grouped).toHaveLength(sectionIds.length)
    expect(new Set(grouped).size).toBe(grouped.length)
    expect([...grouped].sort()).toEqual([...sectionIds].sort())
    expect(SECTION_TO_GROUP.clinical).toBe('overview')
    expect(SECTION_TO_DESKTOP_PAGE.clinical).toBe('clinical')
    expect(PAGE_TO_SECTION.clinical).toBe('clinical')

    for (const section of ['jurisdiction', 'compliance', 'education', 'genetics', 'talent', 'network', 'clinical'] as const) {
      expect(SECTION_TO_GROUP[section]).toBe('overview')
    }

    for (const destination of PRIMARY_NAV) {
      expect(SECTION_GROUPS[destination.id as PrimarySectionId]).toBeDefined()
      expect(SECTION_TO_GROUP[destination.id]).toBe(destination.id)
    }
  })

  it('renders the current operator-first Command landing without obsolete catalogue chrome', async () => {
    const document = await renderMobileCommand()
    const text = document.body.textContent || ''

    expect(document.querySelector('[data-mobile-command-version="2"]')).not.toBeNull()
    expect(document.querySelector('[data-active-destination="overview"]')).not.toBeNull()
    expect(document.querySelector('.hvm-op-page-title')?.textContent).toBe('Command')
    expect(document.querySelector('.hvm-op-context-trigger')?.textContent).toContain('Canada')
    expect(document.querySelector('.hvm-op-context-trigger')?.getAttribute('aria-label')).toContain('Change operating context')
    expect(document.querySelector('.hvm-op-pulse')).not.toBeNull()
    expect(document.querySelector('#hvm-op-attention-heading')?.textContent).toBe('Requires attention')
    expect(document.querySelector('#hvm-op-changes-heading')?.textContent).toBe('Recent intelligence')
    expect(document.querySelector('#hvm-op-opportunity-heading')?.textContent).toBe('Commercial opportunity')
    expect(document.querySelector('#hvm-op-picture-heading')?.textContent).toBe('Canada')
    expect(document.querySelector('.hvm-op-secondary-nav')).not.toBeNull()
    expect(document.querySelector('.hvm2-section-rail')).toBeNull()
    expect(text).not.toContain('All Command Centre modules')
    expect(document.querySelector('[data-command-module]')).toBeNull()
  })

  it('uses action, canonical signal and opportunity data for the Command pulse and previews', async () => {
    const document = await renderMobileCommand()
    const pulse = [...document.querySelectorAll('.hvm-op-pulse strong')].map(node => node.textContent)

    // Attention counts operator exceptions only. The two corridor launchers are
    // `kind: 'tool'` and are excluded. Three workflow exceptions plus the
    // fixture's high-confidence signal produce four attention items — see
    // docs/COMMAND_SURFACE_SPEC.md 4.2. Before that change a Doctor/Prescriber's
    // two highest-priority items were "Open corridor execution plan" and "Run
    // landed cost + sensitivity".
    expect(pulse).toEqual(['4', '1', '1'])
    // Removing the signal removes its priority item, not the pipeline exceptions.
    const withoutSignal = await renderMobileCommand({ signals: [] })
    expect(withoutSignal.querySelector('.hvm-op-pulse strong')?.textContent).toBe('3')
    expect(document.body.textContent).toContain('German import requirements updated')
    expect(document.body.textContent).toContain('EU-GMP export requirement')
    expect(document.querySelectorAll('.hvm-op-compact-zero')).toHaveLength(0)
  })

  it('offers the corridor launchers as tools rather than letting them occupy the priority slots', async () => {
    const document = await renderMobileCommand()

    // Still reachable — demoted, not removed.
    const tools = [...document.querySelectorAll('.hvm-op-tool')].map(node => node.textContent || '')
    expect(tools.some(label => label.includes('Open corridor execution plan'))).toBe(true)
    expect(tools.some(label => label.includes('Run landed cost + sensitivity'))).toBe(true)

    // ...and absent from the two "Requires attention" rows.
    const attentionLabels = [...document.querySelectorAll('.hvm-op-attention-row strong')]
      .map(node => node.textContent || '')
    expect(attentionLabels).not.toHaveLength(0)
    for (const label of attentionLabels) {
      expect(label).not.toContain('Open corridor execution plan')
      expect(label).not.toContain('Run landed cost + sensitivity')
    }
  })

  it('compresses only empty intelligence and opportunity categories into tappable zero rows', async () => {
    const document = await renderMobileCommand({
      signals: [] as unknown as MobileCommandCentreProps['signals'],
      marketplaceRows: { cannabis: [supplyListing], opportunities: [] },
    })
    const zeroRows = [...document.querySelectorAll('.hvm-op-compact-zero')]
    const text = document.body.textContent || ''

    expect(zeroRows).toHaveLength(2)
    expect(zeroRows.every(row => row.tagName.toLowerCase() === 'button')).toBe(true)
    expect(text).toContain('No material updates in this context')
    expect(text).toContain('No matching opportunities currently')
    expect(document.querySelector('#hvm-op-changes-heading')).toBeNull()
    expect(document.querySelector('#hvm-op-opportunity-heading')).toBeNull()
  })

  it('renders only the committed Intel section and exposes the current Intel secondary navigation', async () => {
    navigation.search.value = 'country=CA&role=exporter&page=signals&section=weekly-signals'
    const document = await renderMobileCommand()

    expect(document.querySelector('[data-active-destination="weekly-signals"]')).not.toBeNull()
    expect(document.querySelector('#weekly-signals')).not.toBeNull()
    expect(document.querySelector('#overview')).toBeNull()
    expect(document.querySelector('.hvm-op-secondary-nav')).not.toBeNull()
    expect(document.querySelector('.hvm-op-secondary-nav')?.textContent).toContain('Personal briefing')
    expect(document.querySelector('.hvm2-section-rail')).toBeNull()
  })

  it('keeps Command-owned operational domains reachable through the current secondary navigation', async () => {
    const landing = await renderMobileCommand()
    const navText = landing.querySelector('.hvm-op-secondary-nav')?.textContent ?? ''
    expect(navText).toContain('Clinical')
    expect(navText).toContain('Jurisdiction')
    expect(navText).toContain('Network')

    for (const section of ['clinical', 'jurisdiction', 'network'] as const) {
      const page = SECTION_TO_DESKTOP_PAGE[section]
      navigation.search.value = `country=CA&role=exporter&page=${page}&section=${section}`
      const document = await renderMobileCommand()
      expect(document.querySelector(`#${section}`)).not.toBeNull()
      expect(document.querySelector('[data-active-destination="overview"]')).not.toBeNull()
    }
  })

  it('keeps the primary bottom navigation as the stable way back to Command from Intel', async () => {
    navigation.search.value = 'country=CA&role=exporter&page=signals&section=weekly-signals'
    const document = await renderMobileCommand()
    const primary = document.querySelector('[aria-label="Primary mobile command navigation"]')
    expect(primary).not.toBeNull()
    expect(primary?.textContent).toContain('Command')
    expect(primary?.textContent).toContain('Market')
    expect(primary?.textContent).toContain('Intel')
    expect(primary?.textContent).toContain('Actions')
  })

  it('renders the committed marketplace section while preserving the complete category universe in contracts', async () => {
    navigation.search.value = 'country=CA&role=exporter&page=marketplace&section=marketplace&marketView=cannabis'
    const document = await renderMobileCommand()

    expect(document.querySelector('[data-active-destination="marketplace"]')).not.toBeNull()
    expect(document.querySelector('#marketplace')).not.toBeNull()
    expect(document.body.textContent).toContain('Export-ready flower lot')
    expect(MARKET_TABS.map(tab => tab.label)).toEqual([
      'Cannabis', 'Wanted', 'Opportunities', 'Equipment', 'Consumables', 'Services', 'New products',
    ])
  })

  it('normalizes marketplace confidence without conflating stored percentages and fractions', async () => {
    expect(normalizeListing(supplyListing, 0, 'cannabis', 'Canada').confidence).toBe(78)
    expect(parseConfidence('78')).toBe(78)
    expect(confidenceFractionToPercent(0.82)).toBe(82)
  })

  it('keeps query and contained-tool helpers stable', async () => {
    expect(parseMobileCommandTool('corridor-plan')).toBe('corridor-plan')
    expect(parseMobileCommandTool('external-checkout')).toBeNull()
    expect(defaultListingTypeForView('equipment')).toBe('Used / Surplus Equipment')
  })
})
