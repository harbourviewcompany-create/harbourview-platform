import type { PublicationState } from './versioned-publication'

export const CERTIFIED_GRACE_MS=180_000
export const TEMPORARY_PUBLICATION_ERROR='publication_temporarily_unavailable'
export type Availability={phase:'unverified'|'current'|'interrupted'|'blocked';accepted:PublicationState|null;wall:number;monotonic:number;lastWall:number;lastMonotonic:number}
export const initialAvailability=():Availability=>({phase:'unverified',accepted:null,wall:0,monotonic:0,lastWall:0,lastMonotonic:0})
/** Only a fresh independently witnessed, durably committed response may clear a block. */
export function acceptCertified(state:PublicationState,wall:number,monotonic:number):Availability{
 if(!Number.isFinite(wall)||!Number.isFinite(monotonic)||!Number.isFinite(state.observedAt)||state.observedAt>wall||wall-state.observedAt>=CERTIFIED_GRACE_MS||!Number.isFinite(state.trustedUntil)||state.trustedUntil!<=wall)throw Error('invalid certification time')
 return {phase:'current',accepted:state,wall:state.observedAt,monotonic,lastWall:wall,lastMonotonic:monotonic}
}
export function interruptCertified(prior:Availability,temporary:boolean):Availability{
 if(!temporary)return {...prior,phase:'blocked',accepted:null}
 if(prior.phase==='blocked'||prior.phase==='unverified')return prior
 return {...prior,phase:'interrupted'}
}
/** No retry, reload, background timer, or clock rewind extends the original lease. */
export function displayCertified(prior:Availability,wall:number,monotonic:number):PublicationState|null{
 const s=prior.accepted
 if(!s||!Number.isFinite(wall)||!Number.isFinite(monotonic)||wall<prior.lastWall||monotonic<prior.lastMonotonic||
 wall-prior.wall>=CERTIFIED_GRACE_MS||monotonic-prior.monotonic>=CERTIFIED_GRACE_MS||wall>=s.trustedUntil!)return null
 return s
}
/** Latch expiration or a clock regression until an independently verified response. */
export function advanceAvailabilityClock(prior:Availability,wall:number,monotonic:number):Availability{
 if(!prior.accepted)return prior
 if(!displayCertified(prior,wall,monotonic))return interruptCertified(prior,false)
 return {...prior,lastWall:wall,lastMonotonic:monotonic}
}
/** Deadline-driven scheduling; only evaluate future evidence expirations. */
export function nextCertifiedDelay(prior:Availability,wall:number,monotonic:number):number|null{
 const state=displayCertified(prior,wall,monotonic)
 if(!state)return null
 let delay=Math.min(prior.wall+CERTIFIED_GRACE_MS-wall,prior.monotonic+CERTIFIED_GRACE_MS-monotonic,state.trustedUntil!-wall)
 for(const fields of Object.values(state.current)){
  if(!fields.tier||!fields.expiresAt)continue
  const expiry=Date.parse(fields.expiresAt)
  if(Number.isFinite(expiry)&&expiry>wall)delay=Math.min(delay,expiry-wall)
 }
 return Math.max(1,Math.ceil(delay))
}
export function isTemporaryPublicationResponse(status:number,body:unknown):boolean{
 return status===503&&typeof body==='object'&&body!==null&&(body as {error?:unknown}).error===TEMPORARY_PUBLICATION_ERROR
}
