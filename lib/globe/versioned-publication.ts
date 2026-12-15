import { isRegulatoryTier, type RegulatoryTier } from './globe-materials'
import type { GlobeCountryMarker, GlobeLiveData } from './supabaseGlobeData'

export const PUBLICATION_MAX_KEYS = 512
export const PUBLICATION_MAX_AGE_MS = 180_000
export type PublicationToken = { version: string; digest: string }
export type PublicationFields = { tier: RegulatoryTier | null; evidenceKey: string | null; verifiedAt: string | null; expiresAt: string | null }
export type PublicationDelta = { manifest: Record<string, PublicationToken>; changes: Record<string, PublicationFields> }
export type PublicationState = { pins: Record<string, PublicationToken>; current: Record<string, PublicationFields>; observedAt: number; trustedUntil?: number }
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const keyOk = (k: string) => /^[A-Z]{2}(-[A-Z0-9]{1,8})?$/.test(k)
const compareVersion = (a:string,b:string) => a.length===b.length ? (a===b?0:a<b?-1:1) : a.length-b.length
const versionOk = (v: unknown): v is string => typeof v==='string' && /^[1-9][0-9]{0,18}$/.test(v) && compareVersion(v,'9223372036854775807')<=0
export function parsePublicationVector(value: unknown): Record<string, PublicationToken> {
 if (!object(value) || Object.keys(value).length>PUBLICATION_MAX_KEYS) throw Error('invalid publication vector')
 const out: Record<string, PublicationToken> = {}
 for (const [key,token] of Object.entries(value)) {
  if (!keyOk(key)||!object(token)||!versionOk(token.version)||typeof token.digest!=='string'||! /^[0-9a-f]{64}$/.test(token.digest)) throw Error('invalid publication token')
  out[key]={version:token.version,digest:token.digest}
 }
 return out
}
export function parsePublicationFields(value: unknown): PublicationFields {
 if (!object(value) || (value.tier!==null&&!isRegulatoryTier(value.tier))) throw Error('invalid publication fields')
 const text = (v: unknown) => v===null || (typeof v==='string' && v.length<=2048)
 if (!text(value.evidenceKey)||!text(value.verifiedAt)||!text(value.expiresAt)) throw Error('invalid publication metadata')
 return {tier:value.tier as RegulatoryTier|null,evidenceKey:value.evidenceKey as string|null,verifiedAt:value.verifiedAt as string|null,expiresAt:value.expiresAt as string|null}
}
export const emptyPublication = (): PublicationState => ({pins:{},current:{},observedAt:0})
const same = (a:PublicationToken|undefined,b:PublicationToken) => a?.version===b.version && a.digest===b.digest
export function applyPublicationDelta(previous:PublicationState, raw:unknown, now:number): PublicationState {
 if (!object(raw)||!object(raw.changes)) throw Error('invalid delta')
 const manifest=parsePublicationVector(raw.manifest)
 const changes=raw.changes
 if (Object.keys(changes).length>PUBLICATION_MAX_KEYS||Object.keys(changes).some(k=>!Object.prototype.hasOwnProperty.call(manifest,k))) throw Error('unexpected change')
 const pins={...previous.pins},current:Record<string,PublicationFields>={}
 for (const [key,token] of Object.entries(manifest)) {
  const old=previous.pins[key]
  if(old&&(compareVersion(token.version,old.version)<0||(token.version===old.version&&token.digest!==old.digest))) throw Error('publication rollback or equivocation')
  if(old&&!previous.current[key]&&same(old,token)) throw Error('removed publication reappeared without a new version')
  if(Object.prototype.hasOwnProperty.call(changes,key)) {
   const next=parsePublicationFields(changes[key])
   if(same(old,token)&&previous.current[key]&&JSON.stringify(next)!==JSON.stringify(previous.current[key])) throw Error('publication content conflict')
   current[key]=same(old,token)&&previous.current[key]?previous.current[key]:next
  } else {
   if(!same(old,token)||!previous.current[key]) throw Error('missing publication change')
   current[key]=previous.current[key]
  }
  pins[key]=token
 }
 if(Object.keys(pins).length>PUBLICATION_MAX_KEYS) throw Error('publication pin capacity')
 return {pins,current,observedAt:now}
}
export function publicationCursor(state:PublicationState):Record<string,PublicationToken> {
 return Object.fromEntries(Object.keys(state.current).map(k=>[k,state.pins[k]]))
}
export function overlayPublication(data:GlobeLiveData,state:PublicationState|null,now:number,previous?:GlobeLiveData):GlobeLiveData {
 const usable=state!==null&&now>=state.observedAt&&now-state.observedAt<PUBLICATION_MAX_AGE_MS&&(state.trustedUntil===undefined||now<state.trustedUntil)
 const old=new Map(previous?.countries.map(c=>[c.iso2,c]))
 const countries=data.countries.map(c=>{
  const f=usable?state.current[c.iso2]:undefined
  const valid=!!f?.tier&&!!f.evidenceKey&&!!f.verifiedAt&&!!f.expiresAt&&Date.parse(f.verifiedAt)<=now&&Date.parse(f.expiresAt)>now
  const next:GlobeCountryMarker={...c,regulatoryTier:valid?f.tier:null,regulatoryTierProvenance:valid?'verified':null,
    regulatoryTierEvidenceKey:valid?f.evidenceKey:null,regulatoryTierVerifiedAt:valid?f.verifiedAt:null,regulatoryTierExpiresAt:valid?f.expiresAt:null,regulatoryTierLegacyExpiresAt:null}
  const prior=old.get(c.iso2)
  return prior&&JSON.stringify(prior)===JSON.stringify(next)?prior:next
 })
 return {...data,countries}
}
