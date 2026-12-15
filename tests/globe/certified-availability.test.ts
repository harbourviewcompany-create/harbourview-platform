import {describe,it,expect} from 'vitest'
import {acceptCertified,initialAvailability,interruptCertified,displayCertified,isTemporaryPublicationResponse,CERTIFIED_GRACE_MS} from '@/lib/globe/certified-availability'
import {overlayPublication,type PublicationState} from '@/lib/globe/versioned-publication'
const now=Date.parse('2026-12-15T00:00:00Z'),mono=1000
const state:PublicationState={pins:{},current:{},observedAt:now,trustedUntil:now+900000}
const accepted=()=>acceptCertified(state,now,mono)
describe('bounded certified availability',()=>{
 it('retains accepted state during bounded interruption without renewal',()=>{const a=interruptCertified(accepted(),true);expect(displayCertified(a,now+1000,mono+1000)).toBe(state);expect(displayCertified(interruptCertified(a,true),now+CERTIFIED_GRACE_MS,mono+CERTIFIED_GRACE_MS)).toBeNull()})
 it('never displays unverified or blocked state after a transient error',()=>{expect(displayCertified(interruptCertified(initialAvailability(),true),now,mono)).toBeNull();const b=interruptCertified(accepted(),false);expect(displayCertified(interruptCertified(b,true),now,mono)).toBeNull()})
 it('requires fresh acceptance after a hard failure',()=>{const b=interruptCertified(accepted(),false);expect(b.phase).toBe('blocked');expect(displayCertified(acceptCertified(state,now,mono),now,mono)).toBe(state)})
 it('honors earlier signed expiry',()=>{const a=acceptCertified({...state,trustedUntil:now+100},now,mono);expect(displayCertified(a,now+100,mono+100)).toBeNull()})
 it('rejects rewind of either clock and monotonic exhaustion',()=>{const a=accepted();expect(displayCertified(a,now-1,mono)).toBeNull();expect(displayCertified(a,now,mono-1)).toBeNull();expect(displayCertified(a,now+1,mono+CERTIFIED_GRACE_MS)).toBeNull()})
 it('rejects absent or expired signed deadline',()=>{expect(()=>acceptCertified({...state,trustedUntil:undefined},now,mono)).toThrow();expect(()=>acceptCertified({...state,trustedUntil:now},now,mono)).toThrow()})
 it('never treats generic server errors as availability',()=>{expect(isTemporaryPublicationResponse(503,{error:'publication_temporarily_unavailable'})).toBe(true);for(const status of [200,400,404,409,500,502,504])expect(isTemporaryPublicationResponse(status,{error:'publication_temporarily_unavailable'})).toBe(false);expect(isTemporaryPublicationResponse(503,{error:'publication_unavailable'})).toBe(false)})
 it('expires individual classification even when cached state is permitted',()=>{const s:PublicationState={...state,current:{XA:{tier:'medical_limited_trade',evidenceKey:'fixture',verifiedAt:new Date(now-100).toISOString(),expiresAt:new Date(now+100).toISOString()}}};const a=interruptCertified(acceptCertified(s,now,mono),true);const base={countries:[{iso2:'XA',regulatoryTier:null}],signalsByIso2:{},unmappedSignalCountries:{}} as Parameters<typeof overlayPublication>[0];expect(overlayPublication(base,displayCertified(a,now+99,mono+99),now+99).countries[0].regulatoryTier).toBe('medical_limited_trade');expect(overlayPublication(base,displayCertified(a,now+100,mono+100),now+100).countries[0].regulatoryTier).toBeNull()})
})
