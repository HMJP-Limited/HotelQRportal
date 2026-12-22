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
    const route = () => db.$transaction((tx) => routeItems(tx, id));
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
    const barView = await prepBoard(db, propertyId, bartender);
    expect(barView.tickets).toHaveLength(1);
    const drinkTicket = barView.tickets[0]!;
    expect(drinkTicket.section).toBe('drinks');
    expect(drinkTicket.incoming).toBe(true);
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
        values: [{ outstanding: 70000, sales: 70000 }],
      });
      expect(await stats(next, period)).toMatchObject({ total: 0, pending: 0, paid: 0 });
    }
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
        bills: [{ number, due: 70000, split: true, breakfast: false }],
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
      for (const action of ['accept', 'prepare', 'ready'] as const)
        await step(ticket.id, user, action);
      expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe(
        ticket === foodTicket ? 'preparing' : 'ready',
      );
    }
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
    expect(await stats(cashier)).toMatchObject({
      total: 1,
      paid: 1,
      pending: 0,
      values: [{ outstanding: 0 }],
    });
    expect(await stats(next)).toMatchObject({ total: 0, paid: 0 });
    expect(await register.read(cashier, own)).toMatchObject({
      bills: [{ number, due: 0 }],
      receipts: [],
    });
    expect(await register.read(next, own)).toMatchObject({
      bills: [],
      receipts: [{ number, amount: 70000 }],
    });
    expect(await pay()).toEqual(paid);
    expect(await db.payment.count({ where: { orderId: id } })).toBe(1);
    expect((await operations(db, propertyId, cashier.id)).recent).toHaveLength(2);
    await db.order.update({ where: { id }, data: { status: 'cancelled' } });
    expect(await stats(cashier)).toMatchObject({ total: 1, paid: 0, pending: 0, cancelled: 1 });
    expect((await board()).tickets.map((t) => t.stage)).toEqual(['cancelled', 'cancelled']);
  } finally {
    await db.$disconnect();
  }
});
