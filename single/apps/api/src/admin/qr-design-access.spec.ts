import { describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { QrDesignService } from './qr-design.service.js';
import { AdminController } from './admin.controller.js';
import { ROLES_KEY } from '../auth/roles.decorator.js';
const propertyId = '11111111-1111-4111-8111-111111111111';
function fixture() {
  const property = {
    id: propertyId,
    groupId: null,
    qrCardDesign: 'signature_evergreen',
    qrCardDesignRevision: 0,
  };
  const tx = {
    property: {
      findUnique: vi.fn().mockResolvedValue(property),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  const prisma = {
    property: {
      findUnique: vi.fn().mockResolvedValue(property),
      count: vi.fn().mockResolvedValue(0),
    },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  return { service: new QrDesignService(prisma as unknown as PrismaClient), prisma, tx };
}
describe('QR card design selection belongs to the Hotel Super Admin', () => {
  it('declares the super admin role on the design mutation endpoint', () => {
    expect(Reflect.getMetadata(ROLES_KEY, AdminController.prototype.updateQrDesign)).toEqual([
      'group_admin',
    ]);
  });
  it.each(['property_admin', 'manager', 'waiter', 'front_desk'])(
    'prevents %s design changes before any database write',
    async (role) => {
      const f = fixture();
      await expect(
        f.service.update(
          propertyId,
          { design: 'ivory_editorial', expectedRevision: 0 },
          {
            id: 'staff',
            email: 'staff@example.test',
            name: 'Staff',
            propertyId,
            roles: [{ role, propertyId }],
          },
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(f.prisma.$transaction).not.toHaveBeenCalled();
    },
  );
  it('allows a staff administrator to read the approved design', async () => {
    const f = fixture();
    await expect(
      f.service.read(propertyId, {
        id: 'staff',
        email: 'staff@example.test',
        name: 'Staff',
        propertyId,
        roles: [{ role: 'property_admin', propertyId }],
      }),
    ).resolves.toMatchObject({ activeDesign: 'signature_evergreen', revision: 0 });
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('rejects outlet-scoped and unrelated super admin updates', async () => {
    const f = fixture();
    for (const roles of [
      [{ role: 'group_admin', propertyId, outletId: 'outlet' }],
      [{ role: 'group_admin', propertyId: '22222222-2222-4222-8222-222222222222' }],
    ])
      await expect(
        f.service.update(
          propertyId,
          { design: 'ivory_editorial', expectedRevision: 0 },
          { id: 'owner', email: 'owner@example.test', name: 'Owner', propertyId, roles },
        ),
      ).rejects.toMatchObject({ status: 403 });
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('preserves revision and audit controls for the super admin', async () => {
    const f = fixture();
    await expect(
      f.service.update(
        propertyId,
        { design: 'ivory_editorial', expectedRevision: 0 },
        {
          id: 'owner',
          email: 'owner@example.test',
          name: 'Owner',
          propertyId,
          roles: [{ role: 'group_admin', propertyId }],
        },
      ),
    ).resolves.toEqual({ propertyId, activeDesign: 'ivory_editorial', revision: 1 });
    expect(f.tx.property.updateMany).toHaveBeenCalledWith({
      where: { id: propertyId, qrCardDesignRevision: 0 },
      data: { qrCardDesign: 'ivory_editorial', qrCardDesignRevision: { increment: 1 } },
    });
    expect(f.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'admin.qr.design.updated', actorId: 'owner' }),
      }),
    );
  });
});
