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
