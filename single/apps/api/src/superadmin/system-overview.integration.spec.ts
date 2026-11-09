import { createHash, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SystemOverviewSchema } from '@hotelqr/contracts';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { SuperAdminService } from './superadmin.service.js';

const setup = new PrismaClient(),
  db = new TenantPrismaClient();
const service = new SuperAdminService(
  db,
  new ConfigService({ staff: { publicOrigin: 'https://staff.example.test' } }),
);
const marker = randomUUID();
const now = new Date(),
  ago = (hours: number) => new Date(now.getTime() - hours * 3600000);
let properties: string[], outlets: string[], actor: Parameters<SuperAdminService['overview']>[0];
const read = (period: '24h' | '7d' | '30d' = '24h') =>
  runWithTenantScope(properties.slice(0, 2), () => service.overview(actor, period));

describe.sequential('system overview real aggregates and tenant boundaries', () => {
  beforeAll(async () => {
    if (!new URL(process.env.DATABASE_URL!).pathname.match(/_tests?$/))
      throw new Error('Disposable test database required');
    const groupId = randomUUID();
    const rows = await Promise.all(
      [0, 1, 2].map((i) =>
        setup.property.create({
          data: { name: `Overview ${marker} ${i}`, groupId: i === 2 ? randomUUID() : groupId },
        }),
      ),
    );
    properties = rows.map((p) => p.id);
    outlets = (
      await Promise.all(
        properties.map((propertyId) =>
          setup.outlet.create({
            data: {
              propertyId,
              type: 'restaurant',
              nameI18n: { en: 'Restaurant' },
              leadTimeMinutes: 10,
            },
          }),
        ),
      )
    ).map((o) => o.id);
    const user = await setup.user.create({
      data: {
        name: 'Overview staff',
        email: `${marker}@example.test`,
        propertyId: properties[0],
        lastAuthenticatedAt: ago(1),
        mfaSecret: 'not-returned',
        roleAssignments: {
          create: properties.slice(0, 2).map((propertyId) => ({ propertyId, role: 'group_admin' })),
        },
      },
    });
    actor = {
      id: user.id,
      email: user.email,
      propertyId: properties[0],
      roles: [
        { role: 'group_admin', propertyId: properties[0] },
        { role: 'waiter', propertyId: properties[2] },
      ],
    };
    async function order(
      i: number,
      hours: number,
      status = 'placed',
      currency = 'NGN',
      synthetic = false,
    ) {
      return setup.order.create({
        data: {
          number: `${marker}-${randomUUID()}`,
          propertyId: properties[i],
          outletId: outlets[i],
          status,
          currency,
          isSynthetic: synthetic,
          placedAt: ago(hours),
          deliveredAt: ['delivered', 'completed'].includes(status)
            ? ago(Math.max(0.5, hours - 1))
            : null,
          subtotalMinor: 12345,
          taxMinor: 0,
          serviceChargeMinor: 0,
          totalMinor: 12345,
          paymentMethod: 'card',
        },
      });
    }
    const current = await order(0, 1),
      delivered = await order(1, 2, 'completed', 'USD'),
      old = await order(0, 48),
      week = await order(1, 100, 'delivered'),
      synthetic = await order(0, 1, 'completed', 'NGN', true),
      foreign = await order(2, 1);
    await order(0, 1000);
    await order(0, 800, 'completed');
    for (const o of [current, delivered, synthetic, foreign])
      await setup.payment.create({
        data: {
          orderId: o.id,
          method: 'card',
          provider: 'paystack',
          currency: o.currency,
          amountMinor: 12345,
          capturedAt: ago(0.5),
          status: o === delivered ? 'refunded' : 'captured',
          refundedAmountMinor: o === delivered ? 12345 : 0,
          idempotencyKey: randomUUID(),
        },
      });
    await setup.payment.create({
      data: {
        orderId: old.id,
        method: 'card',
        provider: 'paystack',
        amountMinor: 12345,
        capturedAt: ago(100),
        status: 'captured',
        idempotencyKey: randomUUID(),
      },
    });
    await setup.pmsPosting.create({
      data: {
        orderId: current.id,
        pmsVendor: 'local_ledger',
        pmsFolioRef: 'test',
        idempotencyKey: randomUUID(),
        status: 'dlq',
        amountMinor: 12345,
      },
    });
    await setup.printJob.create({
      data: {
        propertyId: properties[0],
        outletId: outlets[0],
        orderId: synthetic.id,
        status: 'dlq',
        provider: 'epson_escpos',
        endpoint: 'tcp://printer:9100',
        payload: Buffer.from('test'),
        payloadHash: createHash('sha256').update('test').digest('hex'),
      },
    });
    await setup.printJob.create({
      data: {
        propertyId: properties[0],
        outletId: outlets[0],
        orderId: current.id,
        status: 'printing',
        provider: 'epson_escpos',
        endpoint: 'tcp://printer:9100',
        payload: Buffer.from('test'),
        payloadHash: createHash('sha256').update('test').digest('hex'),
      },
    });
    const item = await setup.menuItem.create({
      data: {
        propertyId: properties[0],
        sku: marker,
        baseNameI18n: { en: 'Tracked dish' },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
        basePriceMinor: 100,
        stockTracked: true,
        reviewRequired: true,
      },
    });
    await setup.stockBalance.create({
      data: { propertyId: properties[0], menuItemId: item.id, onHand: 2, reserved: 2 },
    });
    await setup.stockBalance.create({
      data: {
        propertyId: properties[0],
        menuItemId: item.id,
        locationKey: 'store',
        onHand: 10,
        reserved: 2,
      },
    });
    await setup.qrToken.create({
      data: { outletId: outlets[1], publicRef: marker, tokenHash: randomUUID() },
    });
    for (const i of [0, 2])
      await setup.guestSession.create({
        data: { outletId: outlets[i], qrToken: marker, signedTokenHash: randomUUID() },
      });
    await setup.staffShift.createMany({
      data: [0, 1].map((i) => ({
        propertyId: properties[i],
        outletId: outlets[i],
        userId: user.id,
        role: 'manager',
        startsAt: ago(2),
        endsAt: new Date(now.getTime() + 3600000),
        createdBy: user.id,
      })),
    });
    const category = await setup.expenseCategory.create({
      data: { propertyId: properties[1], code: marker, name: 'Test expense' },
    });
    await setup.expense.create({
      data: {
        propertyId: properties[1],
        categoryId: category.id,
        incurredOn: new Date(now.toISOString().slice(0, 10)),
        amountMinor: 789,
        currency: 'USD',
        paymentMethod: 'cash',
        remarks: 'Test',
        status: 'approved',
        createdBy: user.id,
      },
    });
    await setup.propertyIntegrationConfig.create({
      data: { propertyId: properties[0], pspCredentialsRef: 'never-expose-secret' },
    });
    expect(week).toBeDefined();
  });
  afterAll(async () => {
    await db.$disconnect();
    await setup.$disconnect();
  });
  it('includes every owned property but never a foreign hotel assigned only through an ordinary role', async () => {
    const result = await read();
    expect(result.properties.map((p) => p.id).sort()).toEqual(properties.slice(0, 2).sort());
    expect(result.system.coverage).toMatchObject({
      properties: 2,
      outlets: 2,
      guestSessions15m: 1,
      activeQrCards: 1,
    });
    expect(result.system.people).toMatchObject({
      active: 1,
      onShift: 1,
      signedIn24h: 1,
      mfaEnabled: 1,
    });
    expect(JSON.stringify(result)).not.toContain('never-expose');
    expect(JSON.stringify(result)).not.toContain('not-returned');
    expect(SystemOverviewSchema.safeParse(result.system).success).toBe(true);
  });
  it('separates current orders from old backlog and excludes synthetic orders and their jobs', async () => {
    const { system } = await read();
    expect(system.orders).toMatchObject({
      placed: 2,
      completed: 1,
      currentOpen: 1,
      olderOpen: 2,
      atRiskCurrent: 1,
    });
    expect(system.orders.trend.reduce((n, b) => n + b.count, 0)).toBe(2);
    expect(system.queues.printing).toEqual({ pending: 1, failed: 0 });
    expect(system.queues.roomCharges.failed).toBe(1);
    expect(system.outlets.reduce((n, o) => n + o.currentOpen, 0)).toBe(1);
    expect(system.outlets.reduce((n, o) => n + o.olderOpen, 0)).toBe(2);
  });
  it('keeps currencies distinct and counts captures before refunds separately from completed order value', async () => {
    const { system } = await read();
    expect(system.finance.currencies).toEqual([
      {
        currency: 'NGN',
        completedOrderValueMinor: '0',
        capturedPaymentsMinor: '12345',
        approvedExpensesMinor: '0',
      },
      {
        currency: 'USD',
        completedOrderValueMinor: '12345',
        capturedPaymentsMinor: '12345',
        approvedExpensesMinor: '789',
      },
    ]);
    expect(system.inventory).toMatchObject({
      trackedProducts: 1,
      locations: 2,
      outOfStockLocations: 1,
      reviewRequired: 1,
    });
  });
  it.each(['7d', '30d'] as const)(
    'changes reporting aggregates for %s while keeping current-service and legacy 24h definitions stable',
    async (period) => {
      const result = await read(period);
      expect(result.system.orders).toMatchObject({
        placed: 4,
        completed: 2,
        currentOpen: 1,
        olderOpen: 2,
      });
      expect(result.system.orders.trend.reduce((n, b) => n + b.count, 0)).toBe(4);
      expect(result.metrics.completedOrders24h).toBe(1);
      expect(result.metrics.revenue24h).toEqual([{ currency: 'USD', amountMinor: 12345 }]);
    },
  );
});
