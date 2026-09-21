import { Logger, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { ThrottlerLimitDetail, ThrottlerStorage } from '@nestjs/throttler';
import { describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AbuseThrottlerGuard } from './abuse-throttler.guard.js';

class TestGuard extends AbuseThrottlerGuard {
  tracker(request: Record<string, unknown>) {
    return this.getTracker(request);
  }

  alert(context: ExecutionContext, detail: ThrottlerLimitDetail) {
    return this.throwThrottlingException(context, detail);
  }
}

function setup() {
  const jwt = new JwtAuthGuard(
    {} as never,
    new Reflector(),
    new ConfigService({ jwt: { secret: 'abuse-test-secret-that-is-long-enough' } }),
  );
  const storage = { increment: vi.fn() } as unknown as ThrottlerStorage;
  return {
    jwt,
    guard: new TestGuard(
      [{ name: 'default', ttl: 60_000, limit: 100 }],
      storage,
      new Reflector(),
      jwt,
    ),
  };
}

describe('NFR-SEC-008 abuse throttling', () => {
  it('keys authenticated staff by verified user subject and all other traffic by IP', async () => {
    const { guard, jwt } = setup();
    const token = jwt.signJwt({ sub: 'staff-user-1', type: 'access', av: 0 });

    await expect(
      guard.tracker({ headers: { authorization: `Bearer ${token}` }, ip: '192.0.2.4' }),
    ).resolves.toBe('staff:staff-user-1');
    await expect(
      guard.tracker({ headers: { authorization: 'Bearer forged' }, ip: '192.0.2.4' }),
    ).resolves.toBe('ip:192.0.2.4');
    await expect(guard.tracker({ headers: {}, ip: '192.0.2.5' })).resolves.toBe('ip:192.0.2.5');
  });

  it('emits a pseudonymous structured alert before returning 429', async () => {
    const { guard } = setup();
    const warning = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          url: '/api/v1/auth/login',
          routeOptions: { url: '/api/v1/auth/login' },
        }),
      }),
    } as unknown as ExecutionContext;

    await expect(
      guard.alert(context, {
        limit: 10,
        ttl: 60_000,
        key: 'internal-key',
        tracker: 'staff:sensitive-user-id',
        totalHits: 11,
        timeToExpire: 45,
        isBlocked: true,
        timeToBlockExpire: 300,
      }),
    ).rejects.toMatchObject({ status: 429 });
    expect(warning).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'security.rate_limit_exceeded',
        trackerKind: 'staff_user',
        trackerHash: expect.stringMatching(/^[a-f0-9]{24}$/),
        route: '/api/v1/auth/login',
      }),
    );
    expect(JSON.stringify(warning.mock.calls)).not.toContain('sensitive-user-id');
  });
});
