import { randomUUID } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import { PrismaClient } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import { directorDigests } from '../reports/director-digest.js';
import { directorScope, rights, saveDirector } from './director-policy.js';
import { roomMetrics } from './director-metrics.js';

it('calculates room nights and sends closed reports once, bound to the authorised user and scope', async () => {
  const db = new PrismaClient();
  const propertyId = randomUUID(),
    email = randomUUID() + '@example.invalid';
  const send = vi.fn().mockResolvedValue('ok');
  const now = new Date('2027-02-01T22:01:00Z');
  const zone = 'Africa/Lagos';
  try {
    await db.property.create({
      data: { id: propertyId, name: 'Director test', timeZone: zone, baseCurrency: 'NGN' },
    });
    const outlet = await db.outlet.create({
      data: { propertyId, type: 'restaurant', nameI18n: { en: 'Authorised site' } },
    });
    const { id } = await db.user.create({
      data: {
        propertyId,
        name: 'Test Director',
        email,
        passwordHash: 'disabled',
        roleAssignments: {
          create: { propertyId, role: 'director', scope: 'outlet', outletId: outlet.id },
        },
      },
    });
    const room = await db.room.create({
      data: { propertyId, number: '101', createdAt: new Date('2027-01-01Z') },
    });
    await db.roomStay.create({
      data: {
        roomId: room.id,
        guestNameDigest: 'test',
        folioRef: randomUUID(),
        stayCharges: { currency: 'NGN', accommodation: 600000 },
        checkedInAt: new Date('2027-01-28T14:00Z'),
        checkedOutAt: new Date('2027-01-30T09:00Z'),
      },
    });
    const date = Temporal.PlainDate.from;
    expect(
      await roomMetrics(db, propertyId, zone, 'NGN', date('2027-01-29'), date('2027-01-30'), now),
    ).toMatchObject({ available: 2, sold: 1, adr: 300000, revpar: 150000, occupancy: 0.5 });
    const { config } = await directorScope(db, propertyId, id);
    expect(config.grants).toEqual(rights);
    expect(config.schedules).toEqual([]);
    await db.reportEmailChannel.create({
      data: {
        propertyId,
        host: '127.0.0.1',
        port: 9,
        enabled: true,
        testedAt: new Date(),
        testedRevision: 0,
        fromEmail: 'sender@example.invalid',
      },
    });
    const options = { ...config, hour: 23, schedules: ['daily', 'weekly', 'monthly'] as const };
    await db.$transaction((tx) =>
      saveDirector(tx, propertyId, id, id, {
        ...options,
        grants: ['email'],
        schedules: [...options.schedules],
      }),
    );
    const count = () => send.mock.calls.filter(([, to]) => to === email);
    await Promise.all([directorDigests(db, { send }, now), directorDigests(db, { send }, now)]);
    expect(count()).toHaveLength(3);
    expect(count().every(([, , , body]) => body.includes('Authorised site'))).toBe(true);
    const other = randomUUID() + '@example.invalid';
    await db.user.update({ where: { id }, data: { email: other } });
    await directorDigests(db, { send }, new Date(+now + 86400000));
    expect(send.mock.calls.some(([, to]) => to === other)).toBe(false);
    await db.user.update({ where: { id }, data: { email } });
    await db.roleAssignment.deleteMany({ where: { userId: id } });
    await directorDigests(db, { send }, new Date(+now + 2 * 86400000));
    expect(count()).toHaveLength(3);
  } finally {
    await db.reportEmailChannel.deleteMany({ where: { propertyId } });
    await db.$disconnect();
  }
}, 30000);
