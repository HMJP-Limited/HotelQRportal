import { describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { ScimBearerGuard } from './scim.guard.js';

function context(authorization?: string) {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }),
  } as never;
}

describe('SCIM bearer guard', () => {
  it('accepts only the independently configured bearer token', () => {
    const token = 'scim-test-token-with-at-least-32-characters';
    const guard = new ScimBearerGuard(new ConfigService({ sso: { scimBearerToken: token } }));
    expect(guard.canActivate(context(`Bearer ${token}`))).toBe(true);
    expect(() => guard.canActivate(context('Bearer wrong'))).toThrow('valid SCIM bearer token');
  });

  it('fails closed when SCIM has not been configured', () => {
    const guard = new ScimBearerGuard(new ConfigService({ sso: { scimBearerToken: '' } }));
    expect(() => guard.canActivate(context())).toThrow('SCIM is not configured');
  });
});
