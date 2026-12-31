import { MobilePrintController } from '../printer/mobile-print.js';
import { configure, policy } from './breakfast-policy.js';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import { PricingService } from '../cart/pricing.service.js';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';
import { BreakfastController } from './breakfast.controller.js';
import { pastRoomsInput, breakfastInput, type Change } from './breakfast.js';
it('tracks one morning, guards room scope, charges only once on delivery and settles through the till', async () => {
  const db = new PrismaClient();
  const p = randomUUID(),
    roomId = randomUUID(),
    other = randomUUID(),
    outletId = randomUUID();
  const helper = {
    id: randomUUID(),
    name: 'Breakfast assistant',
    email: randomUUID() + '@example.invalid',
    propertyId: p,
    roles: [{ role: 'bar', propertyId: p }],
  };
  const actor = {
    id: randomUUID(),
    name: 'QA',
    email: 'qa@example.invalid',
    propertyId: p,
    roles: [
      { role: 'waiter', propertyId: p },
      { role: 'cashier', propertyId: p, outletId },
    ],
  };
  const c = new BreakfastController(db, new PricingService(new ConfigService()));
  const till = new ManualPaymentsController(db);
  try {
    await db.property.create({
      data: { id: p, name: 'Breakfast QA', checkoutMethods: ['manual_pos', 'manual_transfer'] },
    });
    await db.room.createMany({
      data: [
        { id: roomId, propertyId: p, number: '314' },
        { id: other, propertyId: p, number: '102' },
      ],
    });
    await db.outlet.create({
      data: { id: outletId, propertyId: p, type: 'in_room_dining', nameI18n: { en: 'Rooms' } },
    });
    const leadAccess = {
      approve: true,
      correct: true,
      audit: true,
      close: true,
      occupancy: true,
      guests: true,
    };
    await db.$executeRaw`INSERT INTO breakfast_policy ("propertyId",revision,settings,"updatedBy") VALUES (${p},1,${JSON.stringify({ roles: { waiter: leadAccess } })}::jsonb,${actor.id})`;
    const board = () => c.list(p, actor);
    const { day, rooms, reportId } = await board();
    expect(reportId).toBe('BF-' + day.replaceAll('-', '') + '-' + p.slice(0, 8).toUpperCase());
    expect((await board()).reportId).toBe(reportId);
    const owner = { ...actor, roles: [{ role: 'group_admin', propertyId: p }] };
    expect(await c.available(p, owner)).toEqual({ analytics: false, view: true, receipts: true });
    const ownerBoard = await c.list(p, owner);
    expect(ownerBoard.rights).toMatchObject({
      view: true,
      reports: true,
      financial: true,
      payment: true,
      delivery: true,
    });
    expect(Object.values(ownerBoard.rights).every(Boolean)).toBe(true);
    expect(rooms).toHaveLength(2);
    expect(rooms[0].people).toBeNull();
    await expect(c.list(randomUUID(), actor)).rejects.toThrow();
    const action = (revision: number, action: Change['action'], extra: Partial<Change> = {}) =>
      breakfastInput.parse({ requestId: randomUUID(), revision, roomId, day, action, ...extra });
    for (const role of ['manager', 'accountant', 'director', 'property_admin']) {
      const reader = {
        ...actor,
        roles: [...actor.roles, { role, propertyId: p }],
        grants: [{ propertyId: p, tasks: ['breakfast.supervise' as const] }],
      };
      expect(await c.list(p, reader)).toMatchObject({
        analytics: true,
        canRecord: false,
        rights: { reports: true, financial: true, requests: false },
      });
      await expect(c.change(p, reader, action(0, 'vacant'))).rejects.toMatchObject({ status: 403 });
    }
    const act = (v: Change) => c.change(p, actor, v);
    await expect(act(action(0, 'vacant', { day: '2000-01-01' }))).rejects.toThrow(/date changed/);
    await expect(act(action(0, 'vacant', { roomId: randomUUID() }))).rejects.toThrow();
    await expect(act(action(0, 'register', { guests: ['1', '2'] }))).rejects.toThrow(/supervisor/);
    const lead = { ...actor, id: randomUUID() };
    const review = (v: Change) => c.change(p, lead, v);
    await expect(
      act(action(0, 'register', { guests: ['A', 'B'], reason: 'Avoid review' })),
    ).rejects.toThrow();
    await act(action(0, 'register', { guests: ['A'] }));
    await act(action(1, 'add', { guests: ['B'] }));
    await act(action(2, 'add', { guests: ['C'] }));
    const accept = action(3, 'approve', { slots: [1, 2], reason: 'Family booking' });
    await expect(act(accept)).rejects.toThrow(/Another/);
    await review(accept);
    await act(action(4, 'decline', { slots: [2] }));
    await act(action(5, 'request', { slots: [0, 1], mode: 'delivery', meal: 'Omelette' }));
    await act(action(6, 'ready', { slots: [0, 1] }));
    const serving = action(7, 'serve', { slots: [0, 1], method: 'manual_pos' });
    await expect(act({ ...serving, quantity: 3 })).rejects.toThrow(/number of guests/);
    expect(() => breakfastInput.parse({ ...serving, quantity: 0 })).toThrow();
    const responses = await Promise.all([act(serving), act(serving)]);
    expect(responses[0].orderId).toBeTruthy();
    expect(responses[0]).toEqual(responses[1]);
    await expect(act({ ...serving, requestId: randomUUID() })).rejects.toThrow(/updated/);
    await expect(act({ ...serving, revision: 8, requestId: randomUUID() })).rejects.toThrow(
      /served/,
    );
    await act(action(0, 'register', { roomId: other, guests: ['D'] }));
    await act(
      action(1, 'request', { roomId: other, slots: [0], meal: 'Fruit', mode: 'restaurant' }),
    );
    await act(action(2, 'ready', { roomId: other, slots: [0] }));
    expect(await act(action(3, 'serve', { roomId: other, slots: [0] }))).toEqual({ orderId: null });
    await act(action(4, 'add', { roomId: other, guests: ['Additional'] }));
    const approve = action(5, 'approve', { roomId: other, slots: [1], reason: 'Extra approved' });
    await expect(c.change(p, { ...actor, roles: actor.roles.slice(1) }, approve)).rejects.toThrow(
      /Forbidden/,
    );
    await expect(
      act(action(5, 'request', { roomId: other, slots: [1], mode: 'restaurant', meal: 'Juice' })),
    ).rejects.toThrow(/Refresh/);
    await review(approve);
    await act(action(6, 'missed', { roomId: other, slots: [1] }));
    const posted = await board();
    expect(posted.rooms[0].people?.[1].status).toBe('missed');
    expect(posted.bills).toHaveLength(1);
    expect(posted.rooms[1].people?.map((g) => g.status)).toEqual(['served', 'served', 'declined']);
    const bill = posted.bills[0];
    expect(bill).toMatchObject({ total: 100000, due: 100000 });
    expect(await till.paymentMethod(outletId, actor, bill.number)).toMatchObject({
      destination: 'Room 314',
      dueMinor: 100000,
    });
    const settings = (v: Parameters<typeof policy.parse>[0], revision: number) =>
      db.$transaction((tx) =>
        configure(tx, p, actor.id, {
          settings: policy.parse({ ...v, roles: { ...v.roles, waiter: leadAccess } }),
          revision: revision + 1,
        }),
      );
    await settings({ independentPayment: true }, 0);
    await expect(
      till.confirm(outletId, bill.id, actor, {
        expectedMethod: 'manual_pos',
        amountMinor: 100000,
        reference: randomUUID(),
      }),
    ).rejects.toThrow(/different/);
    await till.confirm(outletId, bill.id, lead, {
      expectedMethod: 'manual_pos',
      amountMinor: 100000,
      reference: randomUUID(),
    });
    expect((await board()).bills[0].due).toBe(0);
    expect(await db.auditLog.count({ where: { propertyId: p, action: 'breakfast.serve' } })).toBe(
      2,
    );
    // A new trip is independently billable even after the first bill is settled.
    await act(action(8, 'reset', { slots: [2], reason: 'Guest returned before breakfast ended' }));
    await act(action(9, 'request', { slots: [2], mode: 'delivery', meal: 'Toast' }));
    await act(action(10, 'ready', { slots: [2] }));
    await expect(act(action(11, 'serve', { slots: [2] }))).rejects.toThrow(/payment method/);
    await act(action(11, 'serve', { slots: [2], method: 'manual_transfer' }));
    const later = await board();
    expect(later.bills).toHaveLength(2);
    expect(later.bills[0]).not.toHaveProperty('collected');
    const deliveryReport = await c.list(p, owner, day, '1');
    expect(deliveryReport.bills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: bill.id,
          paymentState: 'paid',
          collected: expect.objectContaining({ pos: 100000, cash: 0 }),
        }),
        expect.objectContaining({
          paymentState: 'pending',
          collected: expect.objectContaining({ transfer: 0, pos: 0 }),
        }),
      ]),
    );
    expect(later.bills.reduce((sum, b) => sum + b.total, 0)).toBe(200000);
    expect(later.bills.reduce((sum, b) => sum + b.due, 0)).toBe(100000);
    expect((await c.list(p, actor, '2000-01-01')).rooms.every((r) => r.people === null)).toBe(true);
    await db.user.create({
      data: {
        id: helper.id,
        email: helper.email,
        name: helper.name,
        propertyId: p,
        passwordHash: 'disabled',
        roleAssignments: { create: { propertyId: p, role: 'bar', scope: 'hotel' } },
      },
    });
    expect(await c.available(p, helper)).toEqual({
      analytics: false,
      view: false,
      receipts: false,
    });
    await expect(c.list(p, helper)).rejects.toThrow(/access/);
    await db.$executeRaw`INSERT INTO breakfast_permissions ("propertyId","userId",overrides,revision,"updatedBy") VALUES (${p},${helper.id},'{"prepare":true}',1,${actor.id})`;
    const access = await c.list(p, helper);
    expect(access.rights).toMatchObject({
      view: true,
      prepare: true,
      approve: false,
      payment: false,
      occupancy: false,
    });
    expect(access.bills).toEqual([]);
    await expect(c.list(p, helper, '2000-01-01')).rejects.toThrow(/reports/);
    await expect(c.change(p, helper, action(12, 'vacant'))).rejects.toThrow(/Forbidden/);
    await expect(c.report(p, helper, day, day)).rejects.toThrow(/reports/);
    await expect(c.report(p, actor, day, '2099-01-01')).rejects.toThrow();
    await expect(c.report(p, actor, '2000-01-01', day)).rejects.toThrow();
    const yesterday = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
    // Restaurant staff print the breakfast report via Rooms without an outlet-wide grant.
    const restaurantId = randomUUID();
    await db.outlet.create({
      data: { id: restaurantId, propertyId: p, type: 'restaurant', nameI18n: { en: 'Restaurant' } },
    });
    const server = {
      ...helper,
      roles: [{ role: 'runner', propertyId: p, outletId: restaurantId }],
    };
    const printer = new MobilePrintController(db);
    const rules = ['breakfast', 'breakfastPeriod', 'worksheet', 'sales'].map((kind) => ({
      kind,
      event: 'manual',
      copies: 1,
      printer: 'Breakfast',
      gateway: null,
    }));
    rules.push({ ...rules[0]!, event: 'reprint', copies: 2 });
    await db.$executeRaw`INSERT INTO print_profiles ("propertyId",kind,settings) VALUES (${p},${'rules:' + outletId},${JSON.stringify(rules)}::jsonb)`;
    for (const selected of [day, yesterday, '2000-01-01']) {
      const summary = await c.list(p, server, selected, '1');
      expect(summary).toMatchObject({
        day: selected,
        reportOutlet: outletId,
        canAmendHistory: false,
        rights: { reports: true },
      });
      expect(await printer.rules(server, outletId)).toEqual(
        rules.filter((row) => row.kind !== 'sales'),
      );
    }
    await expect(
      printer.rules(
        { ...helper, roles: [{ role: 'bar', propertyId: p, outletId: restaurantId }] },
        outletId,
      ),
    ).rejects.toThrow();
    await expect(printer.rules({ ...server, lockedStation: 'hot' }, outletId)).rejects.toThrow();
    await expect(
      printer.rules({ ...server, roles: [{ role: 'runner', propertyId: randomUUID() }] }, outletId),
    ).rejects.toThrow();
    await expect(printer.templates(server, outletId)).rejects.toThrow();
    expect(await printer.rules(actor, outletId)).toEqual(rules);
    await db.$executeRaw`DELETE FROM print_profiles WHERE "propertyId"=${p}`;
    await db.outlet.delete({ where: { id: restaurantId } });
    const rollup = await c.report(p, actor, yesterday, day);
    expect(rollup.calendarDays).toBe(2);
    expect(rollup.days).toHaveLength(1);
    expect(rollup.totals).toMatchObject({
      occupied: 2,
      guests: 5,
      served: 4,
      delivered: 3,
      dineIn: 1,
      missed: 1,
      deliveries: 2,
      units: 2,
      billed: 200000,
      due: 100000,
    });
    expect(rollup.meals).toContainEqual({ name: 'Omelette', count: 2 });
    expect(rollup.methods).toContainEqual({ method: 'manual_pos', billed: 100000, due: 0 });
    expect(JSON.stringify(rollup)).not.toContain('Additional');
    const unpaid = later.bills.find((b) => b.due)!;
    const payment = {
      expectedMethod: 'manual_transfer' as const,
      amountMinor: 100000,
      reference: randomUUID(),
    };
    await expect(till.confirmBreakfast(outletId, unpaid.id, helper, payment)).rejects.toThrow(
      /payment access/,
    );
    await db.$executeRaw`UPDATE breakfast_permissions SET overrides='{"payment":true}' WHERE "userId"=${helper.id}`;
    await till.confirmBreakfast(outletId, unpaid.id, helper, payment);
    expect((await board()).bills.every((b) => !b.due)).toBe(true);
    await db.$executeRaw`UPDATE breakfast_permissions SET overrides='{"payment":true,"view":false}' WHERE "userId"=${helper.id}`;
    await expect(c.list(p, helper)).rejects.toThrow(/access/);
    const r = await db.roleAssignment.findFirstOrThrow({ where: { userId: helper.id } });
    const config = {
      extras: 'automatic',
      freeExtras: 1,
      requirePreparation: true,
      requireClaim: true,
      corrections: 'approval',
      delegates: [{ assignment: r.id, start: day, end: day, limit: 1 }],
    };
    await settings(config, 1);
    await expect(settings({}, 1)).rejects.toThrow(/changed/);
    await db.$executeRaw`UPDATE breakfast_permissions SET overrides='{}' WHERE "userId"=${helper.id}`;
    expect((await c.list(p, helper)).rights.approve).toBe(true);
    const testRoom = randomUUID();
    await db.room.create({ data: { id: testRoom, number: '888', propertyId: p } });
    const send = (
      revision: number,
      key: Change['action'],
      params: Partial<Change>,
      staff = actor,
    ) => c.change(p, staff, action(revision, key, { roomId: testRoom, ...params }));
    await send(0, 'register', { guests: ['Z'] });
    await send(1, 'add', { guests: ['Y'] });
    await send(2, 'add', { guests: ['W'] });
    await send(3, 'add', { guests: ['V'] });
    const info = async () => (await board()).rooms.find((r) => r.id === testRoom)!.people!;
    expect((await info()).map((e) => e.status)).toEqual([
      'waiting',
      'waiting',
      'pending',
      'pending',
    ]);
    const extras = { slots: [2, 3], reason: 'Group stay' };
    await expect(
      c.change(p, helper, action(4, 'approve', { ...extras, roomId: testRoom })),
    ).rejects.toThrow(/limit/);
    await c.change(p, helper, action(4, 'approve', { ...extras, slots: [2], roomId: testRoom }));
    await send(5, 'reject', { slots: [3], reason: 'No allowance' }, lead);
    await send(6, 'request', {
      mode: 'delivery',
      meal: 'Toast',
      slots: [0],
      instructions: 'No butter',
    });
    const one = { slots: [0] };
    await expect(send(7, 'ready', one)).rejects.toThrow(/preparing/);
    await send(7, 'accept', one);
    await send(8, 'prepare', one);
    await send(9, 'ready', one);
    await expect(send(10, 'serve', { ...one, method: 'manual_pos' })).rejects.toThrow(/Claim/);
    await send(10, 'claim', one);
    await expect(send(11, 'serve', { ...one, method: 'manual_pos' }, lead)).rejects.toThrow(
      /Claim/,
    );
    await send(11, 'fail', { ...one, reason: 'No answer' });
    expect((await board()).bills).toHaveLength(2);
    await send(12, 'claim', one, lead);
    await send(13, 'serve', { ...one, method: 'manual_pos' }, lead);
    const fix = { slots: [3], reason: 'Booking updated' };
    await send(14, 'reset', fix);
    await expect(send(15, 'confirmReset', fix)).rejects.toThrow(/Another/);
    await send(15, 'denyReset', fix, lead);
    await c.closeService(p, actor, { day, closed: true, reason: 'Shift end' });
    await expect(send(16, 'add', { guests: ['guest'] })).rejects.toThrow(/closed/);
    await c.closeService(p, lead, { day, closed: false, reason: 'Late request' });
    expect((await c.exceptions(p, actor, day, day)).events.some((e) => e.action === 'fail')).toBe(
      true,
    );
    await settings({ extras: 'blocked' }, 2);
    await expect(send(16, 'add', { guests: ['guest'] })).rejects.toThrow(/Forbidden/);
    await settings({ blocked: ['approve'], roles: { kitchen: { occupancy: true } } }, 3);
    const cook = { ...helper, roles: [{ role: 'kitchen', propertyId: p }] };
    const kitchen = await c.list(p, cook);
    expect(kitchen.rights).toMatchObject({ occupancy: true, approve: false, financial: false });
    expect(kitchen.bills).toEqual([]);
    expect(kitchen.rooms.find((x) => x.id === testRoom)?.people?.[0].guest).toBe('Guest 1');
    await expect(c.exceptions(p, cook, day, day)).rejects.toThrow();
    const superAdmin = { ...actor, roles: [{ role: 'group_admin', propertyId: p }] };
    expect((await c.list(p, superAdmin)).rights.approve).toBe(true);
    await db.$executeRaw`UPDATE breakfast_permissions SET overrides='{"approve":true}' WHERE "userId"=${helper.id}`;
    expect((await c.list(p, cook)).rights.approve).toBe(false);
    await settings({ blocked: ['approve'], exceptionsAllowed: ['approve'] }, 4);
    expect((await c.list(p, cook)).rights.approve).toBe(true);
    expect((await c.list(p, actor)).rights.approve).toBe(false);
    expect((await c.list(p, cook)).rights.afterHours).toBe(false);
    await db.roleAssignment.deleteMany({ where: { userId: helper.id } });
    expect(
      await db.$queryRaw`SELECT 1 FROM breakfast_permissions WHERE "userId"=${helper.id}`,
    ).toEqual([]);
    await expect(act(action(12, 'vacant', { reason: 'Turnover' }))).rejects.toThrow(/existing/);
    await expect(act(action(12, 'reset', { slots: [2], reason: 'Invalid reset' }))).rejects.toThrow(
      /served/,
    );
    const operator = {
      ...actor,
      grants: [{ propertyId: p, tasks: ['breakfast.supervise' as const] }],
    };
    const limited = { ...actor, roles: [{ role: 'front_desk', propertyId: p }] };
    const past = '2000-01-02';
    const amendment = action(0, 'register', {
      day: past,
      amendHistory: true,
      guests: ['Booking verified'],
      reason: 'Verified against the reception register',
    });
    expect((await c.list(p, operator, past)).canAmendHistory).toBe(true);
    expect((await c.list(p, operator, past)).canAmendHistory).toBe(true);
    await expect(c.change(p, limited, amendment)).rejects.toThrow(/supervisor/);
    await expect(
      c.change(p, { ...owner, roles: [{ ...owner.roles[0]!, outletId }] }, amendment),
    ).rejects.toThrow();
    await expect(c.change(p, operator, { ...amendment, amendHistory: undefined })).rejects.toThrow(
      /date changed/,
    );
    await expect(c.change(p, operator, { ...amendment, day })).rejects.toThrow(
      /different service date/,
    );
    await expect(c.change(p, operator, { ...amendment, reason: undefined })).rejects.toThrow(
      /reason/,
    );
    await expect(
      c.change(p, operator, { ...amendment, action: 'serve', slots: [0] }),
    ).rejects.toThrow(/correction/);
    const previousOrderCount = await db.order.count({ where: { propertyId: p } });
    expect(await c.change(p, operator, amendment)).toEqual({ orderId: null });
    await expect(c.change(p, operator, { ...amendment, requestId: randomUUID() })).rejects.toThrow(
      /updated/,
    );
    const amendedRoom = (await c.list(p, operator, past)).rooms.find((room) => room.id === roomId);
    expect(amendedRoom?.people).toMatchObject([{ guest: 'Booking verified', status: 'waiting' }]);
    expect(
      await db.auditLog.findFirst({
        where: {
          propertyId: p,
          actorId: owner.id,
          action: 'breakfast.register',
          after: { path: ['historicalCorrection'], equals: true },
        },
      }),
    ).toMatchObject({ reason: amendment.reason, after: { day: past, revision: 1 } });
    expect((await c.exceptions(p, operator, past, past)).events).toMatchObject([
      { day: past, action: 'register', reason: amendment.reason },
    ]);
    const diner = {
      guest: 'Diner',
      status: 'served',
      mode: 'restaurant',
      by: actor.id,
      at: past + 'T08:00:00Z',
      stay: null,
    };
    await db.$executeRaw`UPDATE breakfast_register SET entries=${JSON.stringify([diner])}::jsonb
      WHERE "propertyId"=${p} AND "roomId"=${roomId} AND "serviceDate"=${past}::date`;
    const fixPast = action(1, 'reset', {
      day: past,
      amendHistory: true,
      slots: [0],
      reason: 'Verified with restaurant',
    });
    expect(await c.change(p, operator, fixPast)).toEqual({ orderId: null });
    expect(
      (await c.list(p, operator, past)).rooms.find((record) => record.id === roomId)?.people,
    ).toMatchObject([{ status: 'waiting', guest: 'Diner' }]);
    const historicService = action(0, 'recordPastService', {
      roomId: other,
      day: past,
      amendHistory: true,
      guests: ['Historical booking'],
      meal: 'Omelette',
      reason: 'Verified against the restaurant record',
    });
    await expect(c.change(p, limited, historicService)).rejects.toThrow(/supervisor/);
    await expect(c.change(p, operator, { ...historicService, mode: 'delivery' })).rejects.toThrow(
      /payment method/,
    );
    const confirmed = await Promise.all([
      c.change(p, operator, historicService),
      c.change(p, operator, historicService),
    ]);
    expect(confirmed).toEqual([{ orderId: null }, { orderId: null }]);
    expect(
      (await c.list(p, operator, past)).rooms.find((record) => record.id === other),
    ).toMatchObject({
      revision: 1,
      people: [
        { status: 'served', mode: 'restaurant', guest: 'Historical booking', meal: 'Omelette' },
      ],
    });
    await expect(
      c.change(p, operator, {
        ...historicService,
        revision: 1,
        requestId: randomUUID(),
        slots: [0],
        guests: undefined,
      }),
    ).rejects.toThrow(/approved guests/);
    const existingDiner = action(2, 'recordPastService', {
      day: past,
      amendHistory: true,
      slots: [0],
      reason: 'Verified with restaurant',
    });
    expect(await c.change(p, operator, existingDiner)).toEqual({ orderId: null });
    expect(
      (await c.list(p, operator, past)).rooms.find((record) => record.id === roomId),
    ).toMatchObject({
      revision: 3,
      people: [{ status: 'served', guest: 'Diner', mode: 'restaurant' }],
    });
    const historyEvents = await c.exceptions(p, operator, past, past);
    expect(
      historyEvents.events.filter((event) => event.action === 'recordPastService'),
    ).toHaveLength(2);
    expect(await db.order.count({ where: { propertyId: p } })).toBe(previousOrderCount);
    expect((await board()).rooms.find((room) => room.id === roomId)?.people).not.toEqual(
      amendedRoom?.people,
    );
    const batchDay = '2000-01-03';
    await c.change(p, operator, { ...amendment, day: batchDay, requestId: randomUUID() });
    const batch = pastRoomsInput.parse({
      day: batchDay,
      reason: 'Verified against guest register',
      policyRevision: (await c.list(p, operator, batchDay)).policy.revision,
      rooms: [
        { roomId: other, revision: 0, requestId: randomUUID(), guests: ['Room B'] },
        { roomId, revision: 1, requestId: randomUUID(), slots: [0] },
      ],
    });
    expect(
      pastRoomsInput.safeParse({ ...batch, rooms: [batch.rooms[0], batch.rooms[0]] }).success,
    ).toBe(false);
    await expect(
      c.recordPastRooms(p, operator, { ...batch, method: 'manual_pos' }),
    ).rejects.toThrow(/delivery/);
    await expect(c.recordPastRooms(p, limited, batch)).rejects.toThrow(/supervisor/);
    await expect(
      c.recordPastRooms(p, operator, {
        ...batch,
        rooms: [batch.rooms[0]!, { ...batch.rooms[1]!, revision: 0 }],
      }),
    ).rejects.toThrow(/updated/);
    expect(
      (await c.list(p, operator, batchDay)).rooms.find((r) => r.id === other)?.people,
    ).toBeNull();
    await expect(
      c.recordPastRooms(p, operator, {
        ...batch,
        rooms: [batch.rooms[0]!, { ...batch.rooms[1]!, slots: [1] }],
      }),
    ).rejects.toThrow(/approved guests/);
    expect(await c.recordPastRooms(p, operator, batch)).toEqual({ count: 2 });
    expect(await c.recordPastRooms(p, operator, batch)).toEqual({ count: 2 });
    const recorded = (await c.list(p, operator, batchDay)).rooms.filter((r) =>
      [other, roomId].includes(r.id),
    );
    expect(recorded.map((r) => r.people?.[0]?.status)).toEqual(['served', 'served']);
    expect(
      (await c.exceptions(p, operator, batchDay, batchDay)).events.filter(
        (e) => e.action === 'recordPastService',
      ),
    ).toHaveLength(2);
    expect(await db.order.count({ where: { propertyId: p } })).toBe(previousOrderCount);
    const manager = { ...actor, roles: [{ role: 'manager', propertyId: p }] };
    const future = '2099-03-20';
    await expect(c.list(p, limited, future)).rejects.toThrow();
    const upcoming = {
      ...batch,
      day: future,
      mode: 'delivery' as const,
      method: 'manual_pos' as const,
      rooms: [roomId, other].map((roomId) => ({
        roomId,
        revision: 0,
        requestId: randomUUID(),
        guests: ['Booking'],
      })),
    };
    await expect(c.recordPastRooms(p, manager, upcoming)).rejects.toMatchObject({ status: 403 });
    await expect(c.recordPastRooms(p, operator, upcoming)).resolves.toEqual({ count: 2 });
    await c.recordPastRooms(p, operator, upcoming);
    const scheduled = await c.list(p, operator, future);
    expect(scheduled.bills).toHaveLength(2);
    expect(scheduled.bills.every((b) => b.due === 100000 && b.status === 'placed')).toBe(true);
    expect(scheduled.rooms.filter((r) => r.people?.[0]?.scheduled).length === 2).toBe(true);
    const earlier = action(1, 'recordPastService', {
      ...historicService,
      requestId: randomUUID(),
      revision: 1,
      slots: [0],
      guests: undefined,
      mode: 'delivery',
      method: 'manual_pos',
    });
    const charge = await c.change(p, operator, earlier);
    expect((await c.change(p, operator, earlier)).orderId).toBe(charge.orderId);
    expect((await c.list(p, operator, past)).bills).toMatchObject([
      { status: 'completed', due: 100000 },
    ]);
    await expect(
      c.change(p, operator, { ...earlier, requestId: randomUUID(), revision: 2 }),
    ).rejects.toThrow();
    const delegated = {
      ...limited,
      grants: [{ propertyId: p, tasks: ['breakfast.record' as const] }],
    };
    expect((await c.list(p, delegated, future)).canRecord).toBe(true);
    expect((await c.list(p, delegated, future)).rights.payment).toBe(false);
    await expect(
      c.list(
        p,
        { ...delegated, grants: [{ propertyId: randomUUID(), tasks: ['breakfast.record'] }] },
        future,
      ),
    ).rejects.toThrow();
    const supervisor = {
      ...limited,
      grants: [{ propertyId: p, tasks: ['breakfast.supervise' as const] }],
    };
    const edit = action(2, 'amendGuest', {
      roomId: other,
      day: past,
      amendHistory: true,
      guests: ['Booking corrected'],
      slots: [0],
      reason: 'Verified room ledger',
      meal: 'Eggs',
    });
    await expect(c.change(p, delegated, edit)).rejects.toThrow(/supervisor/);
    await expect(
      c.change(p, { ...supervisor, lockedStation: true } as typeof supervisor, edit),
    ).rejects.toThrow();
    await c.change(p, supervisor, edit);
    const revised = await c.list(p, supervisor, past);
    expect(revised.rooms.find((r) => r.id === other)?.people?.[0]).toMatchObject({
      guest: 'Booking corrected',
      meal: 'Eggs',
      orderId: charge.orderId,
      status: 'served',
    });
    expect(revised.rights.payment).toBe(false);
    expect(revised.bills).toHaveLength(1);
    const attendanceDay = '2000-01-08';
    const initial = pastRoomsInput.parse({
      day: attendanceDay,
      reason: 'Attendance sheets',
      policyRevision: revised.policy.revision,
      rooms: [roomId, other].map((roomId) => ({
        roomId,
        requestId: randomUUID(),
        revision: 0,
        guests: ['Ref'],
        attendance: 'register',
      })),
    });
    await c.recordPastRooms(p, operator, initial);
    const outcomes = pastRoomsInput.parse({
      ...initial,
      rooms: [
        { roomId, revision: 1, slots: [0], requestId: randomUUID(), attendance: 'missed' },
        { roomId: other, revision: 1, slots: [0], requestId: randomUUID(), attendance: 'declined' },
      ],
    });
    await expect(
      c.recordPastRooms(p, operator, {
        ...outcomes,
        rooms: [outcomes.rooms[0], { ...outcomes.rooms[1], revision: 0 }],
      }),
    ).rejects.toThrow();
    expect(
      (await c.list(p, operator, attendanceDay)).rooms.filter(
        (r) => r.people?.[0].status === 'waiting',
      ),
    ).toHaveLength(2);
    await c.recordPastRooms(p, operator, outcomes);
    await c.recordPastRooms(p, operator, outcomes);
    const marked = await c.list(p, operator, attendanceDay);
    expect(marked.bills).toHaveLength(0);
    expect(marked.rooms.find((r) => r.id === roomId)?.people?.[0].status).toBe('missed');
    expect(marked.rooms.find((r) => r.id === other)?.people?.[0].status).toBe('declined');
    const billingDay = '2000-01-09';
    await c.recordPastRooms(p, operator, {
      ...upcoming,
      day: billingDay,
      policyRevision: revised.policy.revision,
      rooms: upcoming.rooms.map((r) => ({ ...r, requestId: randomUUID() })),
    });
    const invoices = (await c.list(p, operator, billingDay)).bills;
    const pay = {
      batchId: randomUUID(),
      currency: 'NGN',
      verified: true as const,
      totalMinor: 200000,
      lines: invoices.map((b) => ({
        orderId: b.id,
        revision: b.financialRevision,
        amountMinor: b.due,
        expectedMethod: 'manual_pos' as const,
      })),
    };
    await expect(till.bulkBreakfast(outletId, limited, pay)).rejects.toThrow();
    await expect(
      till.bulkBreakfast(outletId, lead, {
        ...pay,
        lines: [pay.lines[0], { ...pay.lines[1], revision: 99 }],
      }),
    ).rejects.toThrow();
    expect((await c.list(p, operator, billingDay)).bills.every((b) => b.due === 100000)).toBe(true);
    await expect(till.bulkBreakfast(outletId, lead, pay)).rejects.toThrow(/ended shift/);
    // The authorised till can settle when the service day is still open.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(billingDay + 'T16:00:00Z'));
      const paidBatch = await till.bulkBreakfast(outletId, lead, pay);
      expect(await till.bulkBreakfast(outletId, lead, pay)).toEqual(paidBatch);
      expect((await c.list(p, operator, billingDay)).bills.filter((b) => !b.due)).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
    const mixedDay = '2000-01-06';
    const mixed = pastRoomsInput.parse({
      day: mixedDay,
      reason: 'Checked delivery slips',
      policyRevision: revised.policy.revision,
      rooms: [
        {
          roomId,
          guests: ['Restaurant guest'],
          mode: 'restaurant',
          revision: 0,
          requestId: randomUUID(),
        },
        {
          roomId: other,
          guests: ['Delivery guest'],
          mode: 'delivery',
          method: 'manual_pos',
          quantity: 1,
          revision: 0,
          requestId: randomUUID(),
        },
      ],
    });
    await c.recordPastRooms(p, operator, mixed);
    await c.recordPastRooms(p, operator, mixed);
    const summary = await c.list(p, operator, mixedDay);
    expect(summary.bills).toHaveLength(1);
    expect(summary.bills[0]?.due).toBe(100000);
    expect(summary.rooms.find((r) => r.id === other)?.people?.[0]?.orderId).toBe(
      summary.bills[0]?.id,
    );
    expect(summary.rooms.find((r) => r.id === roomId)?.people?.[0]?.orderId).toBeUndefined();
    expect(
      (await c.list(p, { ...manager, roles: [{ propertyId: p, outletId, role: 'manager' }] }, past))
        .canCorrect,
    ).toBe(false);
    await expect(
      c.list(
        p,
        { ...manager, roles: [{ propertyId: p, outletId: randomUUID(), role: 'manager' }] },
        past,
      ),
    ).rejects.toThrow();
    await c.change(p, supervisor, { ...edit, requestId: randomUUID(), day: future, revision: 1 });
    const corrected = await c.list(p, supervisor, future);
    expect(corrected.rooms.find((r) => r.id === other)?.people?.[0]).toMatchObject({
      guest: 'Booking corrected',
      meal: 'Eggs',
      scheduled: true,
    });
    expect(corrected.bills).toHaveLength(2);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(future + 'T08:30:00Z'));
      await c.change(
        p,
        operator,
        action(1, 'recordPastService', {
          day: future,
          slots: [0],
          amendHistory: true,
          reason: 'Confirmed delivery',
          mode: 'delivery',
        }),
      );
      const fulfilled = await c.list(p, operator, future);
      expect(fulfilled.bills).toHaveLength(2);
      expect(
        fulfilled.bills.filter((b) => b.status === 'completed' && b.due === 100000),
      ).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
    // One combined charge, then an independent bill for a repeat serving.
    const serviceRoom = randomUUID();
    await db.room.create({ data: { id: serviceRoom, number: '775', propertyId: p } });
    const role = (role: string) => ({ ...actor, roles: [{ propertyId: p, role }] });
    const cashier = role('cashier'),
      director = role('director'),
      accountant = role('accountant');
    const snapshot = await c.list(p, cashier);
    const rev = snapshot.policy.revision;
    expect(snapshot.canRecord).toBe(true);
    const combined = action(0, 'recordPastService', {
      roomId: serviceRoom,
      amendHistory: true,
      policyRevision: rev,
      guests: ['Room 775'],
      mode: 'delivery',
      method: 'manual_pos',
      reason: 'Breakfast',
      extraBreakfast: 2,
      extraProtein: 3,
    });
    expect(() => breakfastInput.parse({ ...combined, extraBreakfast: -1 })).toThrow();
    expect(() => breakfastInput.parse({ ...combined, extraProtein: 1.5 })).toThrow();
    await expect(c.change(p, director, combined)).rejects.toThrow();
    await expect(
      c.change(p, cashier, { ...combined, servedOnly: true, mode: 'restaurant' }),
    ).rejects.toThrow(/before adding extras/);
    const result = await c.change(p, cashier, combined);
    expect(await c.change(p, cashier, combined)).toEqual(result);
    const billFor = async (id: string | null) =>
      (await c.list(p, director, day, '1')).bills.find((b) => b.id === id)!;
    expect(await billFor(result.orderId)).toMatchObject({
      total: 1000000,
      due: 1000000,
      quantity: 1,
    });
    expect((await billFor(result.orderId)).lines).toContainEqual(
      expect.objectContaining({ name: 'Extra Breakfast Protein', quantity: 3, total: 300000 }),
    );
    await till.confirmBreakfast(outletId, result.orderId!, cashier, {
      expectedMethod: 'manual_pos',
      amountMinor: 1000000,
      reference: randomUUID(),
    });
    const rates = {
      revision: rev,
      prices: { delivery: 110000, breakfast: 305000, protein: 115000 },
    };
    for (const who of [cashier, director]) await expect(c.prices(p, who, rates)).rejects.toThrow();
    await c.prices(p, accountant, rates);
    await expect(c.prices(p, manager, rates)).rejects.toThrow(/changed/);
    const more = action(1, 'recordPastService', {
      roomId: serviceRoom,
      amendHistory: true,
      slots: [0],
      policyRevision: rev,
      reason: 'Another serving',
      mode: 'restaurant',
      method: 'manual_pos',
      extraProtein: 2,
    });
    await expect(c.change(p, cashier, more)).rejects.toThrow(/settings changed/);
    const second = await c.change(p, cashier, {
      ...more,
      servedOnly: true,
      policyRevision: rev + 1,
    });
    expect(await billFor(second.orderId)).toMatchObject({
      total: 230000,
      due: 230000,
      quantity: 0,
    });
    expect(await billFor(result.orderId)).toMatchObject({ total: 1000000, due: 0 });
    expect((await c.report(p, director, day, day)).totals).toMatchObject({
      extraProtein: 5,
      extraBreakfast: 2,
      proteinMinor: 530000,
      breakfastMinor: 600000,
    });
    // A rejected settlement must roll back the room revision, order and action together.
    const retry = { ...more, revision: 2, requestId: randomUUID(), policyRevision: rev + 1 };
    const count = await db.order.count({ where: { propertyId: p } });
    await expect(
      c.change(p, cashier, {
        ...retry,
        settlement: { kind: 'paid', verified: true, amount: 230001, reference: randomUUID() },
      }),
    ).rejects.toThrow(/amount changed/);
    await expect(
      c.change(p, cashier, {
        ...retry,
        settlement: { kind: 'executive', amount: 230000, beneficiary: randomUUID() },
      }),
    ).rejects.toThrow();
    expect(await db.order.count({ where: { propertyId: p } })).toBe(count);
    const retried = await c.change(p, cashier, retry);
    expect(await billFor(retried.orderId)).toMatchObject({ due: 230000 });
    await c.prices(p, manager, { ...rates, revision: rev + 1 });
  } finally {
    await db.roleAssignment.deleteMany({ where: { userId: helper.id } });
    await db.user.deleteMany({ where: { id: helper.id } });
    await db.$executeRaw`DELETE FROM breakfast_register WHERE "propertyId"=${p}`;
    const order = { order: { propertyId: p } };
    await db.payment.deleteMany({ where: order });
    await db.orderEvent.deleteMany({ where: order });
    await db.orderItem.deleteMany({ where: order });
    await db.order.deleteMany({ where: { propertyId: p } });
    await db.outletMenuItem.deleteMany({ where: { outletId } });
    await db.menuItem.deleteMany({ where: { propertyId: p } });
    await db.room.deleteMany({ where: { propertyId: p } });
    await db.outlet.deleteMany({ where: { propertyId: p } });
    await db.property.deleteMany({ where: { id: p } });
    await db.$disconnect();
  }
});
