import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { NotificationService } from '../notification/notification.service.js';
import type { OrderService } from '../order/order.service.js';
import type { PaymentService } from '../payment/payment.service.js';
import type { PmsService } from '../pms/pms.service.js';
import type { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { StaffService } from './staff.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
let propertyId = '';
let outletId = '';
const runnerIds: string[] = [];
const roomIds: string[] = [];
const orderIds: string[] = [];
const staff = new StaffService(
  prisma,
  {} as OrderService,
  {} as RealtimeGateway,
  {} as AuditService,
  {} as NotificationService,
  {} as PaymentService,
  {} as PmsService,
);

describe('v2 runner route balancing', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({ data: { name: `Route Hotel ${marker}` } });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Route outlet' }, type: 'room_service' },
    });
    outletId = outlet.id;
    for (let index = 0; index < 2; index += 1) {
      const user = await prisma.user.create({
        data: {
          propertyId,
          email: `route-${marker}-${index}@example.invalid`,
          name: `Runner ${index + 1}`,
        },
      });
      runnerIds.push(user.id);
      await prisma.staffShift.create({
        data: {
          propertyId,
          outletId,
          userId: user.id,
          role: 'runner',
          startsAt: new Date(Date.now() - 60_000),
          endsAt: new Date(Date.now() + 60 * 60_000),
          createdBy: user.id,
        },
      });
    }
    for (const [index, floor] of ['12', '2', '12', '3'].entries()) {
      const room = await prisma.room.create({
        data: {
          propertyId,
          number: `R-${marker}-${index}`,
          floor,
          section: index % 2 === 0 ? 'North' : 'South',
        },
      });
      roomIds.push(room.id);
      const order = await prisma.order.create({
        data: {
          propertyId,
          outletId,
          roomId: room.id,
          number: `RT-${marker}-${index}`,
          status: 'ready',
          readyAt: new Date(Date.now() + index),
          subtotalMinor: 1_000,
          taxMinor: 0,
          serviceChargeMinor: 0,
          totalMinor: 1_000,
          paymentMethod: 'cash_on_delivery',
        },
      });
      orderIds.push(order.id);
    }
  });

  it('shares unclaimed stops evenly and returns a deterministic floor/section route', async () => {
    const queue = await staff.getReadyQueue(outletId, runnerIds[0]!);
    expect(queue).toHaveLength(4);
    expect(queue.filter((ticket) => ticket.recommendedForCurrentRunner)).toHaveLength(2);
    expect(new Set(queue.map((ticket) => ticket.recommendedRunnerId))).toEqual(new Set(runnerIds));
    expect(queue.map((ticket) => ticket.routeRank)).toEqual([1, 2, 3, 4]);
    expect(queue.slice(0, 2).every((ticket) => ticket.recommendedForCurrentRunner)).toBe(true);
    expect(queue.every((ticket) => /^\d{5}:/.test(ticket.routeGroup))).toBe(true);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.staffShift.deleteMany({ where: { propertyId } });
    await prisma.room.deleteMany({ where: { id: { in: roomIds } } });
    await prisma.user.deleteMany({ where: { id: { in: runnerIds } } });
    if (outletId) await prisma.outlet.deleteMany({ where: { id: outletId } });
    if (propertyId) await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });
});
