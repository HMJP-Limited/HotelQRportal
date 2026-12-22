import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import {
  beginAssistance,
  claimAssistance,
  assistanceActor,
  endAssistance,
} from './staff-assistance.js';

it('restricts support to one active property and the original admin family', async () => {
  const db = new TenantPrismaClient();
  const propertyId = randomUUID(),
    familyId = randomUUID(),
    adminId = randomUUID(),
    staffId = randomUUID();
  const actor = {
    id: adminId,
    name: 'Owner',
    email: adminId + '@example.invalid',
    propertyId,
    familyId,
    roles: [{ role: 'group_admin', propertyId }],
  };
  const where = { propertyId };
  const reason = 'Help with order entry';
  try {
    await db.property.create({ data: { id: propertyId, name: 'Assistance test' } });
    for (const [id, role] of [
      [adminId, 'group_admin'],
      [staffId, 'waiter'],
    ] as const)
      await db.user.create({
        data: {
          id,
          email: id + '@example.invalid',
          passwordHash: 'disabled',
          propertyId,
          name: role,
          roleAssignments: { create: { role, propertyId, scope: 'hotel' } },
        },
      });
    const expiry = new Date(Date.now() + 600000);
    await db.staffRefreshSession.create({
      data: {
        id: familyId,
        familyId,
        userId: adminId,
        expiresAt: expiry,
        idleMinutes: 10,
        idleUntil: expiry,
        tokenHash: randomUUID(),
      },
    });
    const start = () =>
      runWithTenantScope([propertyId], () =>
        beginAssistance(db, actor, propertyId, staffId, reason),
      );
    await expect(beginAssistance(db, actor, propertyId, adminId, reason)).rejects.toThrow();
    await expect(
      beginAssistance(
        db,
        { ...actor, roles: [{ role: 'manager', propertyId }] },
        propertyId,
        staffId,
        reason,
      ),
    ).rejects.toThrow();
    const { code } = await start();
    const { token } = await claimAssistance(db, code);
    await expect(claimAssistance(db, code)).rejects.toThrow();
    const path = '/api/v1/staff/outlets';
    const read = () => assistanceActor(db, token, 'GET', path);
    await expect(read()).resolves.toMatchObject({ id: staffId, roles: [{ role: 'waiter' }] });
    await expect(assistanceActor(db, token, 'POST', path)).rejects.toThrow();
    await expect(assistanceActor(db, token, 'GET', '/api/v1/auth/passkeys')).rejects.toThrow();
    await endAssistance(db, token);
    await expect(read()).rejects.toThrow();
    expect(
      await db.auditLog.count({ where: { propertyId, actorId: adminId, targetId: staffId } }),
    ).toBe(3);
    const next = await claimAssistance(db, (await start()).code);
    await db.staffRefreshSession.update({
      where: { id: familyId },
      data: { revokedAt: new Date() },
    });
    await expect(assistanceActor(db, next.token, 'GET', path)).rejects.toThrow();
  } finally {
    await db.staffRefreshSession.deleteMany({ where: { familyId } });
    await db.roleAssignment.deleteMany({ where });
    await db.user.deleteMany({ where });
    await db.property.deleteMany({ where: { id: propertyId } });
    await db.$disconnect();
  }
});
