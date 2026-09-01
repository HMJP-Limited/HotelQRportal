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
    expect(emit).toHaveBeenCalledWith('service.request', first);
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

  afterAll(async () => {
    if (sessionId) await prisma.guestSession.deleteMany({ where: { id: sessionId } });
    if (roomId) await prisma.room.deleteMany({ where: { id: roomId } });
    if (outletId) await prisma.outlet.deleteMany({ where: { id: outletId } });
    if (propertyId) await prisma.property.deleteMany({ where: { id: propertyId } });
    await prisma.$disconnect();
  });
});
