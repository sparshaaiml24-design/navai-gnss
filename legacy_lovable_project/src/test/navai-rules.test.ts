import { describe, expect, it, vi, afterEach } from 'vitest';
import { DEFAULT_THRESHOLDS, detectAlerts, orbit3D, validateThresholds, withOrbit, type ErrorRow } from '@/lib/navai-data';
import { requestAPI } from '@/lib/navai-api';
const row: ErrorRow={date:'2025-01-09T14:00:00Z',clock:-3.5,x:3,y:4,z:0};
describe('NavAI integrity rules',()=>{
 it('3D error is sqrt(X squared + Y squared + Z squared)',()=>expect(orbit3D(row)).toBe(5));
 it('does not compute 3D error when a component is missing',()=>expect(orbit3D({...row,z:null})).toBeNull());
 it('honours backend 3D unavailability for unconfirmed units',()=>expect(withOrbit([{...row,orbit:null}])[0]?.orbit).toBeNull());
 it.each(['clock','x','y','z','orbit'] as const)('rejects critical <= warning for %s',p=>expect(validateThresholds({...DEFAULT_THRESHOLDS,[`${p}Crit`]:DEFAULT_THRESHOLDS[`${p}Warn`]})).toBe(false));
 it('thresholds compare signed error magnitude',()=>expect(detectAlerts([row],DEFAULT_THRESHOLDS).find(a=>a.parameter==='clock')?.severity).toBe('critical'));
 it('distinguishes predicted alerts from measurements',()=>expect(detectAlerts([row],DEFAULT_THRESHOLDS,'dataset','predicted').every(a=>a.source==='predicted')).toBe(true));
 it('scopes alert identity to dataset',()=>expect(detectAlerts([row],DEFAULT_THRESHOLDS,'A')[0]?.id).not.toBe(detectAlerts([row],DEFAULT_THRESHOLDS,'B')[0]?.id));
 it('does not create alerts from unavailable observations',()=>expect(detectAlerts([{date:'2025-01-01',clock:null,x:null,y:null,z:null,orbit:null}],DEFAULT_THRESHOLDS)).toHaveLength(0));
});
afterEach(()=>vi.unstubAllGlobals());
describe('Python connection failures',()=>{
 it('rejects a network failure without producing demo results',async()=>{vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new TypeError('offline')));await expect(requestAPI('/health')).rejects.toThrow('offline or unreachable');});
 it('preserves API validation errors',async()=>{vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:false,json:async()=>({error:'Irregular timestamps'})}));await expect(requestAPI('/analyze')).rejects.toThrow('Irregular timestamps');});
});
