import { ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { StaffService } from './staff.service.js';

describe('StaffService preparation-station authorization', () => {
  const barOperator: StaffUserData = {
    id: 'bar-operator',
    email: 'bar@example.test',
    name: 'Bar operator',
    propertyId: 'property-1',
    roles: [{ role: 'bar', propertyId: 'property-1', outletId: 'outlet-1' }],
  };
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    outlet: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
    order: { findMany: vi.fn(), update: vi.fn() },
    orderItem: { findFirst: vi.fn(), update: vi.fn() },
  };
  const service = new StaffService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => vi.clearAllMocks());

  it('limits kitchen routing to authorised stations without exposing printer names', async () => {
    const { defaults } = await import('../printer/routes.js');
    const id = '11111111-1111-4111-8111-111111111111';
    prisma.outlet.findUniqueOrThrow.mockResolvedValue({
      propertyId: 'property-1',
      printRoutes: {
        ...defaults,
        kitchens: [{ id, name: 'Mixed', stations: ['bar', 'hot'], printer: 'private' }],
      },
    });
    expect(await service.kitchens('outlet-1', barOperator)).toEqual([
      { id, name: 'Mixed', stations: ['bar'] },
    ]);
    await expect(service.kitchens('other', barOperator)).rejects.toThrow(ForbiddenException);
  });

  it('returns only bar tickets and bar items to a bar operator', async () => {
    prisma.outlet.findUnique.mockResolvedValue({ propertyId: 'property-1' });
    prisma.order.findMany.mockResolvedValue([]);

    await service.getKdsTickets('outlet-1', barOperator);

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          items: { some: { outletMenuItem: { kitchenStation: 'bar' } } },
        }),
        include: expect.objectContaining({
          items: expect.objectContaining({
            where: { outletMenuItem: { kitchenStation: 'bar' } },
          }),
        }),
      }),
    );
  });

  it('rejects a bar operator changing a kitchen item', async () => {
    prisma.orderItem.findFirst.mockResolvedValue({
      id: 'item-1',
      status: 'pending',
      order: { propertyId: 'property-1', outletId: 'outlet-1', status: 'placed' },
      outletMenuItem: { kitchenStation: 'kitchen' },
    });

    await expect(
      service.updateItemStatus('order-1', 'item-1', 'preparing', barOperator),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.orderItem.update).not.toHaveBeenCalled();
  });
  it('hides operational allergen tags and chat availability while retaining the original order snapshot', async () => {
    const original = {
      id: 'ticket',
      items: [
        {
          id: 'line',
          menuItemSnapshot: {
            name: 'Rice',
            allergenTags: ['milk'],
            allergenAcknowledgements: ['milk'],
          },
        },
      ],
    };
    prisma.outlet.findUnique.mockResolvedValue({
      propertyId: 'property-1',
      property: { allergensEnabled: false },
    });
    prisma.order.findMany.mockResolvedValue([original]);
    const off = await service.getKdsTickets('outlet-1', barOperator);
    expect(off[0]).toMatchObject({
      allergensEnabled: false,
      items: [{ menuItemSnapshot: { allergenTags: [], allergenAcknowledgements: [] } }],
    });
    expect(original.items[0].menuItemSnapshot.allergenTags).toEqual(['milk']);
    prisma.outlet.findUnique.mockResolvedValue({
      propertyId: 'property-1',
      property: { allergensEnabled: true },
    });
    expect(
      (await service.getKdsTickets('outlet-1', barOperator))[0].items[0].menuItemSnapshot,
    ).toMatchObject({ allergenTags: ['milk'] });
  });
});
