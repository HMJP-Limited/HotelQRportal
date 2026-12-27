import { describe, it, expect } from 'vitest';
import { overlapsStation } from './register.js';
import { androidProfile, androidPolicy } from '../auth/terminal.js';
const outletId = '11111111-1111-4111-8111-111111111111';
const terminal = {
  outletId,
  station: 'hot',
  lockStation: true,
  routes: [],
  name: 'Kitchen',
  start: '/kds',
  cash: false,
  kiosk: false,
};
const device = { platform: 'android', status: 'approved', propertyId: 'p', terminal };
describe('Pilot 24 managed stations', () => {
  it('requires a specific station and a matching restricted account', () => {
    expect(androidPolicy.safeParse({ ...terminal, station: 'all' }).success).toBe(false);
    expect(androidPolicy.safeParse({ ...terminal, outletId: '' }).success).toBe(false);
    expect(() => androidProfile(device, [{ propertyId: 'p' }], '2.3.0')).toThrow();
    expect(() => androidProfile(device, [{ propertyId: 'p', outletId }], '2.2.0')).toThrow();
    expect(androidProfile(device, [{ propertyId: 'p', outletId }], '2.3.0')?.station).toBe('hot');
  });
  it('prevents overlap with a whole-ticket print in both directions', () => {
    expect(overlapsStation({}, 'hot')).toBe(true);
    expect(overlapsStation({ station: 'hot' })).toBe(true);
    expect(overlapsStation({ station: 'hot' }, 'hot')).toBe(true);
    expect(overlapsStation({ station: 'hot' }, 'cold')).toBe(false);
  });
  it('requires higher approved recovery version', () => {
    const rescue = { target: '2.4.0', pilot: 26, version: '2.4.0', sha: 'a'.repeat(64) };
    expect(androidPolicy.safeParse({ ...terminal, rescue }).success).toBe(false);
    expect(
      androidPolicy.safeParse({ ...terminal, rescue: { ...rescue, version: '2.5.0' } }).success,
    ).toBe(true);
  });
});
