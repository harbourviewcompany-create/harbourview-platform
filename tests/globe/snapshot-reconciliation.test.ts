import { describe, it, expect } from 'vitest'
import { expireGlobeSnapshot, reconcileGlobeSnapshot } from '@/lib/globe/snapshot-reconciliation'
import type { GlobeCountryMarker, GlobeLiveData } from '@/lib/globe/supabaseGlobeData'
import type { RegulatoryTier } from '@/lib/globe/globe-materials'
const now = Date.parse('2026-12-15T12:00:00Z')
const empty: GlobeLiveData = {countries:[],signalsByIso2:{},unmappedSignalCountries:{}}
const marker = (tier: RegulatoryTier = 'domestic_only', expiry = now+10000): GlobeCountryMarker => ({iso2:'XX',name:'Fixture',lat:0,lng:0,opportunityScore:null,signalsStatus:null,marketAccessStatus:null,regulatoryTier:tier,regulatoryTierProvenance:'verified',regulatoryTierEvidenceKey:'fixture',regulatoryTierVerifiedAt:new Date(now-10000).toISOString(),regulatoryTierExpiresAt:new Date(expiry).toISOString()})
const snapshot = (t: number,tier: RegulatoryTier='domestic_only'): GlobeLiveData => ({...empty,countries:[marker(tier)],countriesObservedAt:t,signalsObservedAt:t,signalsByIso2:{XX:[{id:'fixture',headline:'Fixture',score:null,cat:null,countryIso2:'XX',createdAt:new Date(now).toISOString()}]}})
const prior = snapshot(now-1000)
describe('authoritative globe snapshot reconciliation',()=>{
  it('initial snapshot',()=>expect(reconcileGlobeSnapshot(empty,prior,now).countries[0].regulatoryTier).toBe('domestic_only'))
  it('older snapshot cannot regress',()=>expect(reconcileGlobeSnapshot(prior,snapshot(now-2000,'prohibited'),now).countries[0].regulatoryTier).toBe('domestic_only'))
  it('new snapshot changes classification',()=>expect(reconcileGlobeSnapshot(prior,snapshot(now,'prohibited'),now).countries[0].regulatoryTier).toBe('prohibited'))
  it('new snapshot deletion replaces rather than merges',()=>expect(reconcileGlobeSnapshot(prior,{...snapshot(now),countries:[],signalsByIso2:{}},now).countries).toHaveLength(0))
  it('duplicate snapshot cannot revive withdrawn data',()=>{const blocked=reconcileGlobeSnapshot(prior,{...empty,countriesUnavailable:true},now);expect(reconcileGlobeSnapshot(blocked,prior,now).countries[0].regulatoryTier).toBeNull()})
  it('independent signal outage clears signals, not classifications',()=>{const d=reconcileGlobeSnapshot(prior,{...snapshot(now),signalsUnavailable:true},now);expect(d.countries[0].regulatoryTier).toBe('domestic_only');expect(d.signalsByIso2).toEqual({})})
  it('expiry removes colour even without event',()=>expect(expireGlobeSnapshot(prior,now+10000).countries[0].regulatoryTier).toBeNull())
  it('stale observation clears classification and signals',()=>{const d=expireGlobeSnapshot(prior,now+180000);expect(d.countries[0].regulatoryTier).toBeNull();expect(d.countriesUnavailable).toBe(true);expect(d.signalsByIso2).toEqual({})})
  it('legacy expiry independent of published expiry',()=>{const country={...marker(),regulatoryTierProvenance:'legacy' as const,regulatoryTierLegacyExpiresAt:new Date(now-1).toISOString()};expect(expireGlobeSnapshot({...prior,countries:[country]},now).countries[0].regulatoryTier).toBeNull()})
  it('missing observation cannot colour first paint',()=>expect(reconcileGlobeSnapshot(empty,{...empty,countries:[marker()]},now).countries[0].regulatoryTier).toBeNull())
  it('future observation rejected',()=>expect(reconcileGlobeSnapshot(empty,snapshot(now+60000),now).countries[0].regulatoryTier).toBeNull())
})
