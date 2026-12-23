import { describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller.js';

const session = {
  accessToken: 'access',
  refreshToken: `srt_${'a'.repeat(43)}`,
  user: {
    id: 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7',
    email: 'waiter@example.invalid',
    name: 'Waiter',
    roles: [{ role: 'waiter', propertyId: '2cc7aa51-4076-41e6-bf42-29788d27999c', outletId: null }],
  },
};

function controller() {
  const auth = {
    login: vi.fn().mockResolvedValue(session),
    refresh: vi.fn().mockResolvedValue(session),
    logout: vi.fn().mockResolvedValue({ revoked: true }),
  };
  return {
    auth,
    subject: new AuthController(
      auth as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    ),
  };
}

describe('role-bound operational mobile authentication', () => {
  it('issues the session only for the exact assigned app role', async () => {
    const { subject, auth } = controller();
    await expect(
      subject.mobileLogin({
        email: 'waiter@example.invalid',
        password: 'valid password value',
        appRole: 'waiter',
      }),
    ).resolves.toEqual(session);
    expect(auth.logout).not.toHaveBeenCalled();
  });

  it('revokes a rotated family immediately when app-role access is absent', async () => {
    const { subject, auth } = controller();
    await expect(
      subject.mobileRefresh({ refreshToken: session.refreshToken, appRole: 'bar' }),
    ).rejects.toMatchObject({ status: 403 });
    expect(auth.logout).toHaveBeenCalledWith(session.refreshToken);
  });
});
