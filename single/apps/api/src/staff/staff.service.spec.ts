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
    outlet: { findUnique: vi.fn() },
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
});
