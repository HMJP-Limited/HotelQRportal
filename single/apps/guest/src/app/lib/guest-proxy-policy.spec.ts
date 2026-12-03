import { describe, it, expect } from 'vitest';
import { allowedGuestPath } from './guest-proxy-policy';
describe('guest menu proxy boundaries', () => {
  it('allows only POST for the specific service and reservation actions', () => {
    for (const path of ['service/cart', 'service/requests', 'reservations/handoff']) {
      expect(allowedGuestPath(path, 'POST')).toBe(true);
      for (const method of ['GET', 'PATCH', 'DELETE'])
        expect(allowedGuestPath(path, method)).toBe(false);
    }
  });
  it('preserves ordering routes without opening staff or arbitrary service APIs', () => {
    expect(allowedGuestPath('service/catalogue', 'GET')).toBe(true);
    expect(allowedGuestPath('service/catalogue', 'POST')).toBe(false);
    expect(allowedGuestPath('cart/items', 'POST')).toBe(true);
    expect(allowedGuestPath('session/preferences', 'PATCH')).toBe(true);
    for (const path of [
      'admin/properties',
      'staff/service-requests',
      'service/requests/another-user',
      'reservations/configuration',
      '../admin',
      'service%2frequests',
    ])
      expect(allowedGuestPath(path, 'POST')).toBe(false);
  });
});
