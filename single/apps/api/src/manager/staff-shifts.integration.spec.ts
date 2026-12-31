import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import type { AuthService } from '../auth/auth.service.js';
import { ShiftDutyController } from './shift-duty.controller.js';
import { SummaryController } from '../finance/pos-summary.js';

it('manages overnight shifts within scope and prints the operator’s Daily Summary with independent collection credit', async () => {
  const db = new PrismaClient();
  const p = randomUUID(),
    a = randomUUID(),
    b = randomUUID();
  const where = { propertyId: p };
  const add = async (role: string, outletId?: string) => {
    const email = randomUUID() + '@example.invalid';
    const roles = [{ role, propertyId: p, outletId }];
    const { id } = await db.user.create({
      data: { ...where, name: role, email, roleAssignments: { create: roles } },
    });
    return { id, email, name: role, roles, ...where };
  };
  const ctrl = new ShiftDutyController(db, {
    verifyStepUp: (token: string) => token === 'verified',
  } as AuthService);
  const day = '2026-12-25';
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(day + 'T06:00Z'));
  try {
    await db.property.create({
      data: { id: p, name: 'Shift QA', timeZone: 'Africa/Lagos', baseCurrency: 'NGN' },
    });
    for (const id of [a, b])
      await db.outlet.create({ data: { ...where, id, type: 'restaurant', nameI18n: { en: id } } });
    const staff = await add('cashier', a),
      lead = await add('manager', a),
      outside = await add('manager', b),
      owner = await add('group_admin'),
      other = await add('waiter', a);
    const duty = {
      ...where,
      userId: staff.id,
      role: 'cashier',
      createdBy: staff.id,
      origin: 'staff_login',
      startsAt: new Date('2026-12-24T21:00Z'),
      endsAt: new Date(day + 'T07:00Z'),
    };
    const s = await db.staffShift.create({ data: duty });
    const next = await db.staffShift.create({
      data: { ...duty, startsAt: new Date(day + 'T09:00Z'), endsAt: new Date(day + 'T15:00Z') },
    });
    const at = new Date(day + 'T01:00Z');
    for (const [index, amount] of [0, 400, 1000].entries()) {
      const order = await db.order.create({
        data: {
          ...where,
          outletId: a,
          placedAt: at,
          number: 'TEST-' + index,
          paymentMethod: 'manual_pos',
          subtotalMinor: 1000,
          totalMinor: 1000,
          serviceChargeMinor: 0,
          taxMinor: 0,
          events: {
            create: { actorType: 'staff', actorId: staff.id, revision: 1, toStatus: 'placed' },
          },
        },
      });
      if (amount) {
        const payment = await db.payment.create({
          data: {
            orderId: order.id,
            amountMinor: amount,
            status: 'captured',
            provider: 'hotel_manual',
            method: 'manual_pos',
            capturedAt: at,
            idempotencyKey: randomUUID(),
          },
        });
        await db.auditLog.create({
          data: {
            ...where,
            actorId: index === 1 ? staff.id : other.id,
            actorType: 'staff',
            targetType: 'order',
            targetId: order.id,
            action: 'manual.payment.confirmed',
            after: { paymentId: payment.id },
          },
        });
      }
    }
    const accountant = await add('accountant', a);
    const backdate = {
      target: { mode: 'backdate' as const, id: s.id, updatedAt: s.updatedAt.toISOString() },
      startsAt: '2026-12-24T21:30',
      endsAt: day + 'T01:00',
      reason: 'Correct clock entry',
    };
    const access = await ctrl.board(p, accountant, { day });
    expect(access.rows[0]).toMatchObject({ canManage: false, canBackdate: true });
    const director = await add('director', a);
    expect((await ctrl.board(p, director, { day })).rows[0]).toMatchObject({
      canBackdate: true,
      canManage: false,
      canEnd: false,
    });
    expect((await ctrl.correct(p, director, backdate)).preview?.after.orders).toBe(0);
    const delegated = {
      ...other,
      grants: [{ ...where, outletId: a, tasks: ['shifts.backdate' as const] }],
    };
    const scoped = await ctrl.board(p, delegated, { day });
    expect(scoped.rows[0].canBackdate).toBe(true);
    expect(scoped.candidates).toEqual([]);
    const assignment = access.candidates.find((c) => c.userId === staff.id)!;
    const missing = {
      target: { mode: 'missing' as const, assignment: assignment.assignment, outlet: a },
      startsAt: '2026-12-23T20:00',
      endsAt: '2026-12-24T08:00',
      reason: 'Missing overnight record',
    };
    await expect(ctrl.correct(p, outside, missing)).rejects.toMatchObject({ status: 403 });
    await expect(
      ctrl.correct(p, lead, { ...missing, startsAt: day + 'T01:00', endsAt: day + 'T03:00' }),
    ).rejects.toMatchObject({ status: 409 });
    const { preview } = await ctrl.correct(p, accountant, backdate);
    expect(preview?.before).toMatchObject({ orders: 3, net: 400, sales: 3000 });
    expect(preview?.after).toMatchObject({ orders: 0, net: 0, sales: 0 });
    expect(await db.staffShift.count({ where })).toBe(2);
    const confirm = { review: preview!.review, acknowledge: true as const };
    await expect(ctrl.correct(p, accountant, { ...backdate, confirm })).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      ctrl.correct(p, accountant, { ...backdate, endsAt: day + 'T02:30', confirm }, 'verified'),
    ).rejects.toMatchObject({ status: 409 });
    const proposal = await ctrl.correct(p, lead, missing);
    const create = { ...missing, confirm: { ...confirm, review: proposal.preview!.review } };
    const saved = await ctrl.correct(p, lead, create, 'verified');
    expect(saved.saved).toBe(true);
    await expect(ctrl.correct(p, lead, create, 'verified')).rejects.toMatchObject({ status: 409 });
    const change = {
      ...missing,
      target: {
        mode: 'backdate' as const,
        id: saved.id!,
        updatedAt: (
          await db.staffShift.findUniqueOrThrow({ where: { id: saved.id! } })
        ).updatedAt.toISOString(),
      },
      startsAt: '2026-12-23T19:00',
    };
    const earlier = await ctrl.correct(p, accountant, change);
    await ctrl.correct(
      p,
      accountant,
      { ...change, confirm: { ...confirm, review: earlier.preview!.review } },
      'verified',
    );
    expect(
      (await db.staffShift.findUniqueOrThrow({ where: { id: saved.id! } })).startsAt.toISOString(),
    ).toBe('2026-12-23T18:00:00.000Z');
    expect(await db.auditLog.count({ where: { ...where, targetId: saved.id } })).toBe(2);
    await ctrl.policyUpdate(
      p,
      owner,
      { revision: 0, missing: ['hotel_manager'], backdate: ['director'] },
      'verified',
    );
    await expect(ctrl.correct(p, accountant, backdate)).rejects.toMatchObject({ status: 403 });
    await expect(ctrl.correct(p, accountant, missing)).rejects.toMatchObject({ status: 403 });
    expect((await ctrl.board(p, lead, { day })).rows[0].canBackdate).toBe(false);
    await db.staffShift.delete({ where: { id: saved.id! } });
    for (const role of ['supervisor', 'hotel_manager']) {
      const authorised = await add(role, a);
      expect((await ctrl.board(p, authorised, { day })).rows[0]).toMatchObject({
        id: s.id,
        canManage: role === 'hotel_manager',
      });
      if (role === 'supervisor') {
        const row = (await ctrl.board(p, authorised, { day })).rows[0];
        expect(row).toMatchObject({ canPrint: false, canSpreadsheet: false });
        for (const issue of ['print', 'xlsx'] as const)
          await expect(
            ctrl.shiftSummary(p, s.id, authorised, {
              issue,
              updatedAt: new Date(row.updatedAt).toISOString(),
            }),
          ).rejects.toMatchObject({ status: 403 });
      }
      expect((await ctrl.board(p, await add(role, b), { day })).count).toBe(0);
    }
    const board = await ctrl.board(p, lead, { day });
    expect(board.stats).toMatchObject({ active: 1, upcoming: 1, all: 2 });
    expect(board.rows[0]).toMatchObject({
      id: s.id,
      canManage: true,
      transactions: {
        open: 3,
        paid: 1,
        pending: 1,
        partial: 1,
        net: 400,
        outstanding: 1600,
        sales: 3000,
      },
    });
    expect((await ctrl.board(p, owner, { filter: 'active', search: 'CASH' })).count).toBe(1);
    expect((await ctrl.board(p, outside, {})).count).toBe(0);
    await expect(ctrl.board(p, staff, {})).rejects.toMatchObject({ status: 403 });
    expect(() => ctrl.board(randomUUID(), owner, {})).toThrow('access');
    const updatedAt = s.updatedAt.toISOString();
    const extend = {
      decision: 'extend' as const,
      endsAt: day + 'T09:00',
      updatedAt,
      reason: 'Cover morning handover',
    };
    const review = {
      ...other,
      grants: [{ ...where, outletId: a, tasks: ['shifts.review' as const] }],
    };
    expect((await ctrl.board(p, review, {})).rows[0]?.canManage).toBe(false);
    await expect(ctrl.extend(p, s.id, review, extend, 'verified')).rejects.toMatchObject({
      status: 403,
    });
    await expect(ctrl.extend(p, s.id, lead, extend)).rejects.toMatchObject({ status: 403 });
    await expect(
      ctrl.extend(p, s.id, lead, { ...extend, endsAt: day + 'T07:30' }, 'verified'),
    ).rejects.toThrow('later');
    await expect(
      ctrl.extend(p, s.id, lead, { ...extend, endsAt: day + 'T10:30' }, 'verified'),
    ).rejects.toThrow('overlap');
    await expect(ctrl.shiftSummary(p, s.id, outside, { updatedAt })).rejects.toMatchObject({
      status: 404,
    });
    await expect(ctrl.extend(p, s.id, outside, extend, 'verified')).rejects.toMatchObject({
      status: 404,
    });
    await ctrl.extend(p, s.id, lead, extend, 'verified');
    await expect(ctrl.extend(p, s.id, lead, extend, 'verified')).rejects.toMatchObject({
      status: 409,
    });
    expect(
      await db.auditLog.count({
        where: {
          ...where,
          actorId: lead.id,
          action: 'staff_shift.extended',
          targetId: s.id,
          reason: extend.reason,
        },
      }),
    ).toBe(1);
    const fresh = (await ctrl.status(p, staff)).shift!;
    expect(fresh.endsAt).toEqual(new Date(day + 'T08:00Z'));
    const original = await new SummaryController(db).read(staff, {
      mode: 'mine',
      site: a,
      start: '2026-12-24',
      reporting: '1',
    });
    const current = { updatedAt: fresh.updatedAt.toISOString() };
    const report = await ctrl.shiftSummary(p, s.id, lead, current);
    expect(report).toMatchObject({
      operator: staff.name,
      from: duty.startsAt,
      to: fresh.endsAt,
      totals: (original as typeof report).totals,
    });
    for (const variant of [
      'full',
      'orders',
      'items',
      'payments',
      'main',
      'pending',
      'full',
    ] as const) {
      const result = await ctrl.shiftSummary(p, s.id, lead, {
        ...current,
        issue: 'print',
        variant,
      });
      expect(result).toMatchObject({ preparedBy: lead.name, operator: staff.name });
    }
    expect(
      await db.auditLog.count({
        where: { ...where, targetId: 'staff-shift-' + s.id, action: 'document.repeat_detected' },
      }),
    ).toBe(1);
    vi.setSystemTime(new Date(day + 'T08:01Z'));
    const request = await ctrl.request(p, s.id, staff, {
      requestedEnd: day + 'T09:30',
      reason: 'Late guest',
    });
    const pending = (await ctrl.board(p, lead, { filter: 'pending' })).rows[0]!;
    expect(pending.extension?.status).toBe('pending');
    await expect(
      ctrl.extend(p, s.id, lead, { ...extend, ...current }, 'verified'),
    ).rejects.toMatchObject({ status: 409 });
    const edit = { ...current, requestId: pending.extension!.id, reason: 'Guest checkout' };
    await ctrl.extend(
      p,
      s.id,
      owner,
      { ...edit, decision: 'approved', endsAt: day + 'T09:30' },
      'verified',
    );
    expect((await ctrl.status(p, staff)).state).toBe('active');
    expect(request.state).toBe('ended');
    expect((await ctrl.board(p, lead, { filter: 'pending' })).count).toBe(0);
    vi.setSystemTime(new Date(day + 'T08:31Z'));
    await ctrl.request(p, s.id, staff, { requestedEnd: day + 'T09:45', reason: 'More time' });
    const second = (await ctrl.board(p, lead, { filter: 'pending' })).rows[0]!;
    await ctrl.extend(
      p,
      s.id,
      lead,
      {
        ...edit,
        decision: 'declined',
        requestId: second.extension!.id,
        updatedAt: second.updatedAt.toISOString(),
      },
      'verified',
    );
    expect((await ctrl.status(p, staff)).extension?.status).toBe('declined');
    const delegate = {
      ...staff,
      grants: [{ ...where, outletId: a, tasks: ['shifts.manage' as const] }],
    };
    await expect(
      ctrl.extend(
        p,
        next.id,
        delegate,
        { ...extend, updatedAt: next.updatedAt.toISOString() },
        'verified',
      ),
    ).rejects.toMatchObject({ status: 403 });
    await db.roleAssignment.create({
      data: { ...where, userId: staff.id, role: 'cashier', outletId: b },
    });
    expect((await ctrl.board(p, lead, {})).count).toBe(0);
    expect((await ctrl.board(p, owner, {})).count).toBe(2);
  } finally {
    vi.useRealTimers();
    await db.payment.deleteMany({ where: { order: where } });
    await db.orderEvent.deleteMany({ where: { order: where } });
    await db.order.deleteMany({ where });
    await db.staffShiftExtension.deleteMany({ where });
    await db.staffShift.deleteMany({ where });
    await db.roleAssignment.deleteMany({ where });
    await db.user.deleteMany({ where });
    await db.outlet.deleteMany({ where });
    await db.property.deleteMany({ where: { id: p } });
    await db.$disconnect();
  }
});
