import type { CommandSourceMeta } from './props'
import type { CommandCentreSourceMeta } from '@/lib/dashboard/commandCentreDataTypes'

type DomainDepthStripProps = {
  section: string
  sources?: CommandSourceMeta
}

type DomainDefinition = {
  label: string
  keys: string[]
}

const DEFINITIONS: Record<string, DomainDefinition> = {
  overview: {
    label: 'Command',
    keys: ['signals', 'pipeline', 'watchlistData', 'evidenceData', 'countryIntel', 'marketplaceRows', 'marketMetrics', 'dailyDigest', 'sourceCoverage'],
  },
  'market-intelligence': {
    label: 'Market intelligence',
    keys: ['marketMetrics', 'tradeFlows', 'signals', 'pipeline', 'watchlistData', 'marketplaceRows', 'sourceCoverage'],
  },
  marketplace: {
    label: 'Marketplace',
    keys: ['marketplaceRows', 'wantedListings', 'mySubmissions', 'pipeline', 'signals', 'watchlistData', 'evidenceData'],
  },
  supply: {
    label: 'Supply',
    keys: ['marketplaceRows', 'wantedListings', 'pipeline', 'tradeFlows', 'cannabisOperators'],
  },
  'next-actions': {
    label: 'Actions',
    keys: ['pipeline', 'signals', 'evidenceData', 'watchlistData', 'marketplaceRows'],
  },
  'weekly-signals': {
    label: 'Intelligence',
    keys: ['signals', 'dailyDigest', 'sourceCoverage', 'watchlistData', 'pipeline', 'countryIntel'],
  },
  'personal-briefing': {
    label: 'Briefing',
    keys: ['dailyDigest', 'signals', 'pipeline', 'watchlistData', 'marketplaceRows', 'marketMetrics', 'sourceCoverage'],
  },
  search: {
    label: 'Search',
    keys: ['signals', 'marketplaceRows', 'watchlistData', 'evidenceData', 'countryIntel', 'marketMetrics'],
  },
  education: {
    label: 'Education',
    keys: ['liveEduTiles', 'educationTracks', 'countryEducationOverlays', 'recentEduModules', 'signals', 'countryIntel'],
  },
  jurisdiction: {
    label: 'Jurisdiction',
    keys: ['countryIntel', 'publicPathway', 'orgPathway', 'pathwayMatrix', 'sourceCoverage', 'signals', 'evidenceData'],
  },
  'market-status': {
    label: 'Market status',
    keys: ['pipeline', 'wantedCount', 'mySubmissions', 'marketplaceRows', 'signals'],
  },
  'review-gates': {
    label: 'Review gates',
    keys: ['evidenceData', 'sourceCoverage', 'registryCoverageSummary', 'pipeline', 'signals', 'watchlistData'],
  },
  talent: {
    label: 'Talent',
    keys: ['professionals', 'serviceProviders', 'cannabisOperators', 'countryIntel', 'signals', 'pipeline'],
  },
  genetics: {
    label: 'Genetics',
    keys: ['cultivarPassports', 'serviceProviders', 'collaborationProjects', 'countryIntel', 'signals', 'marketplaceRows'],
  },
  clinical: {
    label: 'Clinical',
    keys: ['countryIntel', 'publicPathway', 'professionals', 'evidenceData', 'signals', 'sourceCoverage'],
  },
  compliance: {
    label: 'Compliance',
    keys: ['countryIntel', 'jurisdictionPlaybook', 'pathwayMatrix', 'signals', 'watchlistData', 'evidenceData'],
  },
  network: {
    label: 'Network',
    keys: ['professionals', 'serviceProviders', 'cannabisOperators', 'countryIntel', 'signals'],
  },
  financing: {
    label: 'Trade financing',
    keys: ['tradeFlows', 'marketMetrics', 'countryIntel', 'publicPathway', 'signals', 'pipeline', 'marketplaceRows'],
  },
  regulatory: {
    label: 'Regulatory watch',
    keys: ['signals', 'watchlistData', 'countryIntel', 'sourceCoverage', 'jurisdictionPlaybook', 'evidenceData'],
  },
  'local-intel': {
    label: 'Local intelligence',
    keys: ['signals', 'countryIntel', 'localIntel', 'sourceCoverage', 'watchlistData', 'marketMetrics'],
  },
  settings: {
    label: 'Subscription',
    keys: ['sourceCoverage', 'registryCoverageSummary'],
  },
  'deal-rooms': {
    label: 'Deal rooms',
    keys: ['pipeline', 'marketplaceRows', 'mySubmissions', 'evidenceData', 'signals'],
  },
}

// Customer-facing: stay silent unless a source is actually degraded. Source keys,
// coverage percentages and roadmap gaps are internal diagnostics.
export default function DomainDepthStrip({ section, sources }: DomainDepthStripProps) {
  const definition = DEFINITIONS[section] ?? { label: section, keys: [] }
  const degraded = definition.keys.some(key =>
    ['partial', 'fallback', 'stale', 'error'].includes(sources?.[key]?.state ?? ''))

  if (!degraded) return null

  return (
    <aside className="hvm-domain-depth" role="status" aria-label={`${definition.label} data status`}>
      Some {definition.label.toLowerCase()} data is delayed or incomplete.
    </aside>
  )
}
