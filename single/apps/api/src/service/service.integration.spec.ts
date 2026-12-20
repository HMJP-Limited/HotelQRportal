import { Departments, type Context } from './teams.js';
import { ConfigService } from '@nestjs/config';
import { CartService } from '../cart/cart.service.js';
import { PricingService } from '../cart/pricing.service.js';
import { ServiceController } from './service.controller.js';
import { ConflictException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { ServiceCallService } from './service.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const emit = vi.fn();
const to = vi.fn(() => ({ emit }));
const gateway = { server: { to } } as unknown as RealtimeGateway;
const service = new ServiceCallService(prisma, gateway);

let propertyId: string;
let outletId: string;
let roomId: string;
let sessionId: string;

describe('V1 durable, section-routed guest service requests', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({
      data: {
        name: `Service Request Hotel ${marker}`,
        timeZone: 'Africa/Lagos',
        baseCurrency: 'NGN',
        taxConfig: {},
        serviceChargePolicy: {},
      },
    });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: {
        propertyId,
        nameI18n: { en: 'Room service' },
        type: 'room_service',
        daypartConfig: [],
      },
    });
    outletId = outlet.id;
    const room = await prisma.room.create({
      data: { propertyId, number: `120-${marker}`, floor: '12', section: 'North tower' },
    });
    roomId = room.id;
    const session = await prisma.guestSession.create({
      data: {
        outletId,
        roomId,
        qrToken: `service-${marker}`,
        signedTokenHash: `service-${marker}`,
        deviceLanguage: 'en',
      },
    });
    sessionId = session.id;
  });

  it('atomically deduplicates repeated waiter calls and routes the durable request', async () => {
    const [first, second] = await Promise.all([
      service.create(sessionId, 'waiter'),
      service.create(sessionId, 'waiter'),
    ]);
    expect(second.id).toBe(first.id);
    expect(first).toMatchObject({
      outletId,
      type: 'waiter',
      status: 'open',
      locationLabel: `Room 120-${marker}`,
      assignedSection: 'North tower',
      assignedStaffId: null,
    });
    await expect(
      prisma.serviceRequest.count({
        where: { guestSessionId: sessionId, type: 'waiter', status: 'open' },
      }),
    ).resolves.toBe(1);
    expect(to).toHaveBeenCalledWith(`manager:${propertyId}`);
    expect(to).toHaveBeenCalledWith(`runner:${outletId}`);
    expect(emit).toHaveBeenCalledWith('service.request', {
      outletId: first.outletId,
      correlationId: expect.any(String),
    });
    const routedPayloads = emit.mock.calls
      .filter(([event]) => event === 'service.request')
      .map(([, payload]) => payload as { correlationId: string });
    const deliveriesByFlow = new Map<string, number>();
    for (const { correlationId } of routedPayloads) {
      deliveriesByFlow.set(correlationId, (deliveriesByFlow.get(correlationId) ?? 0) + 1);
    }
    expect([...deliveriesByFlow.values()].every((deliveries) => deliveries === 2)).toBe(true);
  });

  it('allows one atomic claim and only the assigned staff member to complete', async () => {
    const [request] = await service.list(outletId);
    const staffA = randomUUID();
    const staffB = randomUUID();
    const claims = await Promise.allSettled([
      service.claim(request!.id, staffA),
      service.claim(request!.id, staffB),
    ]);
    expect(claims.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(claims.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const assigned = await prisma.serviceRequest.findUniqueOrThrow({ where: { id: request!.id } });
    const otherStaff = assigned.assignedStaffId === staffA ? staffB : staffA;
    await expect(service.complete(request!.id, otherStaff)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(service.complete(request!.id, assigned.assignedStaffId!)).resolves.toMatchObject({
      id: request!.id,
      status: 'completed',
      assignedStaffId: assigned.assignedStaffId,
    });
    await expect(service.list(outletId)).resolves.toEqual([]);
  });

  it('permits a new request after completion and keeps request types independent', async () => {
    const [waiter, bill] = await Promise.all([
      service.create(sessionId, 'waiter'),
      service.create(sessionId, 'bill'),
    ]);
    expect(waiter.type).toBe('waiter');
    expect(bill.type).toBe('bill');
    expect(waiter.id).not.toBe(bill.id);
    await expect(service.list(outletId)).resolves.toHaveLength(2);
  });

  it('reuses the durable queue for housekeeping, towels, concierge, and scheduled spa requests', async () => {
    const requestedFor = new Date(Date.now() + 60 * 60_000).toISOString();
    const [housekeeping, towels, concierge, spa] = await Promise.all([
      service.create(sessionId, {
        type: 'housekeeping',
        details: 'Please refresh the room after lunch',
        quantity: null,
        requestedFor: null,
      }),
      service.create(sessionId, {
        type: 'towels',
        details: null,
        quantity: 3,
        requestedFor: null,
      }),
      service.create(sessionId, {
        type: 'concierge',
        details: 'Arrange an airport transfer for two guests',
        quantity: null,
        requestedFor: null,
      }),
      service.create(sessionId, {
        type: 'spa',
        details: 'Two deep-tissue massages',
        quantity: null,
        requestedFor,
      }),
    ]);
    expect(housekeeping.type).toBe('housekeeping');
    expect(towels).toMatchObject({ type: 'towels', quantity: 3 });
    expect(concierge.details).toContain('airport transfer');
    expect(spa).toMatchObject({ type: 'spa', requestedFor });
    const duplicateTowels = await service.create(sessionId, {
      type: 'towels',
      details: 'This replay must not create another active request',
      quantity: 5,
      requestedFor: null,
    });
    expect(duplicateTowels.id).toBe(towels.id);
    await expect(service.list(outletId)).resolves.toHaveLength(6);
  });

  it('bills each towel in the outlet cart and protects the complimentary request route', async () => {
    const item = await prisma.menuItem.create({
      data: {
        propertyId,
        sku: 'TEST-TOWELS',
        baseNameI18n: { en: 'Fresh towels' },
        baseDescI18n: {},
        sourceData: { hotelService: 'towels' },
        outletMenuItems: { create: { outletId, priceMinor: 100000 } },
      },
    });
    try {
      const session = {
        id: sessionId,
        propertyId,
        outletId,
        roomId,
        tableId: null,
        deviceLanguage: 'en',
        displayCurrency: null,
      };
      const input = { type: 'towels', quantity: 2, details: null, requestedFor: null } as const;
      const controller = new ServiceController(
        service,
        new CartService(prisma, new PricingService(new ConfigService())),
      );
      await expect(service.create(sessionId, input)).rejects.toThrow('paid service');
      const cart = await controller.addPaidService(session, input);
      expect(cart.items[0]).toMatchObject({
        name: 'Fresh towels',
        quantity: 2,
        unitPriceMinor: '100000',
        linePriceMinor: '200000',
      });
      const offers = await controller.catalogue(session);
      expect(offers.find((o) => o.type === 'bill')).toMatchObject({
        priceMinor: 0,
        available: true,
      });
      await prisma.outletMenuItem.updateMany({
        where: { menuItemId: item.id },
        data: { isAvailable: false },
      });
      await expect(controller.addPaidService(session, input)).rejects.toThrow();
      await expect(service.create(sessionId, input)).rejects.toThrow('unavailable');
    } finally {
      await prisma.cartItem.deleteMany({ where: { cart: { guestSessionId: sessionId } } });
      await prisma.cart.deleteMany({ where: { guestSessionId: sessionId } });
      await prisma.outletMenuItem.deleteMany({ where: { menuItemId: item.id } });
      await prisma.menuItem.delete({ where: { id: item.id } });
    }
  });

  it('restricts tickets by team and reserves an original only once across tills', async () => {
    const id = (await service.create(sessionId, 'bill')).id;
    const departments = new Departments(prisma);
    const ctx: Context = {
      user: randomUUID(),
      oid: outletId,
      pid: propertyId,
      lead: false,
      list: [
        {
          team: 'cashier',
          members: [],
          gateway: false,
          minutes: 15,
          paper: '80mm',
          copies: 1,
          automatic: true,
          exclusive: [],
          approval: false,
          revision: 0,
        },
      ],
    };
    await expect(departments.one({ ...ctx, list: [] }, id)).rejects.toThrow();
    const preview = await departments.document(
      ctx,
      'cashier',
      id,
      false,
      0,
      undefined,
      'Test',
      1,
      true,
    );
    expect(preview.getHeaders().type).toBe('application/pdf');
    expect((await departments.one(ctx, id)).printed).toBe(false);
    expect(await departments.jobs(ctx, 1)).toEqual([]);
    const jobs = await Promise.allSettled(
      [1, 2].map(() => departments.document(ctx, 'cashier', id, true, 0, [randomUUID()])),
    );
    expect(jobs.filter((job) => job.status === 'fulfilled')).toHaveLength(1);
    expect(jobs.find((job) => job.status === 'rejected')).toMatchObject({
      reason: expect.any(ConflictException),
    });
    expect((await departments.one(ctx, id)).printed).toBe(true);
    const rows = (await departments.jobs(ctx, 1)) as { job: string }[];
    expect(rows).toHaveLength(1);
    const job = rows[0]!.job;
    const other = { ...ctx, user: randomUUID() };
    await expect(departments.outcome(other, 'cashier', 'submitted', job, id)).rejects.toThrow();
    await expect(
      departments.outcome(ctx, 'cashier', 'submitted', job, randomUUID()),
    ).rejects.toThrow();
    await departments.outcome(ctx, 'cashier', 'submitted', job, id);
    await departments.outcome({ ...other, lead: true }, 'cashier', 'confirmed', job, id);
    expect(await departments.outcome(ctx, 'cashier', 'submitted', job, id)).toMatchObject({
      state: 'confirmed',
    });
    await expect(departments.ledger(ctx, 30, 1)).rejects.toThrow();
    await departments.opened(ctx, id);
    await departments.opened(ctx, id);
    const events = (await departments.history(ctx, id)).events as { action: string }[];
    expect(events.filter((e) => e.action === 'alert.opened')).toHaveLength(1);

    expect(await service.tracking(randomUUID())).toEqual([]);
    expect(await service.tracking(sessionId)).toContainEqual(expect.objectContaining({ id }));
  });

  it('isolates reassigned requests, enforces two-person review and limits confirmation to the guest', async () => {
    const teams = new Departments(prisma);
    const { id } = await service.create(sessionId, 'housekeeping');
    const user = randomUUID();
    const team = 'custom-pool';
    const config = {
      team,
      members: [user],
      automatic: true,
      paper: '80mm' as const,
      minutes: 15,
      copies: 1,
      revision: 1,
      gateway: false,
      approval: true,
      exclusive: [],
    };
    const ctx: Context = {
      oid: outletId,
      pid: propertyId,
      user,
      lead: true,
      list: [config, { ...config, team: 'housekeeping' }],
    };
    await prisma.$executeRaw`insert into service_teams ("outletId",team,minutes,members,paper,copies,automatic,approval) values (${outletId},${team},15,array[${user}],'80mm',1,true,true)`;
    await teams.decision(ctx, id, 'route', team);
    await expect(service.claim(id, user, ['housekeeping'])).rejects.toThrow();
    await service.claim(id, user, [team]);
    await expect(service.complete(id, user, 'Ready')).resolves.toEqual({ pending: true });
    await expect(teams.decision(ctx, id, 'approve')).rejects.toThrow();
    await expect(service.acknowledge(sessionId, id)).rejects.toThrow();
    const reviewer = { ...ctx, user: randomUUID() };
    await teams.decision(reviewer, id, 'return');
    await service.complete(id, user, 'Checked');
    await teams.decision(reviewer, id, 'approve');
    await expect(teams.decision(reviewer, id, 'approve')).rejects.toThrow();
    await expect(service.acknowledge(randomUUID(), id)).rejects.toThrow();
    await expect(service.acknowledge(sessionId, id)).resolves.toEqual({ received: true });
    await expect(service.acknowledge(sessionId, id)).resolves.toEqual({ received: true });
    await expect(teams.history({ ...ctx, list: [] }, id)).rejects.toThrow();
  });
  afterAll(async () => {
    if (sessionId) await prisma.guestSession.deleteMany({ where: { id: sessionId } });
    if (roomId) await prisma.room.deleteMany({ where: { id: roomId } });
    if (outletId) await prisma.outlet.deleteMany({ where: { id: outletId } });
    if (propertyId) await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });
});
