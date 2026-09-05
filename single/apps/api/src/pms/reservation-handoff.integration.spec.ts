import { NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ReservationHandoffService } from './reservation-handoff.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
let propertyId = '';
let unavailablePropertyId = '';
let handoffs: ReservationHandoffService;

describe('v2 reservation handoff', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const [configured, unavailable] = await Promise.all([
      prisma.property.create({
        data: {
          name: `Booking Hotel ${marker}`,
          reservationUrl: 'https://booking.example.invalid/hotel/palm',
        },
      }),
      prisma.property.create({ data: { name: `No Booking Hotel ${marker}` } }),
    ]);
    propertyId = configured.id;
    unavailablePropertyId = unavailable.id;
    handoffs = new ReservationHandoffService(prisma);
  });

  it('returns only the configured HTTPS destination and stores no guest or member identifier', async () => {
    await expect(handoffs.create(propertyId, 'guest_qr')).resolves.toEqual({
      url: 'https://booking.example.invalid/hotel/palm',
    });
    await expect(handoffs.create(propertyId, 'native_app')).resolves.toEqual({
      url: 'https://booking.example.invalid/hotel/palm',
    });
    await expect(
      prisma.reservationHandoff.findMany({ where: { propertyId }, orderBy: { createdAt: 'asc' } }),
    ).resolves.toMatchObject([
      { source: 'guest_qr', propertyId },
      { source: 'native_app', propertyId },
    ]);
    await expect(handoffs.create(unavailablePropertyId, 'guest_qr')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  afterAll(async () => {
    if (propertyId) await prisma.reservationHandoff.deleteMany({ where: { propertyId } });
    if (propertyId || unavailablePropertyId)
      await prisma.property.deleteMany({
        where: { id: { in: [propertyId, unavailablePropertyId].filter(Boolean) } },
      });
    await prisma.$disconnect();
  });
});
