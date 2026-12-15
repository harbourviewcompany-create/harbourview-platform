import { describe, expect, it } from 'vitest'
import { getRegulatoryTierSwatch, isRegulatoryTier, resolveCountryMaterialState, type RegulatoryTier } from '@/lib/globe/globe-materials'
import { resolveIntroPlateMaterial, introEnvMapIntensity, introSpecularIntensity } from '@/lib/globe/globe-intro'
import { resolveGlobeRegulatoryTier } from '@/lib/globe/supabaseGlobeData'
import { buildRegulatoryTierMap } from '@/data/globe/subnational-regulatory-tiers'

const tiers: RegulatoryTier[] = ['legal_commercial_access','medical_limited_trade','domestic_only','cbd_hemp_only','prohibited']
describe('regulatory heatmap visual and data contract', () => {
  it.each(tiers)('retains the exact legend hue during interaction: %s', regulatoryTier => {
    for (const visualState of ['idle','focused','selected','searchFocused','multi_market','modalContext'] as const) {
      const m = resolveCountryMaterialState({visualState,layerId:'market_openness',regulatoryTier})
      expect(m.plateBase).toBe(getRegulatoryTierSwatch(regulatoryTier))
      expect(m.emissive).toBe(getRegulatoryTierSwatch(regulatoryTier))
      expect(m.metalness).toBeLessThanOrEqual(0.2)
      expect(m.clearcoat).toBe(0)
      expect(m.roughness).toBeGreaterThanOrEqual(0.5)
    }
  })
  it('separates all tiers and neutral unknown geography after reveal', () => {
    const base = {visualState:'idle',layerId:'market_openness',blend:1} as const
    const unknown = resolveIntroPlateMaterial({...base,regulatoryTier:null})
    const colors = tiers.map(regulatoryTier=>resolveIntroPlateMaterial({...base,regulatoryTier}).plateBase)
    expect(new Set([...colors,unknown.plateBase]).size).toBe(6)
    expect(unknown.plateBase).toBe('#566476')
    expect(resolveIntroPlateMaterial({...base,blend:0,regulatoryTier:null}).plateBase).not.toBe(unknown.plateBase)
  })
  it('limits steady-state specular and environment contributions', () => {
    for (const isSelected of [false,true]) for (const isFocused of [false,true]) {
      expect(introEnvMapIntensity({isSelected,isFocused,tierBlend:1})).toBeLessThanOrEqual(0.35)
      expect(introSpecularIntensity({isSelected,isFocused,tierBlend:1})).toBeLessThanOrEqual(0.35)
    }
  })
  it.each(['unknown','constructor','__proto__','',null])('rejects invalid tier %s at data and palette boundaries', value => {
    const now=Date.parse('2026-12-15T00:00:00Z')
    expect(isRegulatoryTier(value)).toBe(false)
    expect(resolveGlobeRegulatoryTier({verified_regulatory_tier:value,regulatory_tier:value,regulatory_tier_evidence_key:'fixture',regulatory_tier_verified_at:'2026-12-14T00:00:00Z',regulatory_tier_expires_at:'2026-12-16T00:00:00Z',regulatory_tier_last_derived_at:'2026-12-14T00:00:00Z'},now)).toEqual({tier:null,provenance:null})
    expect(buildRegulatoryTierMap([{iso2:'XX',regulatoryTier:value as RegulatoryTier}])).toEqual({})
  })
})
