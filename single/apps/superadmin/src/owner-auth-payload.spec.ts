import { describe, expect, it } from 'vitest';
import { buildOwnerLoginPayload } from './owner-auth-payload.js';

describe('hotel owner login payload', () => {
  it('normalizes the identity and omits an empty MFA value', () => {
    expect(buildOwnerLoginPayload(' Owner@Example.COM ', 'Mixed123@', '')).toEqual({
      email: 'owner@example.com',
      password: 'Mixed123@',
    });
  });

  it('includes a normalized MFA code when supplied', () => {
    expect(buildOwnerLoginPayload('owner@example.com', 'Mixed123@', ' 123456 ')).toEqual({
      email: 'owner@example.com',
      password: 'Mixed123@',
      mfaCode: '123456',
    });
  });
});
