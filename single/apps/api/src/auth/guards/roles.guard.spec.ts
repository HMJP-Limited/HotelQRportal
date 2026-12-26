import type { ExecutionContext } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { RolesGuard } from './roles.guard.js';

function context(request: Record<string, unknown>) {
  return {
    getHandler: () => vi.fn(),
    getClass: () => class TestController {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function reflector(requiredRole = 'manager') {
  return {
    getAllAndOverride: vi.fn().mockReturnValueOnce(false).mockReturnValueOnce([requiredRole]),
  } as unknown as Reflector;
}

describe('RolesGuard outlet scope', () => {
  it.each([
    ['dining', true],
    ['pool', false],
  ])('uses the service outlet for a room tender from %s', async (outletId, permitted) => {
    const db = {
      outlet: { findUnique: vi.fn().mockResolvedValue({ id: 'dining', propertyId: 'hotel' }) },
    } as unknown as PrismaClient;
    const guard = new RolesGuard(reflector('cashier'), db);
    const result = guard.canActivate(
      context({
        routeOptions: { url: '/api/v1/staff/outlets/:outletId/checks/:id/rounds/:orderId/pay' },
        params: { outletId: 'dining', id: 'check', orderId: 'round' },
        body: { roomId: 'room' },
        user: {
          id: 'server',
          roles: [
            { role: 'cashier', propertyId: 'hotel', outletId },
            { role: 'waiter', propertyId: 'hotel', outletId: 'dining' },
            { role: 'group_admin', propertyId: 'hotel' },
          ],
        },
      }),
    );
    if (permitted) await expect(result).resolves.toBe(true);
    else await expect(result).rejects.toThrow();
  });

  it('treats the hotel group administrator as the scoped staff super admin', async () => {
    const guard = new RolesGuard(reflector('kitchen'), {} as PrismaClient);
    await expect(
      guard.canActivate(
        context({
          routeOptions: { url: '/api/v1/staff/property/:id/analytics' },
          params: { id: 'property-a' },
          query: {},
          body: {},
          user: {
            id: 'super-admin-a',
            roles: [{ role: 'group_admin', propertyId: 'property-a' }],
          },
        }),
      ),
    ).resolves.toBe(true);
  });

  it('does not elevate an outlet-scoped assignment onto a property-wide route', async () => {
    const guard = new RolesGuard(reflector(), {} as PrismaClient);
    await expect(
      guard.canActivate(
        context({
          routeOptions: { url: '/api/v1/staff/property/:id/analytics' },
          params: { id: 'property-a' },
          query: {},
          body: {},
          user: {
            id: 'manager-a',
            roles: [{ role: 'manager', propertyId: 'property-a', outletId: 'outlet-a' }],
          },
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('keeps group admins inside the group anchored by their assignment', async () => {
    const prisma = {
      property: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'property-a', groupId: 'group-a' },
          { id: 'property-b', groupId: 'group-b' },
        ]),
      },
    } as unknown as PrismaClient;
    const guard = new RolesGuard(reflector('group_admin'), prisma);
    await expect(
      guard.canActivate(
        context({
          routeOptions: { url: '/api/v1/admin/properties/:id' },
          params: { id: 'property-b' },
          query: {},
          body: {},
          user: {
            id: 'admin-a',
            roles: [{ role: 'group_admin', propertyId: 'property-a' }],
          },
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('allows group admins onto another property in the same group', async () => {
    const prisma = {
      property: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'property-a', groupId: 'group-a' },
          { id: 'property-b', groupId: 'group-a' },
        ]),
      },
    } as unknown as PrismaClient;
    const guard = new RolesGuard(reflector('group_admin'), prisma);
    await expect(
      guard.canActivate(
        context({
          routeOptions: { url: '/api/v1/admin/properties/:id' },
          params: { id: 'property-b' },
          query: {},
          body: {},
          user: {
            id: 'admin-a',
            roles: [{ role: 'group_admin', propertyId: 'property-a' }],
          },
        }),
      ),
    ).resolves.toBe(true);
  });

  it.each(['query', 'body'])(
    'does not let %s filters change a guest-design route’s property scope',
    async (source) => {
      const guard = new RolesGuard(reflector('property_admin'), {} as PrismaClient);
      await expect(
        guard.canActivate(
          context({
            routeOptions: { url: '/api/v1/admin/properties/:id/guest-experience' },
            params: { id: 'property-b' },
            [source]: { propertyId: 'property-a' },
            user: { id: 'admin-a', roles: [{ role: 'property_admin', propertyId: 'property-a' }] },
          }),
        ),
      ).rejects.toMatchObject({ status: 403 });
    },
  );

  it('does not grant managers guest-design write permission', async () => {
    const guard = new RolesGuard(reflector('property_admin'), {} as PrismaClient);
    await expect(
      guard.canActivate(
        context({
          routeOptions: { url: '/api/v1/admin/properties/:id/guest-experience' },
          params: { id: 'property-a' },
          user: { id: 'manager-a', roles: [{ role: 'manager', propertyId: 'property-a' }] },
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('allows an outlet-scoped assignment only for its resolved outlet', async () => {
    const prisma = {
      outlet: {
        findUnique: vi.fn().mockResolvedValue({ id: 'outlet-a', propertyId: 'property-a' }),
      },
    } as unknown as PrismaClient;
    const guard = new RolesGuard(reflector(), prisma);
    await expect(
      guard.canActivate(
        context({
          routeOptions: { url: '/api/v1/staff/outlet/:id/shift-report' },
          params: { id: 'outlet-a' },
          query: {},
          body: {},
          user: {
            id: 'manager-a',
            roles: [{ role: 'manager', propertyId: 'property-a', outletId: 'outlet-a' }],
          },
        }),
      ),
    ).resolves.toBe(true);
  });
});

describe('unassigned staff invitation scope', () => {
  it('checks the property without a fictitious outlet and still rejects non-owners', async () => {
    const lookup = vi.fn().mockResolvedValue(null);
    const db = { outlet: { findUnique: lookup } } as unknown as PrismaClient;
    const check = (role: string, url = '/api/v1/admin/staff/invitations') =>
      new RolesGuard(reflector('group_admin'), db).canActivate(
        context({
          method: 'POST',
          routeOptions: { url },
          body: { propertyId: 'property', outletId: 'unassigned' },
          query: { createOnly: 'true' },
          user: { roles: [{ role, propertyId: 'property' }] },
        }),
      );
    await expect(check('group_admin')).resolves.toBe(true);
    await expect(check('cashier')).rejects.toThrow();
    expect(lookup).not.toHaveBeenCalled();
    await expect(check('group_admin', '/api/v1/admin/users/user/roles')).rejects.toThrow();
    expect(lookup).toHaveBeenCalledOnce();
  });
});

it('requires an unrestricted MFA owner for cashier privileges without a cashier assignment', async () => {
  const check = (mfaAt?: number, outletId?: string, lockedStation?: string) =>
    new RolesGuard(reflector('cashier'), {} as PrismaClient).canActivate(
      context({
        routeOptions: { url: '/api/v1/staff/property/:id/analytics' },
        params: { id: 'property-a' },
        query: {},
        body: {},
        user: {
          id: 'a',
          mfaAt,
          lockedStation,
          roles: [{ role: 'group_admin', propertyId: 'property-a', outletId }],
        },
      }),
    );
  await expect(check(Date.now())).resolves.toBe(true);
  await expect(check()).rejects.toMatchObject({ status: 403 });
  await expect(check(Date.now(), 'bar')).rejects.toMatchObject({ status: 403 });
  await expect(check(Date.now(), undefined, 'kitchen')).rejects.toMatchObject({ status: 403 });
});
