import { requireCashierDuty } from '../auth/cashier-duty.js';
import type { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import type { AuthService } from '../auth/auth.service.js';
import { orderShifts } from '../finance/order-shift.js';
import { SummaryController } from '../finance/pos-summary.js';
import { ShiftDutyController } from './shift-duty.controller.js';
import { initial } from './shift-plan.js';

it('checks in once, follows the selected shift through expiry and applies authorized extensions to personal reports', async () => {
  const db = new PrismaClient();
  const property = randomUUID();
  const outlet = randomUUID();
  const actor = (role: string, outletId?: string) => ({
    id: randomUUID(),
    email: randomUUID() + '@example.invalid',
    name: role,
    propertyId: property,
    roles: [{ role, propertyId: property, outletId }],
  });
  const owner = actor('group_admin');
  const staff = actor('cashier', outlet);
  const other = actor('cashier', outlet);
  const lead = actor('supervisor', outlet);
  const gm = actor('hotel_manager');
  const shiftChanged = vi.fn();
  const service = new ShiftDutyController(
    db,
    {
      verifyStepUp: (token: string, id: string) => token === 'verified' && id === owner.id,
    } as AuthService,
    { shiftChanged } as unknown as RealtimeGateway,
  );
  const day = '2026-12-24';
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(day + 'T12:00:00Z'));
  try {
    await db.property.create({
      data: { id: property, name: 'Shift duty QA', timeZone: 'Africa/Lagos' },
    });
    await db.outlet.create({
      data: {
        id: outlet,
        propertyId: property,
        type: 'restaurant',
        nameI18n: { en: 'Restaurant' },
      },
    });
    for (const person of [staff, other, owner, lead, gm]) {
      const { outletId, role } = person.roles[0]!;
      await db.user.create({
        data: {
          id: person.id,
          name: person.name,
          email: person.email,
          propertyId: property,
          passwordHash: 'disabled',
          roleAssignments: {
            create: { propertyId: property, outletId, role, scope: outletId ? 'outlet' : 'hotel' },
          },
        },
      });
    }
    const plan = JSON.stringify({ ...initial, enabled: true, baseline: 'extended-27' });
    await db.$executeRaw`INSERT INTO shift_plans (property_id, revision, effective, settings, publisher, reason)
      VALUES (${property}, 1, ${day}::date, ${plan}::jsonb, ${owner.id}, 'QA schedule')`;
    expect((await service.status(property, staff)).state).toBe('unstarted');
    // Both PIN and full desktop sign-in verify the device before showing shift controls.
    const terminal = '/api/v1/staff/mobile/terminal';
    await requireCashierDuty(db, staff, terminal);
    for (const route of [
      terminal + 's/:id',
      '/api/v1/staff/outlets/:id/orders',
      '/api/v1/staff/outlets/:id/payments',
    ])
      await expect(requireCashierDuty(db, staff, route)).rejects.toMatchObject({ status: 403 });
    const check = () => requireCashierDuty(db, staff, '/api/v1/staff/outlets/:id/till');
    await expect(check()).rejects.toMatchObject({ status: 403 });
    await requireCashierDuty(db, staff, '/api/v1/staff/properties/:propertyId/shift-duty/start');
    await requireCashierDuty(db, owner, '/api/v1/staff/outlets/:id/till');
    await expect(service.preview(property, staff, { day, outletId: randomUUID() })).rejects.toThrow(
      'assigned service outlet',
    );
    const preview = await service.preview(property, staff, { day, outletId: outlet });
    expect(preview).toMatchObject({
      startsAt: '2026-12-24T07:00:00.000Z',
      endsAt: '2026-12-25T10:00:00.000Z',
    });
    const input = { day, outletId: outlet, startsAt: preview.startsAt, endsAt: preview.endsAt };
    const checkedIn = await Promise.all([
      service.start(property, staff, input),
      service.start(property, staff, input),
    ]);
    const shift = checkedIn[0].shift!;
    expect(checkedIn[1].shift?.id).toBe(shift.id);
    expect(checkedIn[0].state).toBe('active');
    await check();
    await expect(
      requireCashierDuty(db, other, '/api/v1/staff/outlets/:id/till'),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      requireCashierDuty(db, staff, '/api/v1/staff/outlets/:id/till', new Date(preview.endsAt)),
    ).rejects.toMatchObject({ status: 403 });
    await requireCashierDuty(db, staff, terminal, new Date(preview.endsAt));
    const request = { requestedEnd: '2026-12-25T12:30', reason: 'Finish the remaining orders' };
    await expect(service.request(property, shift.id, staff, request)).rejects.toThrow(
      'still active',
    );
    vi.setSystemTime(new Date('2026-12-25T10:01:00Z'));
    expect((await service.status(property, staff)).state).toBe('ended');
    expect((await orderShifts(db, staff, property, [outlet]))[0]).toMatchObject({
      kind: 'previous',
      start: new Date(preview.startsAt),
      end: new Date(preview.endsAt),
    });
    await expect(service.request(property, shift.id, other, request)).rejects.toMatchObject({
      status: 404,
    });
    expect((await service.request(property, shift.id, staff, request)).extension?.status).toBe(
      'pending',
    );
    await expect(check()).rejects.toMatchObject({ status: 403 });
    expect(shiftChanged).toHaveBeenCalledWith(property, [owner.id]);
    expect(shiftChanged).not.toHaveBeenCalledWith(property, [other.id]);
    expect(shiftChanged).not.toHaveBeenCalledWith(property, [lead.id]);
    expect(await service.approvals(property, lead)).toEqual({ pending: 0 });
    for (const reviewer of [gm]) {
      expect(shiftChanged).toHaveBeenCalledWith(property, [reviewer.id]);
      expect(await service.approvals(property, reviewer)).toEqual({ pending: 1 });
    }
    expect(await service.approvals(property, other)).toEqual({ pending: 0 });
    expect(await service.approvals(property, owner)).toEqual({ pending: 1 });
    await expect(service.queue(property, staff, {})).rejects.toMatchObject({ status: 403 });
    const queue = await service.queue(property, owner, { day: '2026-12-26' });
    const pending = queue.rows[0]!.extensions[0]!;
    const decision = {
      decision: 'approved' as const,
      endsAt: pending.endLocal,
      reason: 'Coverage approved',
    };
    await expect(service.decide(property, pending.id, owner, decision)).rejects.toMatchObject({
      status: 403,
    });
    await service.decide(property, pending.id, owner, decision, 'verified');
    await check();
    expect(await service.approvals(property, owner)).toEqual({ pending: 0 });
    expect(await service.status(property, staff)).toMatchObject({
      state: 'active',
      shift: { id: shift.id, endsAt: new Date('2026-12-25T11:30:00Z') },
      extension: { status: 'approved' },
    });
    const summary = await new SummaryController(db).read(staff, {
      site: outlet,
      mode: 'mine',
      reporting: '1',
      start: day,
    });
    expect(summary).toMatchObject({
      from: new Date(preview.startsAt),
      to: new Date('2026-12-25T11:30:00Z'),
      timed: true,
    });
    vi.setSystemTime(new Date('2026-12-25T11:31:00Z'));
    await expect(check()).rejects.toMatchObject({ status: 403 });
    const ended = (await service.status(property, staff)).shift!;
    await service.adjust(
      property,
      ended.id,
      owner,
      {
        startsAt: '2026-12-24T08:00',
        endsAt: '2026-12-25T13:00',
        updatedAt: ended.updatedAt.toISOString(),
        reason: 'Extended directly by the owner',
      },
      'verified',
    );
    expect((await service.status(property, staff)).state).toBe('active');
    expect(await db.auditLog.count({ where: { propertyId: property, targetId: shift.id } })).toBe(
      4,
    );
    const active = (await service.status(property, staff)).shift!;
    const args = { updatedAt: active.updatedAt.toISOString() };
    await expect(service.endNow(property, shift.id, lead, args)).rejects.toThrow();
    const endPreview = await service.endNow(property, shift.id, owner, args);
    const close = {
      ...args,
      confirm: {
        reason: 'Emergency handover',
        review: endPreview.review,
        acknowledge: true as const,
      },
    };
    await expect(service.endNow(property, shift.id, owner, close)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      service.endNow(
        property,
        shift.id,
        owner,
        { ...close, confirm: { ...close.confirm, review: 'x'.repeat(64) } },
        'verified',
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.endNow(property, shift.id, owner, close, 'verified'),
    ).resolves.toMatchObject({ ended: true });
    expect((await service.status(property, staff)).state).toBe('ended');
    await expect(check()).rejects.toMatchObject({ status: 403 });
    await expect(service.endNow(property, shift.id, owner, close, 'verified')).rejects.toThrow();
    expect(
      await db.auditLog.count({
        where: { propertyId: property, targetId: shift.id, action: 'staff_shift.ended_now' },
      }),
    ).toBe(1);
    expect(
      await db.$queryRaw`select count(*)::int n from shift_report where shift_id=${shift.id}`,
    ).toEqual([{ n: 1 }]);
  } finally {
    vi.useRealTimers();
    await db.$executeRaw`DELETE FROM shift_plans WHERE property_id=${property}`;
    await db.staffShiftExtension.deleteMany({ where: { propertyId: property } });
    await db.staffShift.deleteMany({ where: { propertyId: property } });
    await db.roleAssignment.deleteMany({ where: { propertyId: property } });
    await db.user.deleteMany({ where: { propertyId: property } });
    await db.outlet.deleteMany({ where: { propertyId: property } });
    await db.property.delete({ where: { id: property } });
    await db.$disconnect();
  }
});
