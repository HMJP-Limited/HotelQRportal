import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { PaymentService } from '../payment/payment.service.js';
import type { PspAdapter } from '../payment/psp.adapters.js';
import { PmsService } from '../pms/pms.service.js';
import type { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { ManagerService } from './manager.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const config = new ConfigService({
  nodeEnv: 'test',
  managerApprovalThresholdMinor: 5_000,
  pms: { adapter: 'local_ledger' },
  hotel: { guestOrigin: 'https://integration.invalid' },
});
const fakePsp: PspAdapter = {
  provider: 'paystack',
  async createIntent() {
    throw new Error('Not used');
  },
  async verifyPayment() {
    throw new Error('Not used');
  },
  async refund() {
    return { status: 'refunded', providerRefundId: 'manager-integration-refund' };
  },
  verifyWebhook() {
    return false;
  },
  parseWebhook() {
    throw new Error('Not used');
  },
};
const realtime = {
  emitOrderStatus: vi.fn(),
  emitOrderCancelled: vi.fn(),
} as unknown as RealtimeGateway;
const managerService = new ManagerService(
  prisma,
  new AuditService(prisma),
  new PaymentService(prisma, config, fakePsp),
  new PmsService(prisma, config),
  realtime,
  config,
);

let propertyId: string;
let outletId: string;
let menuItemId: string;
let outletMenuItemId: string;
let lowOrderId: string;
let highOrderId: string;
let activeOrderId: string;

const manager: StaffUserData = {
  id: `manager-${marker}`,
  email: `manager-${marker}@integration.invalid`,
  name: 'Integration manager',
  propertyId: null,
  roles: [],
};
const admin: StaffUserData = {
  id: `admin-${marker}`,
  email: `admin-${marker}@integration.invalid`,
  name: 'Integration property admin',
  propertyId: null,
  roles: [],
};

