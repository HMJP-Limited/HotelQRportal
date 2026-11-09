import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OperationsQuerySchema, type OperationsQuery } from '@hotelqr/contracts';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { SuperAdminService } from './superadmin.service.js';
const setup = new PrismaClient(),
  db = new TenantPrismaClient();
const service = new SuperAdminService(db, new ConfigService());
const marker = randomUUID(),
  now = new Date();
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60000);
let properties: string[], outlets: string[], actor: Parameters<SuperAdminService['overview']>[0];
const read = (extra: Partial<OperationsQuery> = {}) =>
  runWithTenantScope(properties.slice(0, 2), () =>
    service.operations(actor, OperationsQuerySchema.parse({ propertyId: properties[0], ...extra })),
  );

describe.sequential(
  'owner operations: real pagination, timing, search and tenant isolation',
  () => {
    beforeAll(async () => {
      if (!new URL(process.env.DATABASE_URL!).pathname.match(/_tests?$/))
        throw new Error('Disposable database required');
      const groupId = randomUUID();
      properties = (
        await Promise.all(
          [0, 1, 2].map((i) =>
            setup.property.create({
              data: {
                name: `Operations ${marker} ${i}`,
                groupId: i === 2 ? randomUUID() : groupId,
              },
            }),
          ),
        )
      ).map((p) => p.id);
      outlets = (
        await Promise.all(
          properties.map((propertyId) =>
            setup.outlet.create({
              data: {
                propertyId,
                type: 'restaurant',
                nameI18n: { en: 'Palm Court' },
                leadTimeMinutes: 15,
              },
            }),
          ),
        )
      ).map((o) => o.id);
      actor = {
        id: randomUUID(),
        email: 'operations@example.test',
        roles: [
          { role: 'group_admin', propertyId: properties[0] },
          { role: 'waiter', propertyId: properties[2] },
        ],
      };
      for (let i = 0; i < 25; i++)
        await setup.order.create({
          data: {
            propertyId: properties[0],
            outletId: outlets[0],
            number: `ORDER-${String(i).padStart(2, '0')}`,
            status: i === 0 ? 'ready' : 'placed',
            placedAt: ago(30 + i),
            subtotalMinor: 12345,
            taxMinor: 0,
            serviceChargeMinor: 0,
            totalMinor: 12345,
            paymentMethod: 'card',
          },
        });
      for (const [i, synthetic, minutes, releaseMinutes] of [
        [0, false, 3000, null],
        [0, true, 10, null],
        [2, false, 10, null],
        [1, false, 10, null],
        [0, false, 40, -60],
        [0, false, 50, 2],
      ] as const)
        await setup.order.create({
          data: {
            propertyId: properties[i],
            outletId: outlets[i],
            number: randomUUID(),
            status: 'placed',
            placedAt: ago(minutes),
            releaseAt: releaseMinutes === null ? null : ago(releaseMinutes),
            isSynthetic: synthetic,
            subtotalMinor: 100,
            taxMinor: 0,
            serviceChargeMinor: 0,
            totalMinor: 100,
            paymentMethod: 'cash',
          },
        });
      const room = await setup.room.create({
        data: { propertyId: properties[0], number: 'A-204' },
      });
      await setup.order.updateMany({
        where: { propertyId: properties[0], number: 'ORDER-00' },
        data: { roomId: room.id },
      });
    });
    afterAll(async () => {
      await db.$disconnect();
      await setup.$disconnect();
    });
    it('separates current and older work without counting test or foreign hotel orders', async () => {
      const result = await read();
      expect(result.summary).toMatchObject({
        current: 27,
        older: 1,
        ready: 1,
        attention: 25,
        breached: 25,
      });
      expect(result.orders).toHaveLength(20);
      expect(result.total).toBe(27);
      expect(result.pageCount).toBe(2);
      expect(result.outlets[0]).toMatchObject({ current: 27, older: 1 });
      expect((await read({ window: 'older' })).orders).toHaveLength(1);
      expect((await read({ window: 'all' })).total).toBe(28);
    });
    it('paginates deterministically and clamps empty/outdated page requests', async () => {
      const a = await read(),
        b = await read({ page: 2 });
      expect(new Set([...a.orders, ...b.orders].map((o) => o.id)).size).toBe(27);
      expect((await read({ page: 99 })).page).toBe(2);
      const empty = await read({ page: 99, search: 'no-match' });
      expect(empty).toMatchObject({ total: 0, page: 1, pageCount: 1, orders: [] });
    });
    it('supports case-insensitive order/destination search, status and timing filters', async () => {
      expect((await read({ search: 'order-00' })).orders).toHaveLength(1);
      expect((await read({ search: 'a-204' })).orders[0].room?.number).toBe('A-204');
      expect((await read({ status: 'ready' })).total).toBe(1);
      const result = await read({ risk: 'attention' });
      expect(result.total).toBe(25);
      expect(result.orders.every((o) => o.sla === 'breached')).toBe(true);
    });
    it('respects group ownership and rejects outlets belonging to another property', async () => {
      expect((await read({ propertyId: properties[1] })).total).toBe(1);
      await expect(read({ propertyId: properties[2] })).rejects.toMatchObject({ status: 404 });
      await expect(read({ outletId: outlets[1] })).rejects.toMatchObject({ status: 404 });
      await expect(
        runWithTenantScope(properties.slice(0, 2), () =>
          service.operations(
            { ...actor, roles: [{ role: 'manager', propertyId: properties[0] }] },
            OperationsQuerySchema.parse({ propertyId: properties[0] }),
          ),
        ),
      ).rejects.toMatchObject({ status: 403 });
    });
  },
);
