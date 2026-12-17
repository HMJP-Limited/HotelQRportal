import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import type { FastifyReply } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { blankGuestCard } from '@hotelqr/contracts';
import { GuestInformationController } from './controller.js';
const db = new PrismaClient();
const controller = new GuestInformationController(db);
const propertyId = randomUUID(),
  other = randomUUID(),
  owner = {
    id: randomUUID(),
    email: 'owner@example.invalid',
    name: 'QA',
    propertyId,
    roles: [{ role: 'group_admin', propertyId }],
  };
const card = { ...blankGuestCard(), contacts: [{ label: 'Pool Bar', number: '126' }] };
describe.sequential('property guest information management', () => {
  beforeAll(async () => {
    await db.property.createMany({
      data: [
        { id: propertyId, name: 'Card test' },
        { id: other, name: 'Second hotel' },
      ],
    });
  });
  afterAll(async () => {
    // Audit records are append-only and remain until the test database is discarded.
    await db.property.deleteMany({ where: { id: { in: [propertyId, other] } } });
    await db.$disconnect();
  });
  it('isolates property access and guards owner changes', async () => {
    const admin = {
      ...owner,
      roles: [{ role: 'property_admin', propertyId, outletId: randomUUID() }],
    };
    expect((await controller.read(propertyId, admin)).card.contacts).toEqual([]);
    await expect(controller.read(other, owner)).rejects.toMatchObject({ status: 403 });
    await expect(
      controller.save(propertyId, admin, { card, expectedRevision: 0 }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      controller.read(propertyId, { ...owner, roles: [{ role: 'waiter', propertyId }] }),
    ).rejects.toMatchObject({ status: 403 });
  });
  it('publishes atomically, rejects stale saves and preserves QR settings', async () => {
    const writes = await Promise.allSettled([
      controller.save(propertyId, owner, { card, expectedRevision: 0 }),
      controller.save(propertyId, owner, {
        card: { ...card, title: 'My hotel directory' },
        expectedRevision: 0,
      }),
    ]);
    expect(writes.filter((w) => w.status === 'fulfilled')).toHaveLength(1);
    expect(writes.find((w) => w.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
    expect(await controller.read(propertyId, owner)).toMatchObject({
      revision: 1,
      card: { contacts: card.contacts },
    });
    expect(await db.property.findUnique({ where: { id: propertyId } })).toMatchObject({
      qrCardDesignRevision: 0,
      qrCardDesign: 'signature_evergreen',
    });
    expect(
      await db.auditLog.count({ where: { propertyId, action: 'guest_information.updated' } }),
    ).toBe(1);
  });
  it('exports the published revision for property administrators and rejects stale or foreign requests', async () => {
    const actor = { ...owner, roles: [{ role: 'property_admin', propertyId }] };
    const reply = {
      header: vi.fn().mockReturnThis(),
      type: vi.fn().mockReturnThis(),
      send: vi.fn(),
    };
    const query = { format: 'pdf', paper: 'a5', page: 1, revision: 1 } as const;
    await controller.print(propertyId, actor, query, reply as unknown as FastifyReply);
    expect(reply.type).toHaveBeenCalledWith('application/pdf');
    expect(Buffer.from(reply.send.mock.calls[0]![0]).subarray(0, 5).toString()).toBe('%PDF-');
    await expect(
      controller.print(
        propertyId,
        actor,
        { ...query, revision: 0 },
        reply as unknown as FastifyReply,
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      controller.print(other, actor, query, reply as unknown as FastifyReply),
    ).rejects.toMatchObject({ status: 403 });
  });
});
