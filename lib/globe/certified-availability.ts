import type { PublicationState } from './versioned-publication'

export const CERTIFIED_GRACE_MS=180_000
export const TEMPORARY_PUBLICATION_ERROR='publication_temporarily_unavailable'
export type Availability={phase:'unverified'|'current'|'interrupted'|'blocked';accepted:PublicationState|null;wall:number;monotonic:number}
export const initialAvailability=():Availability=>({phase:'unverified',accepted:null,wall:0,monotonic:0})
/** Only a fresh independently witnessed, durably committed response may clear a block. */
export function acceptCertified(state:PublicationState,wall:number,monotonic:number):Availability{
 if(!Number.isFinite(wall)||!Number.isFinite(monotonic)||state.observedAt>wall||!Number.isFinite(state.trustedUntil)||state.trustedUntil!<=wall)throw Error('invalid certification time')
 return {phase:'current',accepted:state,wall:state.observedAt,monotonic}
}
export function interruptCertified(prior:Availability,temporary:boolean):Availability{
 if(!temporary)return {...prior,phase:'blocked',accepted:null}
 if(prior.phase==='blocked'||prior.phase==='unverified')return prior
 return {...prior,phase:'interrupted'}
}
/** No retry, reload, background timer, or clock rewind extends the original lease. */
export function displayCertified(prior:Availability,wall:number,monotonic:number):PublicationState|null{
 const s=prior.accepted
 if(!s||!Number.isFinite(wall)||!Number.isFinite(monotonic)||wall<prior.wall||monotonic<prior.monotonic||
 wall-prior.wall>=CERTIFIED_GRACE_MS||monotonic-prior.monotonic>=CERTIFIED_GRACE_MS||wall>=s.trustedUntil!)return null
 return s
}
export function isTemporaryPublicationResponse(status:number,body:unknown):boolean{
 return status===503&&typeof body==='object'&&body!==null&&(body as {error?:unknown}).error===TEMPORARY_PUBLICATION_ERROR
}
