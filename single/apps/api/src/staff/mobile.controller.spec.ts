import { describe, it, expect, vi } from 'vitest';
import { MobileController, MobileAdminController } from './mobile.controller.js';
import { signQrPublicRef } from '../session/qr-token.js';
import { notifyMobile } from '../realtime/mobile-push.js';
const actor = {
  id: 'u',
  propertyId: 'p',
  email: 'test@example.invalid',
  name: 'Test',
  familyId: 'f',
  roles: [{ role: 'waiter', outletId: 'table-outlet', propertyId: 'p' }],
};
const ref = 'x'.repeat(24);
const body = { qrToken: signQrPublicRef(ref, 'test') };
describe('unified mobile', () => {
  it('only resolves a signed card at an active assisted outlet', async () => {
    const findFirst = vi.fn().mockResolvedValue({
      outletId: 'table-outlet',
      tableId: '4',
      table: { outletId: 'table-outlet' },
    });
    const app = new MobileController(
      { qrToken: { findFirst } } as never,
      { get: () => 'test' } as never,
    );
    await expect(app.scan(actor, { qrToken: 'untrusted' })).rejects.toMatchObject({ status: 404 });
    expect(findFirst).not.toHaveBeenCalled();
    await expect(app.scan(actor, body)).resolves.toEqual({
      outletId: 'table-outlet',
      destination: 'table/4',
    });
    expect(findFirst.mock.calls[0]![0].where).toEqual({
      status: 'active',
      revokedAt: null,
      publicRef: ref,
      outlet: {
        OR: [{ id: 'table-outlet', propertyId: 'p' }],
        status: 'active',
        isAcceptingOrders: true,
      },
    });
    findFirst.mockResolvedValue({
      outletId: 'table-outlet',
      roomId: 'x',
      room: { propertyId: 'other' },
      outlet: { propertyId: 'p' },
    });
    await expect(app.scan(actor, body)).rejects.toMatchObject({ status: 404 });
  });
  it('requires an authenticated family and updates its root only', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const app = new MobileController(
      {
        $queryRaw: async () => [],
        staffRefreshSession: {
          updateMany,
          findUniqueOrThrow: () => ({ mobilePushToken: 'fcm:private' }),
        },
      } as never,
      {} as never,
    );
    const device = { platform: 'ios' as const, version: '1.0.0' };
    await expect(app.register({ ...actor, familyId: undefined }, device)).rejects.toMatchObject({
      status: 403,
    });
    await expect(app.register(actor, device)).resolves.toEqual({ notifications: false });
    expect(updateMany.mock.calls[0]![0].where).toEqual({
      id: 'f',
      userId: 'u',
      revokedAt: null,
      mobileDeviceId: { not: null },
      mobilePlatform: device.platform,
    });
  });
  it('limits owner actions to their property and requires step up', async () => {
    const owner = { ...actor, roles: [{ role: 'group_admin', propertyId: 'p' }] };
    const db = {
      property: { findMany: async () => [{ groupId: null }] },
      staffRefreshSession: { findMany: async () => [{ id: 'f', mobilePushToken: 'fcm:private' }] },
    };
    const app = new MobileAdminController(
      db as never,
      { verifyStepUp: () => false } as never,
      {} as never,
    );
    await expect(app.list(actor, 'p')).rejects.toMatchObject({ status: 403 });
    await expect(app.list(owner, 'other')).rejects.toMatchObject({ status: 403 });
    await expect(app.list(owner, 'p')).resolves.toEqual([{ id: 'f', notifications: true }]);
    await expect(app.revoke(owner, 'p', 'f')).rejects.toMatchObject({ status: 403 });
  });
  it('limits push to active sessions in the event outlet and omits guest details', async () => {
    const findMany = vi
      .fn()
      .mockResolvedValue([{ mobilePushToken: 'fcm:private' }, { mobilePushToken: 'fcm:private' }]);
    const db = {
      outlet: { findUnique: async () => ({ propertyId: 'p' }) },
      staffRefreshSession: { findMany },
    };
    const send = vi.fn().mockResolvedValue('accepted');
    await notifyMobile(db as never, 'table-outlet', 'ready', undefined, { send });
    const where = findMany.mock.calls[0]![0].where;
    expect(where.revokedAt).toBeNull();
    expect(where.idleUntil.gt).toBeInstanceOf(Date);
    const scope = where.user.roleAssignments.some;
    expect(scope.propertyId).toBe('p');
    expect(scope.OR[1]).toEqual({
      outletId: 'table-outlet',
      role: { in: ['runner', 'waiter', 'manager'] },
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('private', { event: 'ready', outletId: 'table-outlet' });
  });
});

it('ends only the selected mobile family and audits a verified owner action', async () => {
  const owner = { ...actor, roles: [{ role: 'group_admin', propertyId: 'p' }] };
  const updateMany = vi.fn().mockResolvedValue({ count: 2 });
  const create = vi.fn();
  const disconnectMobile = vi.fn();
  const findFirst = vi.fn().mockResolvedValue({ userId: 'staff' });
  const db = {
    property: { findMany: async () => [{ groupId: null }] },
    $transaction: (fn: (tx: unknown) => Promise<void>) =>
      fn({ staffRefreshSession: { findFirst, updateMany }, auditLog: { create } }),
  };
  const app = new MobileAdminController(
    db as never,
    { verifyStepUp: () => true } as never,
    { disconnectMobile } as never,
  );
  await expect(app.revoke(owner, 'p', 'family', 'verified')).resolves.toEqual({ revoked: true });
  expect(findFirst.mock.calls[0]![0].where).toMatchObject({
    user: { propertyId: 'p' },
    id: 'family',
    familyId: 'family',
    revokedAt: null,
    mobilePlatform: { not: null },
  });
  expect(updateMany).toHaveBeenCalledWith({
    where: { userId: 'staff', familyId: 'family', revokedAt: null },
    data: { revokedAt: expect.any(Date), mobilePushToken: null },
  });
  expect(create.mock.calls[0]![0].data).toMatchObject({
    actorId: 'u',
    propertyId: 'p',
    action: 'staff.mobile.revoke',
    targetId: 'staff',
  });
  expect(disconnectMobile).toHaveBeenCalledWith('family');
});
it('limits bar alerts to orders with a bar line', async () => {
  const findMany = vi.fn().mockResolvedValue([]);
  const findFirst = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'b' });
  const db = {
    outlet: { findUnique: async () => ({ propertyId: 'p' }) },
    order: { findFirst },
    staffRefreshSession: { findMany },
  };
  await notifyMobile(db as never, 'outlet', 'placed', 'a', { send: vi.fn() });
  await notifyMobile(db as never, 'outlet', 'placed', 'b', { send: vi.fn() });
  expect(findFirst.mock.calls[1]![0].where).toMatchObject({
    id: 'b',
    outletId: 'outlet',
    items: { some: { outletMenuItem: { kitchenStation: 'bar' } } },
  });
  const roles = (i: number) =>
    findMany.mock.calls[i]![0].where.user.roleAssignments.some.OR[1].role.in;
  expect(roles(0)).not.toContain('bar');
  expect(roles(1)).toContain('bar');
});

it('only escalates to supervisors with the relevant outlet assignment', async () => {
  const findMany = vi.fn().mockResolvedValue([]);
  const db = {
    outlet: { findUnique: async () => ({ propertyId: 'hotel' }) },
    staffRefreshSession: { findMany },
  };
  await notifyMobile(db as never, 'restaurant', 'placed', undefined, { send: vi.fn() }, true);
  expect(findMany.mock.calls[0]![0].where.user.roleAssignments.some).toEqual({
    propertyId: 'hotel',
    OR: [
      { outletId: null, role: { in: ['manager', 'property_admin', 'group_admin'] } },
      { outletId: 'restaurant', role: { in: ['manager', 'property_admin'] } },
    ],
  });
});
