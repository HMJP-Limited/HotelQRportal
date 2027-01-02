import { StaffService } from '../staff/staff.service.js';
import { dailyKitchen } from '../staff/kitchen-report.js';
import { reviewTerminal, terminalStatement } from '../payment/terminal-review.js';
import { loadSupply, reserveOrderStock } from '../catalog/catalog-inventory.js';
import { correctSplit } from './split-correction.js';
import { review, reconcile } from './split-reconciliation.js';
import { workflowSchema, saveWorkflow, chooseStaff } from './split-workflow.js';
import { assign, balances, ledger, divide } from './settlement.js';
import { SummaryController } from '../finance/pos-summary.js';
import {
  personalOrders,
  historyQuery,
  personalStats,
  statsQuery,
} from '../order/assisted-history.js';
import { randomUUID as uid } from 'node:crypto';
import { it, expect } from 'vitest';
import { PrismaClient } from '@prisma/client';
import {
  operations,
  routeItems,
  prepBoard,
  ticketAction,
  simulateEntry,
  operationsEdit,
} from './pos-operations.js';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';
import { reloadActor } from './transaction-policy.js';
it('routes mixed bills atomically and matches one payment with separate simulated evidence', async () => {
  const db = new PrismaClient(),
    propertyId = uid(),
    source = uid(),
    bar = uid(),
    id = uid(),
    reason = 'Prepare test',
    number = 'QA-' + id.slice(0, 6);
  try {
    await db.property.create({
      data: { id: propertyId, name: 'Test hotel', checkoutMethods: ['manual_pos'] },
    });
    await db.outlet.createMany({
      data: [source, bar].map((id) => ({
        id,
        propertyId,
        type: 'restaurant',
        isAcceptingOrders: true,
        nameI18n: { en: id === bar ? 'Inner Bar' : 'Restaurant' },
      })),
    });
    async function login(outletId: string, role: string) {
      const id = uid();
      await db.user.create({
        data: {
          id,
          propertyId,
          name: role,
          email: id + '@example.invalid',
          status: 'active',
          roleAssignments: { create: { outletId, role, propertyId } },
        },
      });
      return reloadActor(db, id);
    }
    const cashier = await login(source, 'cashier'),
      cook = await login(source, 'kitchen'),
      bartender = await login(bar, 'bar');
    const food = uid(),
      drink = uid();
    for (const menuItemId of [food, drink]) {
      await db.menuItem.create({
        data: {
          propertyId,
          id: menuItemId,
          sku: (menuItemId === drink ? 'TDH-RED-' : 'TDH-BLUE-') + '123',
          baseNameI18n: { en: 'Sample' },
          baseDescI18n: {},
        },
      });
      await db.outletMenuItem.create({
        data: { id: uid(), menuItemId, outletId: source, priceMinor: 35000 },
      });
    }
    const items = await db.outletMenuItem.findMany({ where: { outletId: source } });
    await db.order.create({
      data: {
        id,
        number,
        outletId: source,
        propertyId,
        paymentMethod: 'manual_pos',
        totalMinor: 70000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        subtotalMinor: 70000,
        events: {
          create: { toStatus: 'placed', revision: 1, actorType: 'staff', actorId: cashier.id },
        },
        items: {
          create: items.map((i) => ({
            outletMenuItemId: i.id,
            quantity: 1,
            unitPriceMinor: 35000,
            linePriceMinor: 35000,
            menuItemSnapshot: {
              menuSection: i.menuItemId === drink ? 'drinks' : 'food',
              name: 'Sample',
            },
          })),
        },
      },
    });
    const route = () => db.$transaction((tx) => routeItems(tx, id, undefined, cashier.id));
    await route();
    const board = () => prepBoard(db, propertyId, cashier);
    expect((await board()).enabled).toBe(false);
    const config = operationsEdit.parse({
      area: 'routing',
      revision: 0,
      reason,
      settings: { enabled: true, rules: [{ source, food: source, drinks: bar, autoPrint: true }] },
    });
    await operations(db, propertyId, cashier.id, config);
    await expect(operations(db, propertyId, cashier.id, config)).rejects.toThrow(/changed/);
    // Food stays at the ordering restaurant, even with split preparation enabled.
    const local = await db.order.create({
      data: {
        number: 'L-' + uid().slice(0, 12),
        outletId: source,
        propertyId,
        paymentMethod: 'manual_pos',
        totalMinor: 35000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        subtotalMinor: 35000,
        items: {
          create: {
            outletMenuItemId: items.find((i) => i.menuItemId === food)!.id,
            quantity: 1,
            unitPriceMinor: 35000,
            linePriceMinor: 35000,
            menuItemSnapshot: { menuSection: 'food', name: 'Local dish' },
          },
        },
      },
    });
    await db.$transaction((tx) => routeItems(tx, local.id));
    expect((await board()).tickets).toHaveLength(0);
    expect((await prepBoard(db, propertyId, bartender)).tickets).toHaveLength(0);
    expect(
      await new ManualPaymentsController(db).paymentMethod(source, cashier, local.number),
    ).toMatchObject({ split: false });
    await expect(route()).rejects.toThrow(/Cannot route/);
    expect((await board()).tickets).toHaveLength(0);
    await db.outletMenuItem.create({
      data: { menuItemId: drink, outletId: bar, priceMinor: 99000 },
    });
    await route();
    expect((await board()).tickets).toHaveLength(2);
    const foodTicket = (await prepBoard(db, propertyId, cook)).tickets.find((t) => t.work)!;
    expect(foodTicket.lines[0]).toMatchObject({ amount: 35000 });
    const incoming = await dailyKitchen(db, bar, undefined, {});
    expect(incoming.transactions).toMatchObject([
      { number, incoming: true, split: true, total: 35000, due: 35000 },
    ]);
    const ownKitchen = await dailyKitchen(db, source, undefined, {});
    expect(ownKitchen.transactions.filter((t) => t.number === number)).toMatchObject([
      { incoming: false, split: true, total: 35000, due: 35000 },
    ]);
    const barView = await prepBoard(db, propertyId, bartender);
    expect(barView.tickets).toHaveLength(1);
    const drinkTicket = barView.tickets[0]!;
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`update prep_tickets set archived_at=now() where order_id=${id}`;
      expect((await prepBoard(tx, propertyId, cashier)).tickets).toHaveLength(0);
      expect(
        (await prepBoard(tx, propertyId, cashier, source, undefined, 'day')).tickets,
      ).toHaveLength(2);
      expect(
        (await prepBoard(tx, propertyId, cashier, source, '2001-01-01', 'day')).tickets,
      ).toHaveLength(0);
      await tx.$executeRaw`update prep_tickets set archived_at=null where order_id=${id}`;
    });
    const splitHistory = await prepBoard(db, propertyId, cashier, source, undefined, 'day');
    expect(splitHistory.tickets).toHaveLength(2);
    expect(splitHistory.tickets.reduce((n, t) => n + t.transaction!.total, 0)).toBe(70000);
    expect(
      (await prepBoard(db, propertyId, bartender, bar, undefined, 'day')).tickets,
    ).toMatchObject([{ destination: bar, transaction: { total: 35000 } }]);
    expect(
      (await prepBoard(db, propertyId, cook, source, undefined, 'shift')).report?.range,
    ).toBeTruthy();
    expect(
      (await prepBoard(db, propertyId, cashier, source, undefined, 'last_shift')).tickets,
    ).toHaveLength(0);
    await expect(prepBoard(db, propertyId, bartender, source, undefined, 'day')).rejects.toThrow();

    const kds = new StaffService(
      db,
      undefined!,
      undefined!,
      undefined!,
      undefined!,
      undefined!,
      undefined!,
    );
    expect(await kds.getKdsTickets(bar, bartender, true)).toMatchObject([
      {
        id: drinkTicket.id,
        status: 'placed',
        split: true,
        route: { destination: bar },
        items: [{ quantity: 1 }],
      },
    ]);
    expect(
      (await kds.getKdsTickets(source, cook, true)).filter((t) => t.number === number),
    ).toMatchObject([{ id: foodTicket.id, status: 'placed', route: { destination: source } }]);
    await expect(kds.getKdsTickets(bar, cook, true)).rejects.toThrow(
      'No preparation-station access',
    );
    expect(drinkTicket.section).toBe('drinks');
    expect(drinkTicket.incoming).toBe(true);
    expect(drinkTicket.auto).toBe(true);
    await db.$executeRaw`INSERT INTO print_profiles ("propertyId",kind,settings)
      VALUES (${propertyId},'automatic','{"sales":false,"kitchen":true,"bar":false}'::jsonb)`;
    expect((await prepBoard(db, propertyId, bartender)).tickets[0]?.auto).toBe(false);
    const print = { action: 'auto_claim' as const, revision: drinkTicket.revision };
    await expect(
      db.$transaction((tx) => ticketAction(tx, propertyId, drinkTicket.id, bartender, print)),
    ).rejects.toThrow(/Automatic printing is disabled/);
    await db.$executeRaw`DELETE FROM print_profiles WHERE "propertyId"=${propertyId} AND kind='automatic'`;
    const device = await db.staffDevice.create({
      data: {
        propertyId,
        digest: uid(),
        platform: 'windows',
        lastUser: bartender.id,
        status: 'approved',
        terminal: { name: 'Bar QA', outletId: bar, printer: 'Xprinter XP-80' },
      },
    });
    const session = await db.staffRefreshSession.create({
      data: {
        familyId: uid(),
        userId: bartender.id,
        mobilePlatform: 'windows',
        mobileDeviceId: device.id,
        expiresAt: new Date(Date.now() + 600000),
        tokenHash: uid(),
      },
    });
    const stationUser = { ...bartender, familyId: session.id };
    const configuration = workflowSchema.parse({
      outlets: [
        {
          outlet: bar,
          terminal: device.id,
          strategy: 'hybrid',
          food: [],
          drinks: [],
        },
      ],
    });
    await saveWorkflow(db, propertyId, configuration, new Set([source, bar]));
    expect((await prepBoard(db, propertyId, bartender)).tickets[0]?.auto).toBe(false);
    await expect(
      db.$transaction((tx) => ticketAction(tx, propertyId, drinkTicket.id, bartender, print)),
    ).rejects.toThrow(/assigned receiving terminal/);
    const bound = await prepBoard(db, propertyId, stationUser);
    expect(bound.bound).toBe(bar);
    expect(bound.tickets[0]?.auto).toBe(true);
    await db.$transaction((tx) => ticketAction(tx, propertyId, drinkTicket.id, stationUser, print));
    await expect(
      db.$transaction((tx) => ticketAction(tx, propertyId, drinkTicket.id, stationUser, print)),
    ).rejects.toThrow(/current print job/);
    await db.$transaction((tx) =>
      ticketAction(tx, propertyId, drinkTicket.id, stationUser, { ...print, action: 'sent' }),
    );
    await db.staffRefreshSession.delete({ where: { id: session.id } });
    await db.staffDevice.delete({ where: { id: device.id } });
    await saveWorkflow(db, propertyId, workflowSchema.parse({}), new Set([source, bar]));
    expect(foodTicket.incoming).toBe(false);
    const multi = { ...cashier, roles: [...cashier.roles, ...bartender.roles] };
    for (const receiver of [undefined, source, uid()]) {
      expect(
        (await prepBoard(db, propertyId, multi, receiver)).tickets.some((t) => t.incoming),
      ).toBe(false);
    }
    expect(
      (await prepBoard(db, propertyId, multi, bar)).tickets
        .filter((t) => t.incoming)
        .map((t) => t.id),
    ).toEqual([drinkTicket.id]);
    expect((await prepBoard(db, propertyId, cashier, bar)).tickets.some((t) => t.incoming)).toBe(
      false,
    );
    await expect(prepBoard(db, propertyId, cashier, bar, 'invalid')).rejects.toThrow();

    const next = await login(source, 'cashier');
    const register = new SummaryController(db);
    const own = { site: source, mode: 'mine' as const };
    const history = historyQuery.parse({});
    expect((await personalOrders(db, cashier, propertyId, history)).orders[0]).toMatchObject({
      split: true,
      bill: { total: 70000, portions: expect.any(Array) },
      breakfast: false,
    });
    expect((await personalOrders(db, next, propertyId, history)).orders).toHaveLength(0);
    const stats = (actor: typeof cashier, period = 'day') =>
      personalStats(db, actor, propertyId, statsQuery.parse({ period }));
    for (const period of ['day', 'week', 'month', 'year']) {
      expect(await stats(cashier, period)).toMatchObject({
        total: 1,
        paid: 0,
        pending: 1,
        values: [{ outstanding: 35000, sales: 35000 }],
      });
      expect(await stats(next, period)).toMatchObject({ total: 0, pending: 0, paid: 0 });
    }
    // A fully handed-off bill remains visible to its originator but earns no sales credit.
    await db.$executeRaw`update split_sales set staff_id=${next.id} where order_id=${id} and destination=${source}`;
    expect((await personalOrders(db, cashier, propertyId, history)).orders[0]).toMatchObject({
      originOnly: true,
      outletId: source,
      bill: { total: 70000 },
    });
    expect(await stats(cashier)).toMatchObject({ total: 0 });
    expect(await register.read(cashier, own)).toMatchObject({
      bills: [],
      totals: { sales: 0 },
      daily: { incoming: 0, breakfast: 0 },
      splitFlows: [{ incoming: false, orders: 1, sales: 35000, due: 35000 }],
    });
    await db.$executeRaw`update split_sales set staff_id=${cashier.id} where order_id=${id} and destination=${source}`;
    const reader = new ManualPaymentsController(db);
    expect(await reader.paymentMethod(source, next, number)).toMatchObject({
      split: true,
      dueMinor: 70000,
      details: { by: 'cashier', items: [{ quantity: 1 }, { quantity: 1 }] },
    });
    await expect(
      reader.paymentMethod(source, await login(bar, 'cashier'), number),
    ).rejects.toThrow();
    const today = (await register.options(cashier))[0]!.today;
    const historyBoard = await prepBoard(db, propertyId, multi, bar, today);
    expect(historyBoard.tickets).toHaveLength(2);
    expect(historyBoard.tickets.some((t) => t.incoming)).toBe(false);
    for (const days of [1, 7, 31]) {
      const start = new Date(Date.parse(today) - (days - 1) * 86400000).toISOString().slice(0, 10);
      const q = { ...own, start, end: today, variant: 'pending' as const };
      expect(await register.read(cashier, q)).toMatchObject({
        daily: { incoming: 0, breakfast: 0 },
        splitFlows: [{ incoming: false, orders: 1, sales: 35000, executive: 0, due: 35000 }],
        bills: [
          {
            number,
            due: 35000,
            split: true,
            splitSource: 'Restaurant',
            orderedBy: 'cashier',
            splitSourceId: source,
            breakfast: false,
          },
        ],
      });
      expect(await register.read(next, q)).toMatchObject({ bills: [], receipts: [] });
      expect(await register.read(next, { ...q, mode: 'mine_all' })).toMatchObject({ bills: [] });
    }
    await expect(register.read(next, { ...own, mode: 'hotel' })).rejects.toThrow();
    const step = (
      ticket: string,
      user: typeof cook,
      action: 'accept' | 'prepare' | 'ready' | 'claim' | 'sent',
      revision = 1,
    ) => db.$transaction((tx) => ticketAction(tx, propertyId, ticket, user, { action, revision }));
    await expect(step(drinkTicket.id, cook, 'accept')).rejects.toThrow();
    await step(foodTicket.id, cook, 'claim');
    await expect(step(foodTicket.id, cook, 'claim')).rejects.toThrow();
    await step(foodTicket.id, cook, 'sent');
    for (const [ticket, user] of [
      [foodTicket, cook],
      [drinkTicket, bartender],
    ] as const) {
      for (const action of ['accept', 'prepare', 'ready'] as const) {
        await step(ticket.id, user, action);
        const queue = (await kds.getKdsTickets(ticket.destination, user, true)).filter(
          (t) => t.number === number,
        );
        if (action === 'ready') expect(queue).toEqual([]);
        else
          expect(queue).toMatchObject([
            { id: ticket.id, status: action === 'accept' ? 'accepted' : 'preparing' },
          ]);
      }
      expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe(
        ticket === foodTicket ? 'preparing' : 'ready',
      );
    }
    const barCash = await login(bar, 'cashier');
    const supervisor = await login(bar, 'manager');
    const other = await login(bar, 'waiter');
    const billParts = () => balances(db, [id]);
    const drinkPart = (await billParts())[1]!;
    expect(drinkPart.staff_id).toBeNull();
    expect(drinkPart.orderedBy).toBe('cashier');
    const { splitReview } = await import('./supervision.js');
    const scope = { roles: [{ role: 'supervisor' }], tasks: [], blind: false, can: () => false };
    const audit = await splitReview(db, propertyId, scope, drinkPart.number, '');
    expect(audit.orders[0]?.total).toEqual(drinkPart.total);
    expect(audit.orders[0]?.parts.reduce((sum, v) => sum + v.amount, 0)).toBe(drinkPart.total);
    expect(audit.orders[0]?.orderedBy).toBe('cashier');
    expect(
      (
        await splitReview(
          db,
          propertyId,
          { ...scope, roles: [{ role: 'supervisor', outletId: bar }] },
          drinkPart.number,
          '',
        )
      ).orders,
    ).toEqual([]);
    await expect(
      splitReview(db, propertyId, { ...scope, roles: [{ role: 'waiter' }] }, '', ''),
    ).rejects.toThrow();

    expect((await ledger(db, propertyId, cook)).rows).toEqual([]);
    await expect(
      db.$transaction((tx) => assign(tx, propertyId, cashier, drinkPart.id, { version: 1 })),
    ).rejects.toThrow();
    const claim = () =>
      db.$transaction((tx) => assign(tx, propertyId, barCash, drinkPart.id, { version: 1 }));
    const race = await Promise.allSettled([claim(), claim()]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await register.read(barCash, { ...own, site: bar })).toMatchObject({
      daily: { incoming: 35000, breakfast: 0 },
      splitFlows: [{ incoming: true, outlet: 'Restaurant', orders: 1, sales: 35000, due: 35000 }],
    });
    expect((await personalOrders(db, barCash, propertyId, history)).orders[0]).toMatchObject({
      totalMinor: 35000,
      outletId: bar,
      items: [{ quantity: 1 }],
    });
    const change = { version: 2, staffId: other.id, reason: 'Shift handover' };
    await expect(
      db.$transaction((tx) => assign(tx, propertyId, barCash, drinkPart.id, change)),
    ).rejects.toThrow();
    await db.$transaction((tx) => assign(tx, propertyId, supervisor, drinkPart.id, change));
    // A credit handoff must not remove either cashier's ability to review and settle.
    for (const [participant, site] of [
      [cashier, source],
      [barCash, bar],
    ] as const) {
      const entry = (await ledger(db, propertyId, participant, undefined, id)).rows.find(
        (s) => s.id === drinkPart.id,
      );
      expect(entry).toMatchObject({
        bill: {
          remaining: 70000,
          portions: [
            expect.objectContaining({ items: [expect.anything()] }),
            expect.objectContaining({ items: [expect.anything()] }),
          ],
        },
        staff_id: other.id,
        orderedBy: 'cashier',
        name: 'waiter',
        canRequest: true,
        operator: site,
        collectors: [site],
      });
    }
    expect((await ledger(db, propertyId, other, undefined, id)).rows[0]?.collectors).toEqual([]);
    expect(await stats(barCash)).toMatchObject({ total: 0 });
    expect(await stats(other)).toMatchObject({
      total: 1,
      values: [{ sales: 35000, outstanding: 35000 }],
    });
    const terminal = 'TEST123',
      terminals = [{ outlet: source, label: 'Test terminal', terminal }],
      entry = { terminal, channel: 'transfer' as const, amount: 70000, reference: 'REF|123456' };
    await operations(db, propertyId, cashier.id, {
      area: 'moniepoint',
      revision: 0,
      reason,
      settings: { mode: 'simulation', terminals },
    });
    await simulateEntry(db, propertyId, cashier.id, entry);
    await expect(
      simulateEntry(db, propertyId, cashier.id, { ...entry, amount: 1, order: number }),
    ).rejects.toThrow();
    await simulateEntry(db, propertyId, cashier.id, { ...entry, order: number });
    const pay = () =>
      new ManualPaymentsController(db).confirm(source, id, next, {
        amountMinor: entry.amount,
        expectedMethod: 'manual_pos',
        reference: entry.reference,
        moniepoint: { terminal, channel: 'transfer', checked: true },
      });
    await expect(pay()).rejects.toThrow(/Manual matching/);
    expect(await db.payment.count({ where: { orderId: id } })).toBe(0);
    await operations(db, propertyId, cashier.id, {
      area: 'moniepoint',
      revision: 1,
      reason,
      settings: { mode: 'manual', terminals },
    });
    const paid = await pay();
    const row = { ...entry, currency: 'NGN' };
    const check = (...rows: unknown[]) =>
      reviewTerminal(db, propertyId, cashier.id, terminalStatement.parse(rows));
    expect((await check(row)).matched).toBe(1);
    expect((await check(row, row)).matched).toBe(0);
    expect((await check({ ...row, amount: 1 })).rows[0]?.status).toBe('Amount differs');
    expect((await check({ ...row, channel: 'card' })).matched).toBe(0);
    expect((await check({ ...row, terminal: 'DIFFERENT' })).matched).toBe(0);
    expect(terminalStatement.safeParse([{ ...row, currency: 'USD' }]).success).toBe(false);
    expect(await db.payment.count({ where: { orderId: id } })).toBe(1);
    expect(await stats(cashier)).toMatchObject({
      total: 1,
      paid: 1,
      pending: 0,
      values: [{ outstanding: 0 }],
    });
    expect(await stats(next)).toMatchObject({ total: 0, paid: 0 });
    expect(await register.read(cashier, own)).toMatchObject({
      bills: [{ number, due: 0 }],
      daily: { incoming: 0, breakfast: 0 },
      splitFlows: [{ incoming: false, orders: 1, sales: 35000, due: 0 }],
      receipts: [],
    });
    expect(await register.read(next, own)).toMatchObject({
      bills: [],
      receipts: [{ number, amount: 70000 }],
      splitFlows: [],
    });
    expect(await pay()).toEqual(paid);
    expect(await db.payment.count({ where: { orderId: id } })).toBe(1);
    expect((await operations(db, propertyId, cashier.id)).recent).toHaveLength(2);
    expect((await billParts()).map((s) => [s.net, s.due])).toEqual([
      [35000, 0],
      [35000, 0],
    ]);
    expect(await register.read(other, { site: bar, mode: 'mine' })).toMatchObject({
      bills: [{ amount: 35000, due: 0 }],
      receipts: [],
    });
    const rooms = uid();
    await db.outlet.create({
      data: { id: rooms, propertyId, type: 'in_room_dining', nameI18n: { en: 'Rooms' } },
    });
    const products = await Promise.all(
      [food, drink].map((menuItemId) =>
        db.outletMenuItem.create({ data: { outletId: rooms, menuItemId, priceMinor: 100 } }),
      ),
    );
    await operations(db, propertyId, cashier.id, {
      area: 'routing',
      revision: 1,
      reason,
      settings: {
        enabled: true,
        rules: [{ source: rooms, food: source, drinks: bar, autoPrint: false }],
      },
    });
    const createBill = async (automatic = false, charge = 0, units = 1) => {
      const sale = await db.order.create({
        data: {
          number: 'R-' + uid().slice(0, 8),
          propertyId,
          outletId: rooms,
          paymentMethod: 'manual_pos',
          totalMinor: 2400000 + charge,
          serviceChargeMinor: charge,
          taxMinor: 167442,
          subtotalMinor: 2400000,
          items: {
            create: products.map((i, k) => ({
              outletMenuItemId: i.id,
              quantity: units,
              unitPriceMinor: (k ? 900000 : 1500000) / units,
              linePriceMinor: k ? 900000 : 1500000,
              menuItemSnapshot: { menuSection: k ? 'drinks' : 'food', name: k ? 'Juice' : 'Pasta' },
            })),
          },
        },
      });
      await db.$transaction((tx) => routeItems(tx, sale.id));
      if (automatic) return sale.id;
      const [meal, beverage] = await balances(db, [sale.id]);
      for (const [s, user] of [
        [meal!, cashier],
        [beverage!, barCash],
      ] as const)
        await db.$transaction((tx) => assign(tx, propertyId, user, s.id, { version: s.version }));
      return sale.id;
    };
    const post = async (
      order: string,
      mode: 'full' | 'portion' | 'partial',
      amount: number,
      index = 0,
      ref = uid(),
    ) => {
      const s = (await balances(db, [order]))[index]!;
      return reader.splitConfirm(s.destination, order, index ? barCash : cashier, {
        amountMinor: amount,
        expectedMethod: 'manual_pos',
        reference: ref,
        review: {
          mode,
          sale: s.id,
          revision: s.revision,
          remaining: s.remaining,
          due: s.due,
          verified: true,
        },
      });
    };
    const full = await createBill();
    const results = await Promise.allSettled([
      post(full, 'full', 2400000),
      post(full, 'full', 2400000, 1),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.payment.count({ where: { orderId: full } })).toBe(1);
    expect((await balances(db, [full])).map((s) => s.due)).toEqual([0, 0]);
    const second = await createBill();
    const { recordEvidence } = await import('./supervision.js');
    const senior = await db.user.create({
      data: {
        id: uid(),
        email: uid() + '@example.invalid',
        propertyId,
        status: 'active',
        name: 'Accounts',
        roleAssignments: { create: { role: 'accountant', propertyId } },
      },
    });
    const orderNumber = async (id: string) =>
      (await db.order.findUniqueOrThrow({ where: { id } })).number;
    const pair = {
      kind: 'exception',
      id: uid(),
      reason: 'Possible duplicate',
      note: 'Compare payment evidence',
      owner: senior.id,
      due: new Date(Date.now() + 3600000).toISOString(),
      order: await orderNumber(full),
      related: await orderNumber(second),
    };
    const flag = (b: typeof pair) =>
      db.$transaction((tx) => recordEvidence(tx, propertyId, supervisor.id, scope, b));
    await expect(flag({ ...pair, owner: cashier.id })).rejects.toThrow();
    await expect(flag({ ...pair, related: pair.order })).rejects.toThrow();
    await expect(flag(pair)).resolves.toMatchObject({ issue: expect.any(String) });
    await expect(flag(pair)).resolves.toMatchObject({ id: pair.id });
    await expect(
      flag({ ...pair, id: uid(), order: pair.related, related: pair.order }),
    ).rejects.toThrow();
    expect(
      await db.$queryRaw`select count(*)::int as n from operations_cases where property=${propertyId} and category='Settlement'`,
    ).toEqual([{ n: 1 }]);
    expect(await db.payment.count({ where: { orderId: full } })).toBe(1);
    expect(await db.payment.count({ where: { orderId: second } })).toBe(0);
    await post(second, 'portion', 900000, 1);
    expect((await balances(db, [second])).map((s) => s.due)).toEqual([1500000, 0]);
    await expect(post(second, 'full', 2400000)).rejects.toThrow();
    await post(second, 'full', 1500000);
    const third = await createBill();
    await post(third, 'partial', 800001);
    expect((await balances(db, [third])).map((s) => s.due)).toEqual([999999, 600000]);
    await post(third, 'full', 1599999);
    expect((await balances(db, [third])).map((s) => s.collected)).toEqual([
      { [source]: 1500000 },
      { [source]: 900000 },
    ]);
    const report = await register.read(cashier, own);
    expect(report).toMatchObject({ totals: { sales: 4535000, outstanding: 0 } });
    expect(await register.read(barCash, { site: bar, mode: 'mine' })).toMatchObject({
      totals: { sales: 2700000, outstanding: 0 },
    });
    expect(divide(1, [1, 1])).toEqual([1, 0]);
    await db.order.update({ where: { id }, data: { status: 'cancelled' } });
    expect(await stats(cashier)).toMatchObject({ total: 4, paid: 3, pending: 0, cancelled: 1 });
    expect((await board()).tickets.filter((t) => t.order_id === id).map((t) => t.stage)).toEqual([
      'cancelled',
      'cancelled',
    ]);

    // A work shift can assign sales even when no cashier till is open.
    const grant = { outlet: source, strategy: 'hybrid', food: [cashier.id], drinks: [] };
    const options = workflowSchema.parse({ outlets: [grant], service: 'proportional' });
    await saveWorkflow(db, propertyId, options, new Set([source]));
    const start = async (userId: string) =>
      db.staffShift.create({
        data: {
          propertyId,
          userId,
          role: 'cashier',
          outletId: source,
          origin: 'staff_login',
          createdBy: userId,
          startsAt: new Date(Date.now() - 60000),
          endsAt: new Date(Date.now() + 3600000),
        },
      });
    const first = await start(cashier.id);
    const auto = await createBill(true, 2400);
    expect((await balances(db, [auto])).map((s) => [s.staff_id, s.service])).toEqual([
      [cashier.id, 1500],
      [null, 900],
    ]);
    const another = await login(source, 'cashier');
    await start(another.id);
    const pick = (strategy: string, designated?: string) =>
      db.$transaction((tx) =>
        chooseStaff(
          tx,
          propertyId,
          source,
          workflowSchema.parse({ outlets: [{ ...grant, strategy, designated }] }),
        ),
      );
    expect(await pick('hybrid')).toBeNull();
    expect(await pick('hybrid', another.id)).toBe(another.id);
    expect(await pick('designated', barCash.id)).toBeNull();
    expect(await pick('rotation')).not.toBe(await pick('rotation'));
    expect(await pick('workload')).toBe(another.id);
    expect(await pick('manual')).toBeNull();
    const uncertainty = await createBill(true);
    await db.$executeRaw`update prep_tickets set waiting_since=now()-interval '16 minutes' where order_id=${uncertainty}`;
    const work = (await prepBoard(db, propertyId, cashier, source)).tickets.find(
      (t) => t.order_id === uncertainty,
    )!;
    expect(work).toMatchObject({ work: true, level: 4, incoming: true });
    await expect(
      db.$transaction((tx) =>
        ticketAction(tx, propertyId, work.id, another, {
          revision: work.revision,
          action: 'accept',
        }),
      ),
    ).rejects.toThrow();
    await db.$transaction((tx) =>
      ticketAction(tx, propertyId, work.id, cashier, { revision: work.revision, action: 'accept' }),
    );
    expect((await balances(db, [uncertainty]))[0]?.staff_id).toBe(cashier.id);
    await db.staffShift.update({ where: { id: first.id }, data: { status: 'completed' } });
    expect(await pick('hybrid', cashier.id)).toBe(another.id);
    // Simulate a paid pre-settlement order without writing another payment.
    await db.$executeRaw`delete from split_receipts where order_id=${full}`;
    await db.$executeRaw`delete from split_sales where order_id=${full}`;
    await db.$executeRaw`update orders set "placedAt"=now()-interval '2 hours' where id=${full}`;
    const lead = { ...supervisor, roles: [{ role: 'manager', propertyId }] };
    await expect(review(db, propertyId, cashier)).rejects.toThrow();
    expect(await review(db, propertyId, supervisor, full)).toEqual([]);
    const [old] = await review(db, propertyId, lead, full);
    expect(old).toMatchObject({ missing: true, canArchive: true });
    const fix = { id: full, stamp: old!.stamp, reason, verified: true as const };
    const apply = (mode: 'archive' | 'allocate') =>
      db.$transaction((tx) => reconcile(tx, propertyId, lead, { ...fix, mode }));
    await apply('allocate');
    await expect(apply('allocate')).rejects.toThrow();
    await apply('archive');
    expect((await prepBoard(db, propertyId, lead)).tickets.some((t) => t.order_id === full)).toBe(
      false,
    );
    expect(await db.payment.count({ where: { orderId: full } })).toBe(1);
    expect((await balances(db, [full])).map((s) => [s.net, s.due])).toEqual([
      [1500000, 0],
      [900000, 0],
    ]);
    const owner = {
      ...supervisor,
      roles: [{ propertyId, role: 'group_admin' }],
      mfaAt: Date.now(),
    };
    const ticket = await createBill(true);
    await db.menuItem.update({ where: { id: drink }, data: { stockTracked: true } });
    await db.outletMenuItem.updateMany({
      where: { menuItemId: drink },
      data: { stockMode: 'outlet' },
    });
    const balance = await db.stockBalance.create({
      data: { propertyId, menuItemId: drink, locationKey: bar, onHand: 4 },
    });
    expect(
      (
        await loadSupply(db, propertyId, rooms, products, [
          { outletMenuItemId: products[1]!.id, quantity: 1 },
        ])
      ).size,
    ).toBe(0);
    expect(
      (
        await loadSupply(db, propertyId, rooms, products, [
          { outletMenuItemId: products[1]!.id, quantity: 5 },
        ])
      ).has(products[1]!.id),
    ).toBe(true);
    await db.$transaction((tx) => reserveOrderStock(tx, ticket));
    expect(await db.stockBalance.findUnique({ where: { id: balance.id } })).toMatchObject({
      reserved: 1,
    });
    const receipt = await post(ticket, 'portion', 900000, 1);
    const [foodPart, testDrink] = await balances(db, [ticket]);
    const body = {
      orderId: ticket,
      sale: testDrink!.id,
      version: testDrink!.version,
      revision: testDrink!.revision,
      amountMinor: 900000,
      remaining: 1500000,
      reason: 'Wrong payment entered',
      confirm: true as const,
      paymentId: receipt.paymentId,
    };
    await expect(correctSplit(db, cashier, body, true)).rejects.toMatchObject({ status: 403 });
    await expect(correctSplit(db, owner, body, false)).rejects.toMatchObject({ status: 403 });
    await expect(
      correctSplit(
        db,
        { ...owner, roles: [{ propertyId: uid(), role: 'group_admin' }] },
        body,
        true,
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      correctSplit(db, owner, { ...body, amountMinor: 4200 }, true),
    ).rejects.toMatchObject({ status: 409 });
    const voidRace = await Promise.allSettled([
      correctSplit(db, owner, body, true),
      correctSplit(db, owner, body, true),
    ]);
    expect(voidRace.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(await db.payment.findUnique({ where: { id: receipt.paymentId } })).toMatchObject({
      status: 'voided',
    });
    expect((await balances(db, [ticket])).map((x) => x.due)).toEqual([1500000, 900000]);
    const { paymentId: _paymentId, ...voidBody } = body;
    expect(
      await correctSplit(
        db,
        owner,
        { ...voidBody, revision: body.revision + 1, remaining: 2400000 },
        true,
      ),
    ).toMatchObject({ remaining: 1500000 });
    expect((await balances(db, [ticket])).map((x) => [x.active, x.net, x.due])).toEqual([
      [true, 1500000, 1500000],
      [false, 0, 0],
    ]);
    expect(await db.stockBalance.findUnique({ where: { id: balance.id } })).toMatchObject({
      reserved: 0,
      onHand: 4,
    });
    expect(
      await db.auditLog.count({
        where: {
          targetId: ticket,
          action: { in: ['split.payment.voided', 'split.portion.voided'] },
        },
      }),
    ).toBe(2);
    expect(
      await correctSplit(
        db,
        owner,
        {
          ...voidBody,
          sale: foodPart!.id,
          version: foodPart!.version,
          amountMinor: 1500000,
          revision: body.revision + 2,
        },
        true,
      ),
    ).toMatchObject({ remaining: 0 });
    expect(await db.order.findUnique({ where: { id: ticket } })).toMatchObject({
      status: 'voided',
    });
    {
      const { voidItems, itemOffer } = await import('./item-void.js');
      const mixed = await createBill(true, 0, 2);
      await db.$transaction((tx) => reserveOrderStock(tx, mixed));
      const form = async (id: string) => {
        const { o, offer } = await itemOffer(db, id, true);
        expect(offer.eligible).toBe(true);
        return {
          orderId: id,
          action: 'void' as 'partial_void' | 'void',
          revision: o.financialRevision,
          orderRevision: o.revision,
          amountMinor: offer.remaining,
          reason: 'Duplicate items in test order',
          items: offer.lines.map((l) => ({ id: l.id, qty: l.qty })),
        };
      };
      await db.$executeRaw`update split_sales set staff_id=case when section='drinks' then ${barCash.id} else ${cashier.id} end where order_id=${mixed}`;
      const mixedOrder = await db.order.findUniqueOrThrow({ where: { id: mixed } });
      const myBill = async (actor: typeof cashier, site: string) =>
        (await register.read(actor, { site, mode: 'mine' })).bills.find(
          (b) => b.number === mixedOrder.number,
        );
      const searchUnpaid = async (actor: typeof cashier) =>
        (
          await personalOrders(
            db,
            actor,
            propertyId,
            historyQuery.parse({ q: 'Not Paid', pageSize: 100 }),
          )
        ).orders.find((b) => b.number === mixedOrder.number);
      const start = await form(mixed);
      const [food, juice] = await balances(db, [mixed]);
      const single = {
        ...start,
        amountMinor: 450000,
        action: 'partial_void' as const,
        items: [{ id: juice!.line_ids[0]!, qty: 1 }],
      };
      const applyVoid = (b: typeof start, step = true) =>
        voidItems(db, b, uid(), owner, step, 500000);
      await expect(voidItems(db, single, uid(), cashier, true, 500000)).rejects.toMatchObject({
        status: 403,
      });
      await expect(applyVoid(single, false)).rejects.toMatchObject({ status: 403 });
      await expect(applyVoid({ ...start, action: 'partial_void' })).rejects.toMatchObject({
        status: 409,
      });
      await expect(
        applyVoid({ ...single, items: [...single.items, ...single.items] }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(applyVoid({ ...single, amountMinor: 449999 })).rejects.toMatchObject({
        status: 409,
      });
      const race = await Promise.allSettled([applyVoid(single), applyVoid(single)]);
      if (race.every((v) => v.status === 'rejected'))
        throw (race[0] as PromiseRejectedResult).reason;
      expect(race.filter((v) => v.status === 'fulfilled')).toHaveLength(1);
      expect(await balances(db, [mixed])).toMatchObject([
        { net: 1500000, due: 1500000, tax: food!.tax },
        { net: 450000, due: 450000, items: [{ qty: 1, amount: 450000 }] },
      ]);
      expect(await db.stockBalance.findUnique({ where: { id: balance.id } })).toMatchObject({
        reserved: 1,
      });
      const [prep] = await db.$queryRaw<
        { lines: { qty: number }[] }[]
      >`select lines from prep_tickets where order_id=${mixed} and section='drinks'`;
      expect(prep!.lines[0]!.qty).toBe(1);
      expect(await myBill(cashier, source)).toMatchObject({ amount: 1500000, due: 1500000 });
      expect(await myBill(barCash, bar)).toMatchObject({ amount: 450000, due: 450000 });
      expect(await searchUnpaid(barCash)).toMatchObject({
        totalMinor: 450000,
        dueMinor: 450000,
        modified: true,
        items: [{ quantity: 1 }],
      });
      await applyVoid(await form(mixed));
      expect(await searchUnpaid(cashier)).toBeUndefined();
      expect(await searchUnpaid(barCash)).toBeUndefined();
      expect(await myBill(cashier, source)).toMatchObject({ amount: 0, due: 0 });
      expect(await myBill(barCash, bar)).toMatchObject({ amount: 0, due: 0 });
      const { orderChanges } = await import('../order/order-change-history.js');
      const changes = JSON.stringify(await orderChanges(db, mixedOrder, 1));
      expect(changes).toContain('Full bill voided');
      expect(changes).toContain('Items voided');
      expect(changes).toContain('Juice');
      expect(changes).toContain('Duplicate items in test order');
      expect(await balances(db, [mixed])).toMatchObject([
        { due: 0, active: false, net: 0, tax: 0, items: [] },
        { due: 0, active: false, net: 0, tax: 0, items: [] },
      ]);
      expect(await db.stockBalance.findUnique({ where: { id: balance.id } })).toMatchObject({
        reserved: 0,
      });
      const prior = await createBill(true);
      await db.order.update({ where: { id: prior }, data: { status: 'partial_void' } });
      const old = await db.managerActionRequest.create({
        data: {
          orderId: prior,
          propertyId,
          action: 'void',
          requestedBy: owner.id,
          status: 'completed',
          reason: 'Old partial void',
          amountMinor: 1500000,
          idempotencyKey: uid(),
        },
      });
      const beforeAssignment = await balances(db, [prior]);
      expect(beforeAssignment.reduce((n, s) => n + s.tax, 0)).toBe(62791);
      expect(beforeAssignment.reduce((n, s) => n + s.sub, 0)).toBe(900000);
      expect(beforeAssignment.reduce((n, s) => n + s.due, 0)).toBe(900000);
      const { offer } = await itemOffer(db, prior, true);
      const meal = offer.lines.find((l) => l.amount === 1500000)!;
      const assignment = {
        ...(await form(prior)),
        assign: old.id,
        action: 'partial_void' as const,
        amountMinor: 1500000,
        items: [{ id: meal.id, qty: 1 }],
      };
      await expect(
        applyVoid({
          ...assignment,
          amountMinor: 900000,
          items: [{ id: offer.lines.find((l) => l.amount === 900000)!.id, qty: 1 }],
        }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(applyVoid(assignment)).resolves.toMatchObject({ remaining: 900000 });
      expect(await db.managerActionRequest.count({ where: { orderId: prior } })).toBe(1);
      expect(await balances(db, [prior])).toMatchObject([
        { net: 0, due: 0, voided: true },
        { net: 900000, due: 900000, voided: false },
      ]);
      const { financials } = await import('../finance/order-financials.js');
      const remaining = (await balances(db, [prior])).find((s) => s.active)!;
      expect((await financials(db, [{ id: prior }])).get(prior)).toMatchObject({
        originalTotalMinor: 2400000,
        voidMinor: 1500000,
        creditMinor: 1500000,
        netTotalMinor: 900000,
        subtotalMinor: 900000,
        taxMinor: remaining.tax,
        unassigned: false,
        badLink: false,
      });
      const whole = await createBill(true);
      await applyVoid(await form(whole));
      expect(
        (await balances(db, [whole])).every((s) => s.net === 0 && s.due === 0 && !s.active),
      ).toBe(true);
    }
  } finally {
    await db.$disconnect();
  }
});