describe('M-4 manager dual control, live board, and shift analytics', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({
      data: { name: `M4 Manager Hotel ${marker}`, timeZone: 'Africa/Lagos' },
    });
    propertyId = property.id;
    manager.roles = [{ role: 'manager', propertyId }];
    admin.roles = [{ role: 'property_admin', propertyId }];
    const outlet = await prisma.outlet.create({
      data: {
        propertyId,
        nameI18n: { en: 'Manager Integration Outlet' },
        type: 'restaurant',
        leadTimeMinutes: 15,
      },
    });
    outletId = outlet.id;
    const item = await prisma.menuItem.create({
      data: {
        propertyId,
        sku: `MANAGER-${marker}`,
        baseNameI18n: { en: 'Manager test meal' },
        baseDescI18n: { en: 'Manager integration fixture' },
        allergenTags: [],
        dietaryTags: [],
      },
    });
    menuItemId = item.id;
    const binding = await prisma.outletMenuItem.create({
      data: { outletId, menuItemId, priceMinor: 6_000, availabilityWindows: ['all_day'] },
    });
    outletMenuItemId = binding.id;

    const [low, high, active] = await Promise.all([
      createOrder('M4-LOW', 4_000, 'placed', false),
      createOrder('M4-HIGH', 6_000, 'delivered', false),
      createOrder('M4-ACTIVE', 2_000, 'placed', false),
      createOrder('M4-SYNTHETIC', 2_000, 'placed', true),
    ]);
    lowOrderId = low.id;
    highOrderId = high.id;
    activeOrderId = active.id;
  });

  it('executes an authorized action once and atomically advances the order ledger', async () => {
    const key = `low-${marker}`;
    const completed = await managerService.requestAction(
      lowOrderId,
      { action: 'void', reason: 'Guest cancelled before preparation' },
      key,
      manager,
    );
    const replay = await managerService.requestAction(
      lowOrderId,
      { action: 'void', reason: 'Guest cancelled before preparation' },
      key,
      manager,
    );
    expect(completed.status).toBe('completed');
    expect(replay.id).toBe(completed.id);
    expect(replay.status).toBe('completed');

    const [order, events, audits] = await Promise.all([
      prisma.order.findUniqueOrThrow({ where: { id: lowOrderId } }),
      prisma.orderEvent.findMany({ where: { orderId: lowOrderId }, orderBy: { revision: 'asc' } }),
      prisma.auditLog.findMany({
        where: { propertyId, targetId: { in: [lowOrderId, completed.id] } },
      }),
    ]);
    expect(order).toMatchObject({ status: 'voided', revision: 2 });
    expect(events).toMatchObject([
      { fromStatus: null, toStatus: 'placed', revision: 1 },
      { fromStatus: 'placed', toStatus: 'voided', revision: 2 },
    ]);
    expect(audits.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['manager_action.requested', 'manager_action.void.completed']),
    );
  });

  it('requires an independent property administrator above the authority threshold', async () => {
    const pending = await managerService.requestAction(
      highOrderId,
      { action: 'comp', reason: 'Service recovery approved for late delivery' },
      `high-${marker}`,
      manager,
    );
    expect(pending.status).toBe('pending');
    await expect(
      managerService.approve(pending.id, 'Self approval attempt', manager),
    ).rejects.toMatchObject({
      status: 403,
    });

    const completed = await managerService.approve(pending.id, 'Approved service recovery', admin);
    expect(completed.status).toBe('completed');
    await expect(
      prisma.order.findUniqueOrThrow({ where: { id: highOrderId } }),
    ).resolves.toMatchObject({
      status: 'completed_with_comp',
      revision: 2,
    });
  });

  it('excludes synthetic traffic and reports operational SLAs and local-day metrics', async () => {
    const board = await managerService.getLiveBoard(propertyId);
    expect(board.totalInFlight).toBe(1);
    expect(board.activeOrders[0]).toMatchObject({ id: activeOrderId, sla: 'on_track' });

    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const report = await managerService.getShiftReport(outletId, date);
    expect(report).toMatchObject({
      timeZone: 'Africa/Lagos',
      totalOrders: 3,
      completedOrders: 1,
      voidedOrders: 1,
      compedOrders: 1,
      grossRevenueMinor: 6_000,
    });
    expect(report.topItems[0]).toMatchObject({ name: 'Manager test meal', quantity: 3 });
  });

  afterAll(async () => {
    if (propertyId) {
      await prisma.auditLog.deleteMany({ where: { propertyId } });
      await prisma.managerActionRequest.deleteMany({ where: { propertyId } });
      await prisma.orderEvent.deleteMany({ where: { order: { propertyId } } });
      await prisma.orderItem.deleteMany({ where: { order: { propertyId } } });
      await prisma.payment.deleteMany({ where: { order: { propertyId } } });
      await prisma.order.deleteMany({ where: { propertyId } });
      await prisma.outletMenuItem.deleteMany({ where: { outletId } });
      await prisma.menuItem.deleteMany({ where: { id: menuItemId } });
      await prisma.outlet.deleteMany({ where: { id: outletId } });
      await prisma.property.deleteMany({ where: { id: propertyId } });
    }
    await prisma.$disconnect();
  });
});

async function createOrder(
  number: string,
  totalMinor: number,
  status: string,
  isSynthetic: boolean,
) {
  return prisma.order.create({
    data: {
      propertyId,
      outletId,
      number: `${number}-${marker}`,
      status,
      isSynthetic,
      subtotalMinor: totalMinor,
      taxMinor: 0,
      serviceChargeMinor: 0,
      totalMinor,
      paymentMethod: 'cash_on_delivery',
      deliveredAt: status === 'delivered' ? new Date() : null,
      items: {
        create: {
          outletMenuItemId,
          menuItemSnapshot: { name: 'Manager test meal' },
          quantity: 1,
          unitPriceMinor: totalMinor,
          linePriceMinor: totalMinor,
        },
      },
      events: {
        create: { fromStatus: null, toStatus: status, actorType: 'system', revision: 1 },
      },
    },
  });
}
