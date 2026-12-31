import { ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import { auditExport } from './export-audit.js';

const actor = { id: 'staff', propertyId: 'home', roles: [{ propertyId: 'home' }] };
it.each(['lodging.report.export', 'guest.export', 'guest.release', 'pilot.export'] as const)(
  'keeps the refusal and records only approved metadata for %s',
  async (action) => {
    const create = vi.fn();
    const db = { auditLog: { create } } as unknown as PrismaClient;
    const denied = new ForbiddenException('Sensitive fixture details');
    await expect(
      auditExport(db, actor, 'outside', action, async () => {
        throw denied;
      }),
    ).rejects.toBe(denied);
    expect(create).toHaveBeenCalledExactlyOnceWith({
      data: {
        actorId: 'staff',
        actorType: 'staff',
        propertyId: 'home',
        targetId: 'outside',
        action: action + '.denied',
        targetType: 'RestrictedExport',
        reason: 'Access denied',
      },
    });
  },
);
it('does not duplicate success logs or classify unrelated failures as denials', async () => {
  const create = vi.fn();
  const db = { auditLog: { create } } as unknown as PrismaClient;
  expect(await auditExport(db, actor, 'home', 'pilot.export', async () => 1)).toBe(1);
  await expect(
    auditExport(db, actor, 'home', null, async () => {
      throw new ForbiddenException();
    }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    auditExport(db, actor, 'home', 'guest.export', async () => {
      throw Error('offline');
    }),
  ).rejects.toThrow('offline');
  expect(create).not.toHaveBeenCalled();
});
