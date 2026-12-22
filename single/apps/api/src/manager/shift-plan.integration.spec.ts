import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import type { AuthService } from '../auth/auth.service.js';
import { ShiftPlanController } from './shift-plan.controller.js';
import { offset } from './shift-plan.js';

it('authorizes, versions and audits a property plan and limits personal shifts to the signed-in staff member', async () => {
  const db = new PrismaClient(),
    p = randomUUID(),
    site = randomUUID();
  const service = new ShiftPlanController(db, {
    verifyStepUp: (token: string) => token === 'verified',
  } as AuthService);
  const actor = (role: string) => ({
    id: randomUUID(),
    email: randomUUID() + '@example.invalid',
    name: role,
    propertyId: p,
    roles: [{ role, propertyId: p }],
  });
  const owner = actor('group_admin'),
    staff = actor('waiter');
  try {
    await db.property.create({ data: { id: p, name: 'Shift QA', timeZone: 'Africa/Lagos' } });
    await db.outlet.create({
      data: { id: site, propertyId: p, nameI18n: { en: 'Restaurant' }, type: 'restaurant' },
    });
    for (const u of [owner, staff])
      await db.user.create({
        data: {
          id: u.id,
          email: u.email,
          name: u.name,
          propertyId: p,
          passwordHash: 'disabled',
          roleAssignments: { create: { propertyId: p, role: u.name, scope: 'hotel' } },
        },
      });
    await expect(service.read(p, staff)).rejects.toThrow(/access/);
    await expect(service.mine(randomUUID(), staff)).rejects.toThrow(/access/);
    await expect(service.mine(p, { ...staff, lockedStation: 'bar' })).rejects.toThrow(/access/);
    const { today, settings, revision } = await service.read(p, owner);
    expect(settings.enabled).toBe(false);
    const draft = {
      revision,
      effective: today,
      reason: 'Test publication',
      settings: {
        ...settings,
        enabled: true,
        rules: [
          {
            outlet: site,
            person: staff.id,
            role: null,
            days: [1, 2, 3, 4, 5, 6, 7],
            alternate: false,
            from: today,
            until: today,
            slots: ['afternoon'],
          },
        ],
      },
    };
    await expect(service.publish(p, owner, draft)).rejects.toMatchObject({ status: 403 });
    await expect(service.publish(p, staff, draft, 'verified')).rejects.toThrow(/access/);
    await expect(
      service.publish(p, owner, { ...draft, effective: offset(today, -1) }, 'verified'),
    ).rejects.toThrow(/today/);
    const result = await Promise.allSettled([
      service.publish(p, owner, draft, 'verified'),
      service.publish(p, owner, draft, 'verified'),
    ]);
    expect(result.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(result.find((x) => x.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
    const mine = await service.mine(p, staff);
    expect(mine.outlets[0]?.periods.slice(0, 2).map((w) => w.name)).toEqual(['Afternoon', 'Day']);
    expect(JSON.stringify(mine)).not.toContain(owner.id);
    expect((await service.mine(p, owner)).outlets[0]?.periods[0]?.name).toBe('Day');
    expect(
      await db.auditLog.count({
        where: { propertyId: p, actorId: owner.id, action: 'shift_plan.published' },
      }),
    ).toBe(1);
  } finally {
    await db.$executeRaw`DELETE FROM shift_plans WHERE property_id=${p}`;
    await db.roleAssignment.deleteMany({ where: { propertyId: p } });
    await db.user.deleteMany({ where: { propertyId: p } });
    await db.outlet.deleteMany({ where: { propertyId: p } });
    await db.property.deleteMany({ where: { id: p } });
    await db.$disconnect();
  }
});
