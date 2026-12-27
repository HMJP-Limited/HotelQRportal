import { describe, it, expect } from 'vitest';
import { allowedGuestPath } from './guest-proxy-policy';
describe('guest menu proxy boundaries', () => {
  it('allows only POST for the specific service and reservation actions', () => {
    for (const path of ['service/cart', 'reservations/handoff']) {
      expect(allowedGuestPath(path, 'POST')).toBe(true);
      for (const method of ['GET', 'PATCH', 'DELETE'])
        expect(allowedGuestPath(path, method)).toBe(false);
    }
  });
  it('allows current session history and new requests only', () => {
    for (const method of ['GET', 'POST'])
      expect(allowedGuestPath('service/requests', method)).toBe(true);
    for (const method of ['PATCH', 'PUT', 'DELETE'])
      expect(allowedGuestPath('service/requests', method)).toBe(false);
    expect(allowedGuestPath('service/requests/another-user', 'GET')).toBe(false);
    expect(allowedGuestPath('staff/service-requests', 'GET')).toBe(false);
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
