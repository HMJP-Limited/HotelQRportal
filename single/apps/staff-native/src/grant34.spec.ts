import { expect, it, vi } from 'vitest';
import * as Store from 'expo-secure-store';
import { validGrants } from './grant34';
vi.mock('expo-secure-store', () => ({ getItem: vi.fn(), setItem: vi.fn() }));
it('discards previously stored Front Desk till grants while retaining a cashier on the same device', () => {
  const now = Date.now();
  const grant = (role: string) => ({
    id: role,
    user: { id: role, roles: [{ role, propertyId: 'hotel' }] },
    at: now,
    last: now,
    failures: 0,
    o: { id: 'o' },
    profile: { cash: true, outletId: 'o' },
  });
  const till = grant('cashier');
  vi.mocked(Store.getItem).mockReturnValue(JSON.stringify([grant('front_desk'), till]));
  expect(validGrants()).toEqual([till]);
  expect(Store.setItem).toHaveBeenCalledWith('approved.offline.station', JSON.stringify([till]));
});
