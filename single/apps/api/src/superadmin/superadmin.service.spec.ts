import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { SuperAdminService } from './superadmin.service.js';

const actor = {
  id: 'owner-1',
  email: 'owner@example.invalid',
  roles: [{ role: 'group_admin', propertyId: 'property-1', outletId: null }],
};

function prismaMock() {
  const property = {
    id: 'property-1',
    name: 'Owner Hotel',
    groupId: 'group-1',
    baseCurrency: 'NGN',
    timeZone: 'Africa/Lagos',
    locale: 'en-NG',
    status: 'active',
    _count: { rooms: 20, menuItems: 8, users: 5 },
    outlets: [],
  };
  return {
    property: {
      findMany: vi
        .fn()
        .mockResolvedValueOnce([{ groupId: 'group-1' }])
        .mockResolvedValueOnce([property]),
    },
    order: {
      findMany: vi
        .fn()
        .mockResolvedValueOnce([
          {
            id: 'order-1',
            placedAt: new Date(Date.now() - 30 * 60_000),
            outlet: { leadTimeMinutes: 30 },
          },
        ])
        .mockResolvedValueOnce([{ totalMinor: 125_000, currency: 'NGN' }])
        .mockResolvedValueOnce([]),
    },
    serviceRequest: { count: vi.fn().mockResolvedValue(2) },
    user: { findMany: vi.fn().mockResolvedValue([{ id: 'staff-1' }, { id: 'staff-2' }]) },
    managerActionRequest: { count: vi.fn().mockResolvedValue(1) },
    businessDay: { count: vi.fn().mockResolvedValue(1) },
    auditLog: { findMany: vi.fn().mockResolvedValue([]) },
    printJob: { count: vi.fn().mockResolvedValue(1) },
    firsInvoiceRecord: { count: vi.fn().mockResolvedValue(0) },
  };
}

describe('SuperAdminService', () => {
  it('builds one hotel-wide owner view without a tenant selector', async () => {
    const prisma = prismaMock();
    const service = new SuperAdminService(
      prisma as never,
      new ConfigService({ staff: { publicOrigin: 'https://staff.example.invalid' } }),
    );

    const result = await service.overview(actor as never);

    expect(result.scope).toEqual({ mode: 'single_hotel', properties: 1 });
    expect(result.navigation).toEqual({ staffPortalOrigin: 'https://staff.example.invalid' });
    expect(result.metrics).toMatchObject({
      activeOrders: 1,
      atRiskOrders: 1,
      completedOrders24h: 1,
      revenue24h: [{ currency: 'NGN', amountMinor: 125_000 }],
      openServiceRequests: 2,
      activeStaff: 2,
      pendingManagerActions: 1,
      failedPrintJobs: 1,
    });
    expect(prisma.property.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { OR: [{ id: { in: ['property-1'] } }, { groupId: { in: ['group-1'] } }] },
      }),
    );
  });

  it('refuses a normal staff identity before reading hotel properties', async () => {
    const prisma = prismaMock();
    const service = new SuperAdminService(prisma as never, new ConfigService({}));

    await expect(
      service.overview({
        ...actor,
        roles: [{ role: 'manager', propertyId: 'property-1', outletId: null }],
      } as never),
    ).rejects.toMatchObject({ status: 403 });
    expect(prisma.property.findMany).not.toHaveBeenCalled();
  });
});
