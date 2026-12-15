import {describe,it,expect} from 'vitest'
import {applyPublicationDelta,emptyPublication,publicationCursor,overlayPublication,parsePublicationVector} from '@/lib/globe/versioned-publication'
const now=Date.parse('2026-12-15T00:00:00Z')
const token=(version:string,digest='a')=>({version,digest:digest.repeat(64)})
const field={tier:'medical_limited_trade',evidenceKey:'fixture',verifiedAt:'2026-01-01T00:00:00Z',expiresAt:'2027-01-01T00:00:00Z'}
const initial=()=>applyPublicationDelta(emptyPublication(),{manifest:{XA:token('2'),XB:token('1')},changes:{XA:field,XB:field}},now)
describe('versioned publication',()=>{
 it('reconciles missed versions and preserves unchanged objects',()=>{const a=initial();const b=applyPublicationDelta(a,{manifest:{XA:token('5','b'),XB:token('1')},changes:{XA:{...field,tier:'domestic_only'}}},now);expect(b.current.XB).toBe(a.current.XB);expect(b.pins.XA.version).toBe('5')})
 it('rejects rollback',()=>expect(()=>applyPublicationDelta(initial(),{manifest:{XA:token('1')},changes:{XA:field}},now)).toThrow(/rollback/))
 it('rejects same-version equivocation',()=>expect(()=>applyPublicationDelta(initial(),{manifest:{XA:token('2','b')},changes:{XA:field}},now)).toThrow(/equivocation/))
 it('rejects missing change',()=>expect(()=>applyPublicationDelta(initial(),{manifest:{XA:token('3')},changes:{}},now)).toThrow(/missing/))
 it('retains deletion pin and requires newer version on reappearance',()=>{const a=applyPublicationDelta(initial(),{manifest:{XB:token('1')},changes:{}},now);expect(publicationCursor(a).XA).toBeUndefined();expect(a.pins.XA.version).toBe('2');expect(()=>applyPublicationDelta(a,{manifest:{XA:token('2')},changes:{XA:field}},now)).toThrow(/reappeared/);expect(applyPublicationDelta(a,{manifest:{XA:token('4')},changes:{XA:field}},now).current.XA.tier).toBe(field.tier)})
 it('compares versions beyond IEEE-754 precision exactly',()=>{const a=applyPublicationDelta(emptyPublication(),{manifest:{XA:token('9007199254740992')},changes:{XA:field}},now);expect(applyPublicationDelta(a,{manifest:{XA:token('9007199254740993')},changes:{XA:field}},now).pins.XA.version).toBe('9007199254740993');expect(()=>applyPublicationDelta(a,{manifest:{XA:token('9007199254740991')},changes:{XA:field}},now)).toThrow(/rollback/)})
 it('rejects malformed and overflow version',()=>{expect(()=>parsePublicationVector({XA:token('01')})).toThrow();expect(()=>parsePublicationVector({XA:token('9999999999999999999')})).toThrow()})
 it('does not accept unknown classification',()=>expect(()=>applyPublicationDelta(emptyPublication(),{manifest:{XA:token('1')},changes:{XA:{...field,tier:'invalid'}}},now)).toThrow())
 it('neutralizes on expiry and leaves untouched marker reference stable',()=>{const base={countries:[{iso2:'XA',regulatoryTier:null},{iso2:'XB',regulatoryTier:null}],signalsByIso2:{},unmappedSignalCountries:{}} as Parameters<typeof overlayPublication>[0];const a=initial();const b=overlayPublication(base,a,now);const c=overlayPublication(base,a,now,b);expect(c.countries[1]).toBe(b.countries[1]);expect(overlayPublication(base,a,now+180000).countries[0].regulatoryTier).toBeNull()})
})
