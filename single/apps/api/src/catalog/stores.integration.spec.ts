import { stockAlerts } from './stock-alerts.js';
import { accountDashboard } from '../finance/account-dashboard.js';
import { SupplierReplyController } from './supplier25.js';
import { dispatch25 } from './stores.js';
import { requiresStepUp, toolsFor, type ToolContext } from '../mcp/tools.js';
import type { McpAccess } from '../mcp/access.js';
import * as messaging from '../realtime/firebase.js';
import { randomUUID } from 'node:crypto';
import { afterAll, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import {
  inventoryHistory,
  inventoryArchive,
  storeRead,
  storeWrite,
  runStorePlans,
  sendPurchaseOrders,
  runDigests,
} from './stores.js';

const db = new PrismaClient();
afterAll(() => db.$disconnect());

it('requires independent MFA approval and posting and applies a correction only once', async () => {
  const { id: p } = await db.property.create({ data: { name: 'Transfer integration' } });
  await db.outlet.create({
    data: { propertyId: p, nameI18n: { en: 'Bar' }, type: 'restaurant' },
  });
  async function staff() {
    const user = await db.user.create({
      data: { name: 'Store test', email: randomUUID() + '@example.invalid', propertyId: p },
    });
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      propertyId: p,
      roles: [{ role: 'property_admin', propertyId: p }],
    };
  }
  const sender = await staff(),
    receiver = await staff();
  const { id: item } = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'STORE-1',
      baseNameI18n: { en: 'Test bottle' },
      baseDescI18n: {},
      isActive: false,
      stockTracked: true,
      stockUnit: 'bottle',
      dietaryTags: [],
      allergenTags: [],
    },
  });
  const post = (
    actor: typeof sender,
    action: string,
    values: Record<string, string>,
    id?: string,
    revision?: number,
    request = randomUUID(),
  ) => storeWrite(db, p, actor, true, { action, values, id, revision, request });
  const common = { item, source: 'shared', note: 'Integration' };
  const o = await post(sender, 'Opening', { ...common, qty: '10', cost: '12', lot: '001' });
  await expect(post(sender, 'Approve', {}, o.id, 1)).rejects.toMatchObject({ status: 403 });
  await post(receiver, 'Approve', {}, o.id, 1);
  const adjust = await post(sender, 'Adjustment', { ...common, qty: '1', direction: 'Increase' });
  const verified = { ...receiver, mfaAt: Date.now() };
  await expect(post(receiver, 'Approve', {}, adjust.id, 1)).rejects.toMatchObject({ status: 403 });
  await post(verified, 'Approve', {}, adjust.id, 1);
  const noteData = { note: 'Count verified' };
  await expect(post(verified, 'PostAdjustment', noteData, adjust.id, 2)).rejects.toMatchObject({
    status: 403,
  });
  await expect(
    post(
      { ...sender, mfaAt: Date.now() } as typeof sender,
      'PostAdjustment',
      noteData,
      adjust.id,
      2,
    ),
  ).rejects.toMatchObject({ status: 403 });
  const third = { ...(await staff()), mfaAt: Date.now() };
  const retryKey = randomUUID();
  await post(third, 'PostAdjustment', noteData, adjust.id, 2, retryKey);
  await post(third, 'PostAdjustment', noteData, adjust.id, 2, retryKey);
  expect(
    (await db.stockBalance.findFirstOrThrow({ where: { menuItemId: item, locationKey: 'shared' } }))
      .onHand,
  ).toBe(11);
});
it('keeps a shortage in transit until review and does not post a receipt twice', async () => {
  const { id: p } = await db.property.create({ data: { name: 'Transfer integration' } });
  const { id: outlet } = await db.outlet.create({
    data: { propertyId: p, nameI18n: { en: 'Bar' }, type: 'restaurant' },
  });
  async function staff() {
    const user = await db.user.create({
      data: { name: 'Store test', email: randomUUID() + '@example.invalid', propertyId: p },
    });
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      propertyId: p,
      roles: [{ role: 'property_admin', propertyId: p }],
    };
  }
  const sender = await staff(),
    receiver = await staff();
  const { id: item } = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'STORE-1',
      baseNameI18n: { en: 'Test bottle' },
      baseDescI18n: {},
      isActive: false,
      stockTracked: true,
      stockUnit: 'bottle',
      dietaryTags: [],
      allergenTags: [],
    },
  });
  const post = (
    actor: typeof sender,
    action: string,
    values: Record<string, string>,
    id?: string,
    revision?: number,
    request = randomUUID(),
  ) => storeWrite(db, p, actor, true, { action, values, id, revision, request });
  const common = { item, source: 'shared', note: 'Integration' };
  const o = await post(sender, 'Opening', { ...common, qty: '10', cost: '12', lot: '001' });
  await expect(post(sender, 'Approve', {}, o.id, 1)).rejects.toMatchObject({ status: 403 });
  await post(receiver, 'Approve', {}, o.id, 1);
  const transfer = await post(sender, 'Transfer', { ...common, destination: outlet, qty: '5' });
  await post(receiver, 'Approve', {}, transfer.id, 1);
  await post(sender, 'Dispatch', { note: 'Sent' }, transfer.id, 2);
  const receive = { actual: '4', note: 'One missing' };
  await expect(post(sender, 'Receive', receive, transfer.id, 3)).rejects.toMatchObject({
    status: 403,
  });
  const request = randomUUID();
  for (let i = 0; i < 2; i++) await post(receiver, 'Receive', receive, transfer.id, 3, request);
  await expect(
    post(receiver, 'Receive', { ...receive, actual: '5' }, transfer.id, 3, request),
  ).rejects.toMatchObject({ status: 409 });
  const state = await storeRead(db, p, sender, true, undefined, true);
  expect(state.dashboard).toMatchObject({ blind: false, movement: expect.any(Array), health: [] });
  expect(state.records.find((d) => d.id === transfer.id)?.state).toBe('Discrepancy');
  await post(sender, 'Resolve', { note: 'Returned to store' }, transfer.id, 4);
  const balances = await db.stockBalance.findMany({ where: { propertyId: p } });
  expect(Object.fromEntries(balances.map((b) => [b.locationKey, b.onHand]))).toEqual({
    shared: 6,
    [outlet]: 4,
    ['transit:' + transfer.id]: 0,
  });
  // The returned unit retains its receipt history independently from the original five.
  const lots = await db.$queryRaw<
    { remaining: number }[]
  >`select remaining from sku_lots where property_id=${p} and remaining>0 and lot='001' order by remaining`;
  expect(lots.map((l) => l.remaining)).toEqual([1, 4, 5]);
  const keeper = await staff();
  const native = {
    ...keeper,
    roles: [
      { role: 'stock_keeper', propertyId: p, outletId: outlet },
      { role: 'waiter', propertyId: p },
    ],
  };
  const nativeData = await storeRead(db, p, native, false);
  expect(nativeData.forms.map((f) => f.action)).toEqual(
    expect.arrayContaining(['Intake', 'Count', 'Transfer']),
  );
  expect(
    nativeData.forms.some((f) => ['Delegate', 'Order', 'Payment', 'Stocktake'].includes(f.action)),
  ).toBe(false);
  const intake = (source: string) => ({
    request: randomUUID(),
    action: 'Intake',
    values: { source, lines: 'STORE-1,10,2,B1', note: 'Receipt' },
  });
  await expect(storeWrite(db, p, native, false, intake('shared'))).rejects.toThrow();
  const viewer = {
    ...keeper,
    roles: [{ role: 'waiter', propertyId: p, outletId: outlet }],
    grants: [{ propertyId: p, outletId: outlet, tasks: ['stock.view' as const] }],
  };
  const viewed = await storeRead(db, p, viewer, false);
  expect(viewed.forms).toHaveLength(0);
  await expect(storeWrite(db, p, viewer, false, intake(outlet))).rejects.toThrow();
  await expect(storeRead(db, p, { ...viewer, grants: [] }, false)).rejects.toThrow();
  const scoped = { ...keeper, roles: [{ role: 'waiter', propertyId: p, outletId: outlet }] };
  await db.roleAssignment.create({
    data: { userId: keeper.id, role: 'waiter', propertyId: p, outletId: outlet },
  });
  await post(sender, 'Delegate', {
    member: keeper.id,
    source: outlet,
    duty: 'Storekeeper',
    limit: '0',
  });
  const ownStore = await storeRead(db, p, scoped, true);
  expect(ownStore.forms.some((x) => x.action === 'Intake')).toBe(true);
  expect(ownStore.rows.some((x) => x.section === 'Balance sheet')).toBe(false);
  await expect(
    storeWrite(db, p, scoped, true, {
      request: randomUUID(),
      action: 'Intake',
      values: { source: 'shared', lines: 'STORE-1,10,2,B1', note: 'Outside scope' },
    }),
  ).rejects.toThrow();
  const usage = await post(sender, 'UsageShift', {
    source: outlet,
    item,
    count: '4',
    note: 'Verify consumption',
  });
  await post(
    sender,
    'FinishUsage',
    { actual: '4', signature: sender.name, note: 'Closing count' },
    usage.id,
    1,
  );
  await post(
    receiver,
    'ReviewUsage',
    { reason: 'No difference', signature: receiver.name },
    usage.id,
    2,
  );
  const risk = await post(sender, 'AcknowledgeRisk', {
    source: outlet,
    tag: 'Follow-up',
    due: state.today,
    note: 'Check bar count',
  });
  await post(receiver, 'ResolveRisk', { note: 'Verified count' }, risk.id, 1);
  const category = await db.expenseCategory.create({
    data: { propertyId: p, name: 'Utilities', code: 'UTL' },
  });
  const utility = await db.expense.create({
    data: {
      propertyId: p,
      categoryId: category.id,
      incurredOn: new Date(state.today),
      amountMinor: 500,
      currency: state.currency,
      paymentMethod: 'bank',
      remarks: 'Power bill',
      status: 'approved',
      createdBy: sender.id,
    },
  });
  const expenseSplit = {
    source: 'shared',
    destination: outlet,
    expenseRef: utility.id,
    total: '3',
    note: 'Outlet power',
  };
  const portion = await post(sender, 'SpreadCost', expenseSplit);
  await post(receiver, 'Approve', {}, portion.id, 1);
  await expect(post(sender, 'SpreadCost', expenseSplit)).rejects.toThrow('unallocated cost');
  const liquor = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'BOTTLE-ML',
      baseNameI18n: { en: 'Spirit' },
      baseDescI18n: {},
      stockTracked: true,
      stockUnit: 'ml',
      dietaryTags: [],
      allergenTags: [],
    },
  });
  const pour = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'SINGLE-30',
      baseNameI18n: { en: 'Single pour' },
      baseDescI18n: {},
      allergenTags: [],
      dietaryTags: [],
    },
  });
  const serving = await db.outletMenuItem.create({
    data: { outletId: outlet, menuItemId: pour.id, priceMinor: 80 },
  });
  const bottle = await post(sender, 'BottleRound', {
    source: outlet,
    item: liquor.id,
    alternate: pour.id,
    tag: 'Bottle A',
    capacity: '750',
    measure: '30',
    count: '750',
    note: 'Bar handover',
  });

  const ticket = await db.order.create({
    data: {
      propertyId: p,
      outletId: outlet,
      deliveredAt: new Date(),
      number: 'BANK-QA-' + randomUUID(),
      status: 'completed',
      currency: 'NGN',
      paymentMethod: 'manual_pos',
      subtotalMinor: 1200,
      totalMinor: 1200,
      taxMinor: 0,
      serviceChargeMinor: 0,
    },
  });
  await db.orderItem.create({
    data: {
      orderId: ticket.id,
      outletMenuItemId: serving.id,
      menuItemSnapshot: {},
      quantity: 15,
      unitPriceMinor: 80,
      linePriceMinor: 1200,
    },
  });
  const readings = {
    actual: '240',
    spill: '0',
    otherUse: '0',
    topUps: '0',
    signature: sender.name,
    note: 'Closing bottle',
  };
  await expect(post(receiver, 'FinishBottle', readings, bottle.id, 1)).rejects.toMatchObject({
    status: 403,
  });
  await post(sender, 'FinishBottle', readings, bottle.id, 1);
  await post(
    receiver,
    'ReviewUsage',
    { reason: 'Record discrepancy', signature: receiver.name },
    bottle.id,
    2,
  );
  const report = (await storeRead(db, p, sender, true)).rows.find(
    (x) => x.section === 'Open bottles',
  );
  expect(JSON.stringify(report)).toContain('Difference -60');
  const payment = await db.payment.create({
    data: {
      orderId: ticket.id,
      amountMinor: 1200,
      currency: 'NGN',
      status: 'captured',
      provider: 'manual',
      method: 'manual_pos',
      idempotencyKey: randomUUID(),
      capturedAt: new Date(),
    },
  });
  const credit = {
    source: outlet,
    paymentRef: payment.id,
    credit: 'BANK0001',
    total: '12',
    note: 'Matched credit',
  };
  expect(
    (await inventoryHistory(db, p, sender, true, 'settlements', '0', payment.id)).rows[0]
      .allocation,
  ).toBe(payment.id + ',12.00');
  await expect(inventoryHistory(db, p, scoped, true, 'settlements', '0', '')).rejects.toMatchObject(
    { status: 403 },
  );
  const bank = await post(sender, 'MatchBank', credit);
  await post(receiver, 'Approve', {}, bank.id, 1);
  const repeat = await post(sender, 'MatchBank', credit);
  await expect(post(receiver, 'Approve', {}, repeat.id, 1)).rejects.toThrow('already reconciled');
  const roster = { source: 'shared', signature: sender.name, lines: 'STORE-1,6', note: 'Shelf A' };
  const shift = await post(sender, 'Roster', roster);
  await expect(post(sender, 'Roster', roster)).rejects.toThrow();
  await post(
    sender,
    'EndRoster',
    { signature: sender.name, lines: 'STORE-1,5', note: 'Missing bottle' },
    shift.id,
    1,
  );
  const reason = { reason: 'Count checked against ledger', signature: receiver.name };
  await expect(post(sender, 'ReviewRoster', reason, shift.id, 2)).rejects.toThrow();
  await post(receiver, 'ReviewRoster', reason, shift.id, 2);
  expect((await inventoryHistory(db, p, scoped, true, 'stock', '0', 'STORE-1')).rows).toHaveLength(
    0,
  );
  expect(
    (await inventoryHistory(db, p, sender, true, 'stock', '0', 'STORE-1')).rows.length,
  ).toBeGreaterThan(0);
  await expect(inventoryHistory(db, p, scoped, true, 'journal', '0', '')).rejects.toThrow();
  const part = await db.payment.create({
    data: {
      orderId: ticket.id,
      amountMinor: 1200,
      currency: 'NGN',
      status: 'captured',
      provider: 'manual',
      method: 'manual_pos',
      idempotencyKey: randomUUID(),
      capturedAt: new Date(),
    },
  });
  const settle = {
    source: outlet,
    credit: 'B101',
    allocation: part.id + ',7',
    fees: '0.50',
    net: '6.50',
    note: 'QA',
  };
  const batch = await post(sender, 'BankBatch', settle);
  await post(receiver, 'Approve', {}, batch.id, 1);
  await expect(post(sender, 'BankBatch', { ...settle, credit: 'B102' })).rejects.toThrow('exceeds');
  const ledgerClerk = {
    ...sender,
    roles: [{ role: 'accountant', propertyId: p, outletId: outlet }],
  };
  await expect(accountDashboard(db, ledgerClerk, { propertyId: p })).rejects.toMatchObject({
    status: 403,
  });
  await expect(
    accountDashboard(db, ledgerClerk, { propertyId: p, outletId: randomUUID() }),
  ).rejects.toMatchObject({ status: 403 });
  const dashboard = await accountDashboard(db, ledgerClerk, { propertyId: p, outletId: outlet });
  if (!('stats' in dashboard)) throw Error('Expected daily summary');
  const trading = await accountDashboard(db, ledgerClerk, {
    propertyId: p,
    outletId: outlet,
    control: '1',
  });
  expect(trading).toMatchObject({ full: false, departments: [{ name: 'Bar', revenue: 1200 }] });
  await expect(
    accountDashboard(db, ledgerClerk, { propertyId: p, control: '1' }),
  ).rejects.toMatchObject({ status: 403 });
  expect(dashboard.stats).toMatchObject([{ sales: 1200, due: 0 }]);
  expect(dashboard.payments.find((t) => t.id === part.id)).toMatchObject({
    status: 'Partial',
    settled: 700,
    diff: 500,
  });
  expect(dashboard.series.at(-1)?.matched).toBe(1900);
  const rest = await post(sender, 'BankBatch', {
    ...settle,
    credit: 'B103',
    allocation: part.id + ',5',
    net: '4.50',
  });
  await post(receiver, 'Approve', {}, rest.id, 1);
  await db.payment.update({
    where: { id: part.id },
    data: { status: 'refunded', refundedAmountMinor: 300 },
  });
  const refund = await post(sender, 'BankBatch', {
    ...settle,
    credit: 'B104',
    allocation: part.id + ',-3',
    net: '-3.50',
  });
  await post(receiver, 'Approve', {}, refund.id, 1);
  const day = state.today;
  const business = await db.businessDay.create({
    data: {
      businessDate: new Date(day),
      propertyId: p,
      outletId: outlet,
      openingFloatMinor: 100,
      openedBy: sender.id,
      closedAt: new Date(),
      closedBy: sender.id,
      expectedClosingCashMinor: 1300,
      countedClosingCashMinor: 1300,
      varianceMinor: 0,
      status: 'closed',
    },
  });
  const till = await db.tillShift.create({
    data: {
      businessDayId: business.id,
      registerName: 'QA',
      cashierId: sender.id,
      openingMinor: 100,
      expectedMinor: 1300,
      countedMinor: 1300,
      closedAt: new Date(),
    },
  });
  const extraTill = async (registerName: string) =>
    db.tillShift.create({
      data: {
        businessDayId: business.id,
        registerName,
        cashierId: sender.id,
        openingMinor: 100,
        expectedMinor: 700,
        countedMinor: 700,
        closedAt: new Date(),
      },
    });
  const cashA = await extraTill('A'),
    cashB = await extraTill('B');
  const split = {
    source: outlet,
    allocation: cashA.id + ',3',
    credit: 'split-one',
    total: '3',
    note: 'first bank visit',
  };
  const first = await post(sender, 'CashAllocation', split);
  await expect(post(sender, 'Approve', {}, first.id, 1)).rejects.toMatchObject({ status: 403 });
  await post(receiver, 'Approve', {}, first.id, 1);
  await expect(post(sender, 'CashAllocation', split)).rejects.toThrow('reference');
  await expect(
    post(sender, 'CashAllocation', {
      ...split,
      credit: 'more',
      total: '4',
      allocation: cashA.id + ',4',
    }),
  ).rejects.toThrow('outstanding');
  const combined = await post(sender, 'CashAllocation', {
    ...split,
    credit: 'split-two',
    total: '9',
    allocation: cashA.id + ',3\n' + cashB.id + ',6',
  });
  await post(receiver, 'Approve', {}, combined.id, 1);
  const deposit = {
    source: outlet,
    shiftChoice: till.id,
    credit: 'DEP-QA',
    total: '12',
    note: 'Synthetic',
  };
  await expect(post(sender, 'DepositTill', { ...deposit, total: '13' })).rejects.toThrow('float');
  const dep = await post(sender, 'DepositTill', deposit);
  await post(receiver, 'Approve', {}, dep.id, 1);
  await expect(post(sender, 'DepositTill', deposit)).rejects.toThrow();
  const review = await post(sender, 'Closing25', {
    source: outlet,
    dayChoice: day,
    note: 'Synthetic',
    signature: sender.name,
  });
  await post(receiver, 'Approve', {}, review.id, 1);
  const suppliers = [];
  for (const name of ['S1', 'S2']) {
    const { id: supplier } = await db.supplier.create({ data: { propertyId: p, name } });
    suppliers.push(supplier);
    await post(sender, 'Quote', { supplier, item, cost: '1', due: '2035-01-01', note: 'Offer' });
  }
  const award = await post(sender, 'Award', { ...common, supplier: suppliers[0], qty: '2' });
  await post(receiver, 'Approve', {}, award.id, 1);
  await db.menuItem.update({ where: { id: item }, data: { costPriceMinor: 500 } });
  const buffet = await post(sender, 'Buffet', {
    ...common,
    prepared: '3',
    returned: '1',
    topup: '0',
    discarded: '1',
    covers: '2',
  });
  await post(receiver, 'Approve', {}, buffet.id, 1);
  const entries = await storeRead(db, p, sender, true);
  expect(
    entries.rows.some((r) => r.section === 'Bank reconciliation' && r.detail.includes('bank0001')),
  ).toBe(true);
  expect((await inventoryArchive(db, p, sender, 'first', 'BANK0001')).rows.length).toBeGreaterThan(
    0,
  );
  expect((await inventoryArchive(db, p, sender, 'first', 'zz-no-match')).rows).toHaveLength(0);
  const clerk = { ...sender, roles: [{ role: 'waiter', propertyId: p, outletId: outlet }] };
  await expect(inventoryArchive(db, p, clerk, 'first')).rejects.toMatchObject({ status: 403 });
  await expect(storeRead(db, p, clerk, false)).rejects.toMatchObject({ status: 403 });
  expect((await storeRead(db, p, clerk, true)).locations.map((l) => l.id)).toEqual([outlet]);
});
it('runs a two-item stock cycle and rolls back simulations and invalid receipts', async () => {
  const { id: p } = await db.property.create({ data: { name: 'Inventory cycle' } });
  async function operator(name: string) {
    const u = await db.user.create({
      data: { name, email: randomUUID() + '@example.invalid', propertyId: p },
    });
    return { ...u, propertyId: p, roles: [{ role: 'property_admin', propertyId: p }] };
  }
  const lead = await operator('Lead'),
    other = await operator('Checker'),
    third = await operator('Manager');
  const submit = async (
    user: typeof lead,
    action: string,
    values: Record<string, string>,
    id?: string,
    preview = false,
  ) => {
    const latest = id
      ? (await storeRead(db, p, user, true)).records.find((r) => r.id === id)
      : null;
    return storeWrite(db, p, user, true, {
      request: randomUUID(),
      action,
      id,
      revision: latest?.revision,
      values,
      preview,
    });
  };
  const source = 'shared',
    note = 'Testing';
  for (const sku of ['A1', 'B2'])
    await submit(lead, 'Material', { sku, name: sku, unit: 'ml', cost: '1' });
  const opening = { source, note, lines: 'A1,20,1,lot1\nB2,15,1,lot2' };
  await submit(lead, 'Intake', opening, undefined, true);
  expect((await storeRead(db, p, lead, true)).records).toHaveLength(2);
  const { id } = await submit(lead, 'Intake', opening);
  await expect(submit(lead, 'Approve', {}, id)).rejects.toMatchObject({ status: 403 });
  // A draft made before activation must not bypass the closed opening window.
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${randomUUID()},'Rollout','activate','{}'::jsonb,${lead.id})`;
  await expect(submit(other, 'Approve', {}, id)).rejects.toThrow(/certified/);
  await expect(submit(lead, 'Intake', opening)).rejects.toThrow(/certified/);
  expect(await db.stockBalance.count({ where: { propertyId: p } })).toBe(0);
  await db.$executeRaw`delete from hotel_controls where property_id=${p} and kind='Rollout' and code='activate'`;
  await submit(other, 'Approve', {}, id);
  const { today, products } = await storeRead(db, p, lead, true);
  const count = await submit(lead, 'Stocktake', {
    source,
    due: today,
    lock: 'Pause 30 minutes',
    note,
  });
  const loss = await submit(lead, 'Loss', {
    source,
    item: products[0].id,
    qty: '1',
    loss: 'Damage',
    note,
  });
  await expect(submit(other, 'Approve', {}, loss.id)).rejects.toThrow();
  await submit(lead, 'Enter', { lines: 'A1,19' }, count.id);
  await expect(
    submit(lead, 'Finish', { signature: lead.name, note }, count.id),
  ).rejects.toMatchObject({ status: 400 });
  await submit(lead, 'Enter', { lines: 'B2,15' }, count.id);
  await submit(lead, 'Finish', { signature: lead.name, note }, count.id);
  await submit(other, 'ReviewCount', { lines: 'A1,19' }, count.id);
  await expect(
    submit(other, 'Complete', { signature: other.name, note }, count.id),
  ).rejects.toMatchObject({ status: 403 });
  await submit(third, 'Complete', { signature: third.name, note }, count.id);
  const destination = (await submit(lead, 'Location', { type: 'Bar', name: 'Counter' })).id;
  const t = await submit(lead, 'Shipment', { source, destination, note, lines: 'A1,5\nB2,2' });
  await submit(other, 'Approve', {}, t.id);
  await submit(lead, 'Pick', { note, signature: lead.name, lines: 'A1,3\nB2,2' }, t.id);
  await expect(
    submit(other, 'CheckIn', { note, signature: other.name, lines: 'A1,3\nB2,3' }, t.id),
  ).rejects.toMatchObject({ status: 400 });
  await submit(other, 'CheckIn', { note, signature: other.name, lines: 'A1,2\nB2,2' }, t.id);
  await submit(lead, 'ReturnShort', { note }, t.id);
  await submit(lead, 'Pick', { note, signature: lead.name, lines: 'A1,3' }, t.id);
  await submit(other, 'CheckIn', { note, signature: other.name, lines: 'A1,3' }, t.id);
  expect(
    (
      await db.stockBalance.findMany({
        where: { propertyId: p, locationKey: source },
        orderBy: { onHand: 'asc' },
      })
    ).map((b) => b.onHand),
  ).toEqual([13, 14]);
  expect((await storeRead(db, p, lead, true)).records.find((d) => d.id === t.id)?.state).toBe(
    'Closed',
  );
  const { id: supplier } = await db.supplier.create({ data: { propertyId: p, name: 'Supply' } });
  const { id: expense } = await db.expenseCategory.create({
    data: { propertyId: p, name: 'Supplies', code: 'SUP' },
  });
  const { id: budget } = await db.budget.create({
    data: {
      propertyId: p,
      name: 'Weekly',
      periodStart: new Date(today),
      periodEnd: new Date(today),
      currency: (await storeRead(db, p, lead, true)).currency,
      amountMinor: 4000,
      categoryId: expense,
      createdBy: lead.id,
    },
  });
  const po = await submit(lead, 'Order', {
    source,
    supplier,
    budget,
    lines: 'A1,5,2\nB2,3,3',
    note,
  });
  const access = (outletId: string | null, role = 'property_admin') =>
    ({
      actor: { id: other.id, roles: [{ role, propertyId: p }] },
      grant: { propertyId: p, outletId },
      groups: ['catalogue'],
    }) as McpAccess;
  const queue = 'pending_purchase_orders',
    review = 'review_purchase_order';
  for (const denied of [access(randomUUID()), access(null, 'waiter')]) {
    expect(toolsFor(denied).filter((t) => [queue, review].includes(t.name))).toHaveLength(0);
  }
  const tools = toolsFor(access(null));
  const pending = tools.find((t) => t.name === queue)!;
  const decide = tools.find((t) => t.name === review)!;
  expect(requiresStepUp(decide)).toBe(true);
  const context = (actor: typeof other) => ({ db, property: p, actor }) as unknown as ToolContext;
  expect(await pending.read!(context(lead), {})).toEqual([]);
  expect(await pending.read!(context(other), {})).toMatchObject([{ id: po.id, revision: 1 }]);
  const decision = decide.schema.parse({
    document: po.id,
    requestId: randomUUID(),
    revision: 1,
    decision: 'Approve',
    reason: 'Independent review',
  });
  await expect(decide.prepare!(context(lead), decision)).rejects.toMatchObject({ status: 404 });
  const command = await decide.prepare!(context(other), decision);
  expect(command).toMatchObject({
    method: 'POST',
    path: 'staff/sku/' + p + '/stores',
    body: { id: po.id, action: 'Approve' },
    preview: { decision: 'Approve' },
  });
  if (!('body' in command)) throw new Error('Expected a purchase decision');
  await storeWrite(db, p, other, true, command.body as Parameters<typeof storeWrite>[4]);
  await expect(decide.prepare!(context(other), decision)).rejects.toMatchObject({ status: 404 });
  const recipient = 'qa@example.invalid';
  await db.supplier.update({ where: { id: supplier }, data: { email: recipient } });
  await db.roleAssignment.create({
    data: { userId: third.id, propertyId: p, role: 'property_admin' },
  });
  await db.reportEmailChannel.create({
    data: { propertyId: p, enabled: true, revision: 1, testedRevision: 1 },
  });
  await expect(
    submit(
      third,
      'EmailOrder',
      { recipient: 'wrong@example.invalid', signature: third.name },
      po.id,
    ),
  ).rejects.toThrow('exact active supplier');
  vi.stubEnv('STAFF_PUBLIC_ORIGIN', 'https://test.invalid');
  const portal = new SupplierReplyController(db);
  const messages: string[] = [];
  const mail = vi.fn(
    async (_channel: unknown, _addr: string, _subject: string, message: string) => {
      messages.push(message);
      return 'test-id';
    },
  );
  await submit(third, 'EmailOrder', { recipient, signature: third.name }, po.id);
  await Promise.all([
    sendPurchaseOrders(db, { send: mail }),
    sendPurchaseOrders(db, { send: mail }),
  ]);
  expect(mail).toHaveBeenCalledTimes(1);
  expect(mail).toHaveBeenCalledWith(
    expect.anything(),
    recipient,
    expect.stringContaining('Purchase order ST-'),
    expect.stringContaining('A1'),
    expect.any(String),
  );
  await expect(
    submit(third, 'EmailOrder', { recipient, signature: third.name }, po.id),
  ).rejects.toThrow();
  const token = messages[0].split('#supplier=')[1];
  expect(await portal.reply({ token, action: 'read' })).toMatchObject({ channel: 'order' });
  await portal.reply({ token, action: 'submit', date: today, reference: 'ABC-123' });
  await expect(portal.reply({ token, action: 'read' })).rejects.toThrow('expired');
  await submit(lead, 'Unload', { note, lines: 'A1,4,2,LOT' }, po.id);
  const bill = { due: today, expense, lines: 'A1,4', invoice: 'INV', total: '8' };
  await expect(submit(lead, 'Bill', { ...bill, total: '9' }, po.id)).rejects.toMatchObject({
    status: 400,
  });
  await submit(lead, 'Bill', bill, po.id);
  await submit(other, 'Post', { note }, po.id);
  await submit(lead, 'Unload', { note, lines: 'A1,1,2,LOT2\nB2,3,3,B' }, po.id);
  await submit(lead, 'Bill', { ...bill, lines: 'A1,1\nB2,3', invoice: 'INV2', total: '11' }, po.id);
  await submit(other, 'Post', { note }, po.id);
  const bills = await db.expense.findMany({ where: { propertyId: p } });
  expect(bills.map((b) => b.amountMinor).sort((a, b) => a - b)).toEqual([800, 1100]);
  await db.expense.update({ where: { id: bills[0].id }, data: { status: 'approved' } });
  const payment = await submit(lead, 'Payment', { bill: bills[0].id, total: '1', note });
  await submit(other, 'Remit', { note }, payment.id);
  const approve = async (action: string, values: Record<string, string>) => {
    const result = await submit(lead, action, values);
    await expect(submit(lead, 'Approve', {}, result.id)).rejects.toMatchObject({ status: 403 });
    return submit(other, 'Approve', {}, result.id);
  };
  const lines = bills[0].amountMinor === 800 ? 'A1,1' : 'B2,1';
  await approve('VendorReturn', { bill: bills[0].id, lines, credit: 'CN-1', note });
  await expect(
    approve('VendorReturn', { bill: bills[0].id, lines, credit: 'CN-1', note }),
  ).rejects.toThrow();
  await approve('CostSheet', { lines: 'A1,1,1.75', note });
  expect(
    (await db.menuItem.findFirstOrThrow({ where: { propertyId: p, sku: 'A1' } })).costPriceMinor,
  ).toBe(175);
  await approve('Petty', { source, total: '10', flow: 'Fund', credit: 'Fund-1', note });
  await expect(
    approve('Petty', { source, total: '11', flow: 'Disburse', credit: 'Expense-1', note }),
  ).rejects.toThrow();
  await approve('Petty', { source, total: '9', flow: 'Disburse', credit: 'Expense-2', note });
  const item = products.find((i) => i.sku === 'A1')!.id;
  const recall = await submit(lead, 'Recall', { item, lot: 'lot1', note });
  await expect(submit(lead, 'Lift', { reason: note }, recall.id)).rejects.toMatchObject({
    status: 403,
  });
  await expect(submit(other, 'Approve', {}, loss.id)).rejects.toThrow();
  await submit(other, 'Lift', { reason: note }, recall.id);
  const asset = await submit(lead, 'Asset', {
    source,
    tag: 'EQ1',
    name: 'Machine',
    room: 'Bar',
    due: today,
    note,
  });
  await submit(other, 'Approve', {}, asset.id);
  await approve('ServiceAsset', { source, asset: asset.id, room: 'Bar', due: today, note });
  const shift = await submit(lead, 'Handover', { source, signature: lead.name, note });
  await submit(other, 'SignOff', { signature: other.name, note }, shift.id);
  await approve('Limit', { source, limit: '5', note });
  const amended = await submit(lead, 'Order', { source, supplier, budget, lines: 'A1,2,2', note });
  await submit(lead, 'Amend', { lines: 'A1,3,2', note }, amended.id);
  await expect(submit(other, 'Approve', {}, amended.id)).rejects.toThrow('location limit');
  await submit(lead, 'Amend', { lines: 'A1,2,2', note }, amended.id);
  await submit(other, 'Approve', {}, amended.id);
  await submit(lead, 'Unload', { lines: 'A1,1,2,Q', note }, amended.id);
  await submit(third, 'ShortClose', { reason: note }, amended.id);
  expect((await storeRead(db, p, lead, true)).records.find((r) => r.id === amended.id)?.state).toBe(
    'Received',
  );
  await approve('Target', { item, goal: '60', note });
  await approve('Par', { source, item, room: '104', target: '3', note });
  const mini = await submit(lead, 'Minibar', { source, room: '104', lines: 'A1,1', note });
  await submit(other, 'Approve', {}, mini.id);
  await submit(third, 'ConfirmUse', { credit: 'CHECK-104', note }, mini.id);
  await submit(lead, 'Rule', {
    source: destination,
    item,
    category: 'Retail',
    pack: '2',
    minimum: '10',
    target: '16',
    days: '14',
  });
  const restock = await submit(lead, 'Restock', { source, destination, note });
  expect((await storeRead(db, p, lead, true)).records.find((r) => r.id === restock.id)?.kind).toBe(
    'Shipment',
  );
  await submit(lead, 'Cancel', { reason: note }, restock.id);
  const linen = await submit(lead, 'Linen', {
    source,
    destination,
    note,
    stage: 'Dirty to laundry',
    lines: 'A1,1',
  });
  await submit(other, 'Approve', {}, linen.id);
  await submit(lead, 'Recipe', { item, mode: 'Estimate only', recipe: 'B2=2', yield: '1', note });
  await approve('MenuTarget', { item, percent: '33', note });
  await submit(lead, 'EventPlan', {
    source,
    item,
    covers: '100',
    servings: '10',
    buffer: '10',
    due: today,
    note,
  });
  expect(
    (await storeRead(db, p, lead, true)).rows.find((r) => r.section === 'Production sheets')
      ?.detail,
  ).toContain('B2 · 22 ml');
  await submit(lead, 'Material', { sku: 'Mix', name: 'Mix', unit: 'ml', cost: '1' });
  const mix = (await storeRead(db, p, lead, true)).products.find((i) => i.sku === 'Mix')!.id;
  await submit(lead, 'Recipe', {
    item: mix,
    mode: 'Estimate only',
    recipe: '@A1=2',
    yield: '1',
    note,
  });
  expect(
    (await storeRead(db, p, lead, true)).rows.some(
      (r) => r.section === 'Recipes' && r.detail.includes('B2 × 4'),
    ),
  ).toBe(true);
  await approve('RecipeChange', {
    source,
    item,
    recipe: 'B2=3',
    yield: '1',
    mode: 'Estimate only',
    allergy: 'Confirmed',
    note,
  });
  expect(
    (await storeRead(db, p, lead, true)).rows.some(
      (r) => r.section === 'Recipes' && r.detail.includes('B2 × 6'),
    ),
  ).toBe(true);
  await expect(
    submit(lead, 'Recipe', { item, recipe: '@Mix=1', yield: '1', mode: 'Estimate only', note }),
  ).rejects.toThrow('Circular');
  await approve('Controls', {
    source,
    lead: '2',
    buffer: '1',
    tolerance: '100',
    valueLimit: '25',
    pourLimit: '5',
    note,
  });
  await submit(lead, 'Simulation', { source, item, cost: '10', total: '15', qty: '3', note });
  const isolated = await submit(lead, 'Isolate', { source, item, lot: 'LOT2', note });
  await expect(submit(lead, 'Dispose', { reason: note }, isolated.id)).rejects.toMatchObject({
    status: 403,
  });
  await submit(other, 'Dispose', { reason: note }, isolated.id);
  const [isolatedLot] = await db.$queryRaw<
    { remaining: number }[]
  >`select remaining from sku_lots where property_id=${p} and lot='LOT2'`;
  expect(isolatedLot.remaining).toBe(0);
  await approve('Zone', { source, item, zone: 'West', bin: 'A', sequence: '1', note });
  await approve('CashCount', { source, actual: '100', note });
  const room = await db.room.create({ data: { propertyId: p, number: '104' } });
  const stay = (
    await db.roomStay.create({
      data: { roomId: room.id, guestNameDigest: 'synthetic', folioRef: 'TEST-104' },
    })
  ).id;
  const service = { source, stay, lines: 'A1,1', total: '10.00', credit: 'mini-1', note };
  await approve('GuestCharge', service);
  await expect(approve('GuestCharge', service)).rejects.toThrow('Already charged');
  expect((await db.roomStay.findUniqueOrThrow({ where: { id: stay } })).stayCharges).toMatchObject({
    other: 1000,
    revision: 1,
  });
  const folio = { source, stayChoice: stay, tenderChoice: 'Bank', credit: 'GUEST', note };
  await approve('PostStay', folio);
  await expect(submit(lead, 'PostStay', folio)).rejects.toThrow('existing folio');
  const task = await submit(lead, 'RoomTask', {
    source,
    task: 'Repair',
    room: '104',
    due: today,
    note,
  });
  await submit(other, 'ResolveTask', { note }, task.id);
  await db.roleAssignment.create({
    data: { userId: lead.id, propertyId: p, role: 'property_admin' },
  });
  await db.roleAssignment.create({
    data: { userId: other.id, propertyId: p, role: 'property_admin' },
  });
  const bins = await submit(lead, 'BinRound', {
    source,
    item,
    bins: 'North,South',
    due: today,
    note,
  });
  await expect(
    submit(lead, 'SubmitBin', { binChoice: 'North', signature: lead.name, count: '2' }, bins.id),
  ).rejects.toMatchObject({ status: 403 });
  await submit(
    other,
    'SubmitBin',
    { binChoice: 'North', signature: other.name, count: '2' },
    bins.id,
  );
  await expect(
    submit(other, 'SubmitBin', { binChoice: 'North', signature: other.name, count: '2' }, bins.id),
  ).rejects.toThrow('uncounted');
  await submit(
    other,
    'SubmitBin',
    { binChoice: 'South', signature: other.name, count: '0' },
    bins.id,
  );
  await expect(
    submit(other, 'ReviewUsage', { reason: note, signature: other.name }, bins.id),
  ).rejects.toMatchObject({ status: 403 });
  await submit(third, 'ReviewUsage', { reason: note, signature: third.name }, bins.id);
  const advance = {
    source,
    rootStay: stay,
    tenderChoice: 'Bank',
    total: '3',
    credit: 'ADV-1',
    note,
  };
  await approve('GuestAdvance', advance);
  await expect(submit(lead, 'GuestAdvance', advance)).rejects.toThrow('Reference');
  const account = {
    source,
    rootStay: stay,
    company: 'HOTELTEST',
    total: '2',
    credit: 'CORP-1',
    due: today,
    note,
  };
  await approve('CompanyBill', account);
  const receipt = {
    source,
    company: 'Hoteltest',
    total: '2',
    invoiceRef: 'Corp-1',
    tenderChoice: 'Bank',
    credit: 'REC-1',
    note,
  };
  await approve('CompanyReceipt', receipt);
  await expect(submit(lead, 'CompanyReceipt', { ...receipt, credit: 'REC-2' })).rejects.toThrow(
    'unpaid',
  );
  const duty = { source, member: other.id, due: today, note };
  const zone = await submit(lead, 'CountZone', { ...duty, bin: 'North', lines: 'A1,0' });
  await expect(submit(lead, 'CountZone', { ...duty, bin: 'South', lines: 'A1,0' })).rejects.toThrow(
    'already',
  );
  await submit(other, 'Count25', { lines: 'A1,10', signature: other.name, note }, zone.id);
  const close = { signature: third.name, resolutionChoice: 'Recount requested', note };
  await expect(
    submit(other, 'Accept25', { ...close, signature: other.name }, zone.id),
  ).rejects.toMatchObject({ status: 403 });
  await submit(third, 'Accept25', close, zone.id);
  const incident = await submit(lead, 'CaseFile', {
    ...duty,
    tag: 'Receipt 1',
    categoryChoice: 'Guest shortchange',
  });
  await submit(other, 'Explain25', { signature: other.name, note }, incident.id);
  await submit(third, 'Accept25', { ...close, resolutionChoice: 'Claim resolved' }, incident.id);
  await approve('Route25', { source, reviewMode: 'Two independent reviews', threshold: '1', note });
  await db.roomStay.update({
    where: { id: stay },
    data: {
      stayCharges: { accommodation: 1000, other: 1000, paid: 500, currency: 'NGN', revision: 2 },
    },
  });
  const delta = await submit(lead, 'PostStay', { ...folio, credit: 'GUEST-2' });
  await expect(submit(other, 'Approve', {}, delta.id)).rejects.toMatchObject({ status: 403 });
  await submit(other, 'Endorse', { note }, delta.id);
  await expect(submit(other, 'Approve', {}, delta.id)).rejects.toMatchObject({ status: 403 });
  await submit(third, 'Approve', {}, delta.id);
  const [paid] = await db.$queryRaw<
    { sum: number }[]
  >`select sum(amount)::int sum from store_postings where property_id=${p} and credit='Stay extras'`;
  expect(paid.sum).toBe(1000);
  await db.roomStay.update({
    where: { id: stay },
    data: {
      stayCharges: { accommodation: 1000, other: 1000, paid: 0, currency: 'NGN', revision: 3 },
    },
  });
  await expect(submit(lead, 'PostStay', { ...folio, credit: 'GUEST-3' })).rejects.toThrow(
    'applied guest advances',
  );
  await approve('Breakdown', {
    source,
    asset: asset.id,
    technician: 'Maintenance',
    minutes: '60',
    repair: '25.25',
    due: today,
    note,
  });
  await approve('Depreciate', { source, asset: asset.id, cost: '120', months: '12', note });
  await db.$executeRaw`update store_documents set updated=now()-interval '1 month' where property_id=${p} and kind='Depreciate'`;
  await db.$executeRaw`update store_settings21 set data=jsonb_set(data,'{start}',to_jsonb((current_date-interval '1 month')::date::text)) where property_id=${p} and kind like 'Depreciate:%'`;
  await approve('AutoDep', { source, asset: asset.id, cadence: 'Monthly', note });
  await runStorePlans(db);
  await runStorePlans(db);
  expect(
    await db.$queryRaw`select result from store_settings21 where property_id=${p} and kind like 'AutoDep:%'`,
  ).toEqual([{ result: expect.stringContaining('Depreciation created') }]);
  expect(
    await db.$queryRaw`select amount::integer amount from store_postings where property_id=${p} and event like 'dep/%'`,
  ).toEqual([{ amount: 1000 }]);
  await approve('Cycle', { source, cadence: 'Weekly', note });
  await runStorePlans(db);
  await runStorePlans(db);
  const activeCounts = (await storeRead(db, p, lead, true)).records.filter(
    (x) => x.kind === 'Stocktake' && x.open,
  );
  expect(activeCounts).toHaveLength(1);
  await submit(lead, 'Cancel', { reason: note }, activeCounts[0].id);
  await approve('Cycle', { source, cadence: 'Off', note });
  const match = { ...bill, lines: 'A1,1', invoice: 'INV3', total: '2.02' };
  await expect(submit(lead, 'Bill', { ...match, total: '2.03' }, amended.id)).rejects.toThrow(
    'tolerance',
  );
  await submit(lead, 'Bill', match, amended.id);
  await submit(other, 'Post', { note }, amended.id);
  const variance = await db.$queryRaw<
    { amount: number }[]
  >`select amount from store_postings where property_id=${p} and debit='Purchase variance'`;
  expect(variance.map((x) => Number(x.amount))).toEqual([2]);
  const { id: vendor } = await db.supplier.create({
    data: { propertyId: p, name: 'Scheduled supply' },
  });
  await db.supplier.update({ where: { id: vendor }, data: { email: 'quotes@example.invalid' } });
  await approve('Tender', {
    source,
    item,
    supplier,
    vendor,
    qty: '5',
    due: today,
    signature: lead.name,
    note,
  });
  await dispatch25(db, { send: mail });
  expect(messages.length).toBe(3);
  for (const message of messages.slice(1)) {
    const token = message.split('#supplier=')[1];
    expect(await portal.reply({ token, action: 'read' })).toMatchObject({ channel: 'quote' });
    const quote = { token, action: 'submit', date: today, cost: '1.75', reference: 'PRICE-ONE' };
    await expect(portal.reply({ ...quote, cost: '-5' })).rejects.toThrow();
    const results = await Promise.allSettled([portal.reply(quote), portal.reply(quote)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  }
  await approve('InviteBids', {
    source,
    vendors: 'Supply\nScheduled supply',
    lines: 'A1,2\nB2,4',
    due: today,
    signature: lead.name,
    note,
  });
  await dispatch25(db, { send: mail });
  expect(messages.length).toBe(5);
  const invite = messages[4].split('#supplier=')[1];
  const read = await portal.reply({ token: invite, action: 'read' });
  expect(read).toMatchObject({ items: [{ qty: 2 }, { qty: 4 }] });
  const bid = { token: invite, action: 'submit', date: today, reference: 'Bid 1' };
  await expect(portal.reply({ ...bid, prices: ['1'] })).rejects.toThrow();
  await portal.reply({ ...bid, prices: ['1.75', '2'] });
  await expect(portal.reply({ ...bid, prices: ['1.75', '2'] })).rejects.toThrow();
  vi.unstubAllEnvs();
  const chosen = await approve('Award', { source, item, supplier, qty: '5', note });
  await submit(lead, 'Convert25', { budget, note }, chosen.id);
  await expect(submit(lead, 'Convert25', { budget, note }, chosen.id)).rejects.toMatchObject({
    status: 403,
  });
  const createdPO = (await storeRead(db, p, lead, true)).records.find(
    (d) => d.kind === 'Order' && d.state === 'Requested' && d.details.note?.startsWith('Award '),
  );
  expect(createdPO).toBeDefined();
  await submit(lead, 'Cancel', { reason: note }, createdPO!.id);
  await submit(lead, 'Briefing', { briefChoice: 'Daily', note });
  const hotel = await db.property.findUniqueOrThrow({ where: { id: p } });
  const zoneForDay = new Date().getUTCHours() < 7 ? 'Asia/Tokyo' : 'UTC';
  await db.property.update({ where: { id: p }, data: { timeZone: zoneForDay } });
  await Promise.all([dispatch25(db, { send: mail }), dispatch25(db, { send: mail })]);
  expect(messages.filter((v) => v.includes('overdue investigations')).length).toBe(1);
  await submit(lead, 'Briefing', { briefChoice: 'Off', note });
  await db.property.update({ where: { id: p }, data: { timeZone: hotel.timeZone } });
  await submit(lead, 'Rule', {
    source,
    item,
    category: 'Retail',
    pack: '2',
    minimum: '30',
    target: '32',
    days: '7',
    vendor,
  });
  await approve('Supply', { source, destination, cadence: 'Weekly', note });
  await approve('BuyPlan', { source, supplier: vendor, budget, cadence: 'Daily', note });
  await runStorePlans(db);
  const stopped = await db.$queryRaw<
    { result: string }[]
  >`select result from store_settings21 where property_id=${p} and kind in ('Supply','BuyPlan')`;
  expect(stopped.map((row) => row.result).sort()).toEqual([
    'Purchase would exceed remaining budget.',
    'Resolve existing requisitions first',
  ]);
  await submit(lead, 'Pick', { note, signature: lead.name, lines: 'A1,1' }, linen.id);
  await submit(other, 'CheckIn', { note, signature: other.name, lines: 'A1,1' }, linen.id);
  await db.budget.update({ where: { id: budget }, data: { amountMinor: 200000 } });
  await approve('Supply', { source, destination, cadence: 'Weekly', note });
  await approve('BuyPlan', { source, supplier: vendor, budget, cadence: 'Daily', note });
  await runStorePlans(db);
  await runStorePlans(db);
  const planned = (await storeRead(db, p, lead, true)).records.filter(
    (r) => r.open && ['Order', 'Shipment'].includes(r.kind),
  );
  expect(planned.map((r) => r.kind).sort()).toEqual(['Order', 'Shipment']);
  for (const record of planned) await submit(lead, 'Cancel', { reason: note }, record.id);
  await approve('Supply', { source, destination, cadence: 'Off', note });
  await approve('BuyPlan', { source, supplier: vendor, budget, cadence: 'Off', note });
  await approve('ApprovalRule', {
    source,
    reviewMode: 'Two independent reviews',
    limit: '1',
    note,
  });
  const single = await submit(lead, 'Purchase', {
    source,
    supplier,
    item,
    budget,
    qty: '2',
    cost: '0.50',
    note,
  });
  await expect(submit(other, 'Approve', {}, single.id)).rejects.toMatchObject({ status: 403 });
  await submit(other, 'Endorse', { note }, single.id);
  await expect(submit(lead, 'Approve', {}, single.id)).rejects.toMatchObject({ status: 403 });
  await expect(submit(other, 'Approve', {}, single.id)).rejects.toMatchObject({ status: 403 });
  await submit(third, 'Approve', {}, single.id);
  const audit = await inventoryArchive(db, p, lead, 'first');
  expect(audit.rows).toHaveLength(20);
  const more = await inventoryArchive(db, p, lead, audit.next!);
  expect(more.rows.length).toBeGreaterThan(0);
  expect(new Set([...audit.rows, ...more.rows].map((r) => r.request)).size).toBe(
    20 + more.rows.length,
  );
  const reviewed = await submit(lead, 'Order', { source, supplier, budget, lines: 'A1,2,1', note });
  await expect(submit(other, 'Approve', {}, reviewed.id)).rejects.toMatchObject({ status: 403 });
  await submit(other, 'Endorse', { note }, reviewed.id);
  await expect(submit(other, 'Approve', {}, reviewed.id)).rejects.toMatchObject({ status: 403 });
  await submit(lead, 'Amend', { lines: 'A1,3,1', note }, reviewed.id);
  await expect(submit(third, 'Approve', {}, reviewed.id)).rejects.toMatchObject({ status: 403 });
  await submit(other, 'Endorse', { note }, reviewed.id);
  await submit(third, 'Approve', {}, reviewed.id);
  await submit(lead, 'Acknowledge', { expectedDate: today, note }, reviewed.id);
  await approve('Capacity', { source, zone: 'Main', capacity: '90', note });
  await approve('Contract', {
    source,
    supplier,
    item,
    vendorCode: 'CODE',
    cost: '1',
    due: today,
    note,
  });
  await approve('VendorBalance', { supplier, actual: '0', credit: 'Statement', note });
  await approve('Inspection', { source, temperature: '-5.5', result: 'Passed', note });
  await approve('InspectionRoom', { source, room: '104', result: 'Failed', note });
  await approve('Serving', {
    source,
    item,
    cost: '9',
    qty: '2',
    lossRate: '1000',
    overhead: '200',
    total: '10',
    note,
  });
  await approve('Bottle', {
    source,
    item,
    tag: 'B1',
    gross: '1100',
    tare: '500',
    density: '1000',
    note,
  });
  await approve('Gift', { source, lines: 'A1,1', note });
  await approve('Account', { name: 'Opening equity', classification: 'Equity', note });
  await approve('Account', { name: 'Opening stock', classification: 'Asset', note });
  const adjustment = {
    source,
    debit: 'Opening stock',
    creditAccount: 'Opening equity',
    total: '10',
    credit: 'OPEN01',
    note,
  };
  const ledger = {
    source,
    lines: 'Opening stock,Opening equity,12.50',
    total: '12.50',
    signature: lead.name,
    credit: 'Trial',
    note,
  };
  await expect(submit(lead, 'OpeningLedger', { ...ledger, total: '11' })).rejects.toThrow(
    /control total/,
  );
  await approve('OpeningLedger', ledger);
  await expect(submit(lead, 'OpeningLedger', ledger)).rejects.toThrow(/already posted/);
  const missingCredit = await submit(lead, 'StatementCase', {
    source,
    credit: 'Bank identifier',
    total: '10',
    note,
  });
  await expect(
    submit(lead, 'ResolveBank', { signature: lead.name, note }, missingCredit.id),
  ).rejects.toMatchObject({ status: 403 });
  await submit(other, 'ResolveBank', { signature: other.name, note }, missingCredit.id);
  await approve('Entry', adjustment);
  await expect(approve('Entry', adjustment)).rejects.toThrow('Reference already posted');
  await expect(submit(lead, 'ClosePeriod', { cutoff: today, note })).rejects.toThrow('completed');
  const backdate = (event: string) =>
    db.$executeRaw`insert into store_postings(property_id,location,event,reference,created,debit,credit,amount) values(${p},${source},${event},'PERIOD-TEST','2020-01-02 12:00+00','Inventory','Offset',1)`;
  await backdate('before-close');
  const cutoff = '2020-01-31';
  await approve('ClosePeriod', { cutoff, note });
  expect(
    await db.$queryRaw`select event from store_closed24 where property_id=${p} and reference='PERIOD-TEST'`,
  ).toEqual([{ event: 'before-close' }]);
  await expect(backdate('after-close')).rejects.toThrow('Inventory accounting period is closed');
  await approve('ReopenPeriod', { cutoff, note });
  await backdate('after-reopen');

  const bag = await submit(lead, 'LaundryBatch', {
    source,
    tag: 'L1',
    item,
    qty: '4',
    due: today,
    note,
  });
  await submit(other, 'InspectLaundry', { receivedClean: '2', damaged: '1', note }, bag.id);
  await expect(submit(other, 'ResolveLaundry', { reason: note }, bag.id)).rejects.toMatchObject({
    status: 403,
  });
  await submit(third, 'ResolveLaundry', { reason: note }, bag.id);
  const found = await submit(lead, 'Found', { source, tag: 'F1', room: '104', name: 'Bag', note });
  await submit(other, 'Collect', { claimant: 'Claim1', note }, found.id);
  const balanceNow = await db.stockBalance.findFirstOrThrow({
    where: { propertyId: p, menuItemId: item, locationKey: source },
  });
  const custody = await submit(lead, 'Custody', {
    source,
    item,
    count: String(balanceNow.onHand),
    note,
  });
  await expect(
    submit(other, 'Custody', { source, item, count: String(balanceNow.onHand), note }),
  ).rejects.toThrow('already responsible');
  await submit(lead, 'CloseShift', { count: String(balanceNow.onHand + 1), note }, custody.id);
  await expect(submit(lead, 'ResolveShift', { reason: note }, custody.id)).rejects.toMatchObject({
    status: 403,
  });
  await submit(other, 'ResolveShift', { reason: note }, custody.id);
  await approve('Keg', {
    source,
    item,
    capacity: '5000',
    meter: '1500',
    actual: '3450',
    tag: 'KEG01',
    note,
  });
  await submit(lead, 'Material', { sku: 'TestC', name: 'TestC', unit: 'ml', cost: '2' });
  const alt = await db.menuItem.findFirstOrThrow({ where: { propertyId: p, sku: 'TestC' } });
  const swap = {
    item,
    originalChoice: products.find((i) => i.sku === 'B2')!.id,
    alternate: alt.id,
    due: today,
    allergy: 'Confirmed',
    note,
  };
  await approve('TempSwap', swap);
  await expect(submit(lead, 'TempSwap', swap)).rejects.toThrow('already active');
  const outlet = await db.outlet.create({
    data: { propertyId: p, nameI18n: { en: 'Recipe bar' }, type: 'restaurant' },
  });
  const binding = await db.outletMenuItem.create({
    data: { outletId: outlet.id, menuItemId: item, priceMinor: 1200 },
  });
  const sale = await db.order.create({
    data: {
      propertyId: p,
      outletId: outlet.id,
      number: randomUUID(),
      status: 'completed',
      currency: 'NGN',
      paymentMethod: 'manual_pos',
      subtotalMinor: 1200,
      totalMinor: 1200,
      taxMinor: 0,
      serviceChargeMinor: 0,
    },
  });
  const line = await db.orderItem.create({
    data: {
      orderId: sale.id,
      outletMenuItemId: binding.id,
      menuItemSnapshot: {},
      quantity: 1,
      unitPriceMinor: 1200,
      linePriceMinor: 1200,
    },
  });
  const [captured] = await db.$queryRaw<
    { item: string; cost: string }[]
  >`select parts->0->>'item' item,unit_cost::int::text cost from store_recipe25 where line_id=${line.id}`;
  expect(captured).toEqual({ item: alt.id, cost: '600' });
  await approve('ForecastPlan', { source, item, covers: '30', servings: '50', buffer: '10', note });
  await approve('Equipment', {
    source,
    deviceKind: 'Barcode scanner',
    tag: 'BAR-1',
    name: 'Scanner',
    note,
  });
  await approve('LinenLife', { source, item, tag: 'L1', cycles: '1', retired: '0', note });
  await approve('TenderReview', {
    source,
    supplier,
    tag: 'PO01',
    accuracy: '4',
    quality: '5',
    note,
  });
  await expect(
    approve('MatchBank', {
      source,
      paymentRef: 'missing',
      credit: 'statement-01',
      total: '10',
      note,
    }),
  ).rejects.toThrow('Match one captured payment');
  expect((await db.stockBalance.findUniqueOrThrow({ where: { id: balanceNow.id } })).onHand).toBe(
    balanceNow.onHand,
  );
  const report = await storeRead(db, p, lead, true, { start: today, end: today });
  for (const section of [
    'Shift accountability',
    'Custody history',
    'Production plans',
    'Linen history',
    'Equipment directory',
    'Keg control',
    'Stock cards',
    'Supplier ratings',
    'Balance sheet',
    'Cash flow',
    'Changes in equity',
    'Profit and loss',
    'Chart of accounts',
    'Period comparison',
    'Period ledger',
    'Laundry register',
    'Beverage control',
    'Portion costing',
    'Supplier contracts',
    'Inspections',
    'Delivery performance',
  ])
    expect(
      report.rows.some((row) => row.section === section),
      section,
    ).toBe(true);
  expect(report.rows.find((row) => row.section === 'Portion costing')?.detail).toContain('6.00');
  expect(report.rows.some((row) => row.detail.includes('600 ml'))).toBe(true);

  const extraReport = await storeRead(db, p, other, true);
  for (const section of [
    'Accounting entries',
    'Trial balance',
    'Work orders',
    'Scenarios',
    'Routes',
    'Petty cash',
  ])
    expect(extraReport.rows.some((r) => r.section === section)).toBe(true);

  await approve('Seal', { source, note });
  await expect(submit(other, 'Approve', {}, loss.id)).rejects.toThrow();
  const final = await storeRead(db, p, lead, true);
  expect(
    final.rows.some(
      (r) => r.section === 'Payables' && r.detail.includes('Paid ' + final.currency + ' 1.00'),
    ),
  ).toBe(true);
  expect(final.rows.some((r) => r.section === 'Journal')).toBe(true);
}, 360000);
it('only wakes a subscribed staff session with current permissions and never sends document data', async () => {
  const send = vi.fn().mockResolvedValue('accepted');
  vi.spyOn(messaging, 'firebase').mockReturnValue({ send } as unknown as messaging.FirebaseSender);
  try {
    const p = (await db.property.create({ data: { name: 'Inventory push' } })).id;
    const familyId = randomUUID();
    const user = await db.user.create({
      data: { name: 'Inventory test', propertyId: p, email: randomUUID() + '@example.invalid' },
    });
    const role = await db.roleAssignment.create({
      data: { propertyId: p, userId: user.id, role: 'property_admin' },
    });
    const actor = {
      id: user.id,
      name: user.name,
      email: user.email,
      propertyId: p,
      familyId,
      roles: [{ propertyId: p, role: role.role }],
    };
    await db.staffRefreshSession.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 60000),
      },
    });
    const token = 'mock'.repeat(32);
    await storeWrite(db, p, actor, true, {
      action: 'Device',
      values: { token },
      request: randomUUID(),
    });
    await storeWrite(db, p, actor, true, {
      action: 'Subscribe',
      values: { frequency: 'Daily' },
      request: randomUUID(),
    });
    await runDigests(db);
    expect(send).toHaveBeenCalledWith(
      token,
      { event: 'inventory', outletId: '' },
      false,
      'com.hotelqr.sku',
    );
    await runDigests(db);
    expect(send).toHaveBeenCalledTimes(1);
    await db.roleAssignment.delete({ where: { id: role.id } });
    await db.$executeRaw`update store_subscriptions set next_run=now() where property_id=${p}`;
    await runDigests(db);
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
  }
});

it('routes room sales to the lending outlet and protects partial returns and imports', async () => {
  const { id: p } = await db.property.create({ data: { name: 'Loan integration' } });
  const { id: outlet } = await db.outlet.create({
    data: { propertyId: p, nameI18n: { en: 'Bar' }, type: 'restaurant' },
  });
  async function staff() {
    const user = await db.user.create({
      data: { name: 'Store test', email: randomUUID() + '@example.invalid', propertyId: p },
    });
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      propertyId: p,
      roles: [{ role: 'property_admin', propertyId: p }],
    };
  }
  const sender = await staff(),
    receiver = await staff();
  const { id: item } = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'STORE-1',
      baseNameI18n: { en: 'Test bottle' },
      baseDescI18n: {},
      isActive: true,
      stockTracked: true,
      stockUnit: 'bottle',
      dietaryTags: [],
      allergenTags: [],
    },
  });
  const post = (
    actor: typeof sender,
    action: string,
    values: Record<string, string>,
    id?: string,
    revision?: number,
    request = randomUUID(),
  ) => storeWrite(db, p, actor, true, { action, values, id, revision, request });
  const common = { item, source: 'shared', note: 'Integration' };
  const o = await post(sender, 'Opening', { ...common, qty: '10', cost: '12', lot: '001' });
  await expect(post(sender, 'Approve', {}, o.id, 1)).rejects.toMatchObject({ status: 403 });
  await post(receiver, 'Approve', {}, o.id, 1);
  const { id: rooms } = await db.outlet.create({
    data: { propertyId: p, nameI18n: { en: 'Rooms' }, type: 'restaurant' },
  });
  const { id: listing } = await db.outletMenuItem.create({
    data: { outletId: rooms, menuItemId: item, priceMinor: 1200 },
  });
  const route = {
    source: rooms,
    destination: outlet,
    lines: 'STORE-1',
    note: 'Room service from bar',
  };
  await expect(post(sender, 'SupplyRoute', route)).rejects.toThrow(/Open all/);
  const loan = await post(sender, 'Loan', {
    ...common,
    qty: '4',
    signature: sender.name,
    due: '2099-10-10',
    destination: outlet,
  });
  await post(receiver, 'MarkSeen', {}, loan.id, 1);
  await post(receiver, 'Approve', {}, loan.id, 1);
  await post(
    sender,
    'ReturnLoan',
    { signature: sender.name, qty: '1', note: 'Unused' },
    loan.id,
    2,
  );
  await expect(
    post(sender, 'ConfirmLoan', { signature: sender.name, note: 'Return' }, loan.id, 3),
  ).rejects.toMatchObject({ status: 403 });
  await post(receiver, 'ConfirmLoan', { signature: receiver.name, note: 'Return' }, loan.id, 3);
  const move = await post(sender, 'SupplyRoute', route);
  await post(receiver, 'Approve', {}, move.id, 1);
  const binding = await db.outletMenuItem.findUniqueOrThrow({ where: { id: listing } });
  const { availableStock, reserveOrderStock, settleOrderStock, loadSupply } =
    await import('./catalog-inventory.js');
  const balances = () => db.stockBalance.findMany({ where: { propertyId: p, menuItemId: item } });
  expect(availableStock({ stockTracked: true, stockBalances: await balances() }, binding)).toBe(3);
  const sale = await db.order.create({
    data: {
      propertyId: p,
      outletId: rooms,
      number: randomUUID(),
      status: 'completed',
      currency: 'NGN',
      paymentMethod: 'manual_pos',
      subtotalMinor: 1200,
      totalMinor: 1200,
      taxMinor: 0,
      serviceChargeMinor: 0,
    },
  });
  await db.orderItem.create({
    data: {
      orderId: sale.id,
      outletMenuItemId: binding.id,
      menuItemSnapshot: {},
      quantity: 1,
      unitPriceMinor: 1200,
      linePriceMinor: 1200,
    },
  });
  await db.$transaction((tx) => reserveOrderStock(tx, sale.id));
  const short = await loadSupply(
    db,
    p,
    rooms,
    [binding],
    [{ outletMenuItemId: listing, quantity: 3 }],
  );
  expect(short.has(listing)).toBe(true);
  expect(availableStock({ stockTracked: true, stockBalances: [] }, binding)).toBe(2);
  await expect(post(sender, 'SupplyRoute', route)).rejects.toThrow(/reserved orders/);
  await db.$transaction((tx) => settleOrderStock(tx, sale.id, 'fulfill', sender.id));
  expect(Object.fromEntries((await balances()).map((b) => [b.locationKey, b.onHand]))).toEqual({
    shared: 7,
    [outlet]: 2,
  });
  const vendor = { lines: 'Partner,test@example.invalid,Sue', note: 'Local supplier' };
  const imported = await post(sender, 'VendorImport', vendor);
  await post(receiver, 'Approve', {}, imported.id, 1);
  await expect(post(sender, 'VendorImport', vendor)).rejects.toThrow(/already registered/);
  const classify = await post(sender, 'Classify', {
    lines: 'STORE-1',
    category: 'Beverage',
    note: 'Setup',
  });
  await post(receiver, 'Approve', {}, classify.id, 1);
  expect((await db.menuItem.findUniqueOrThrow({ where: { id: item } })).stockTracked).toBe(true);
  const release = await post(sender, 'Urgent', {
    item,
    source: 'shared',
    destination: outlet,
    qty: '2',
    reason: 'Restock bar',
    signature: sender.name,
  });
  await post(receiver, 'Approve', {}, release.id, 1);
  const issue = await post(sender, 'PurposeIssue', {
    ...common,
    qty: '1',
    purpose: 'Complimentary',
    tag: 'Event 23',
    signature: sender.name,
  });
  await post(receiver, 'Approve', {}, issue.id, 1);
  expect(Object.fromEntries((await balances()).map((b) => [b.locationKey, b.onHand]))).toEqual({
    shared: 4,
    [outlet]: 4,
  });
  const reset = await post(sender, 'SupplyRoute', { ...route, destination: 'shared' });
  await post(receiver, 'Approve', {}, reset.id, 1);
  expect(
    (await db.outletMenuItem.findUniqueOrThrow({ where: { id: listing } })).supplyLocation,
  ).toBeNull();
  const reviewer = await staff(),
    counter = await staff();
  const count = await post(sender, 'BinRound', {
    ...common,
    bins: 'Shelf,Drawer',
    due: '2099-10-10',
  });
  const bin = (user: typeof sender, binChoice: string, revision: number) =>
    post(user, 'SubmitBin', { signature: user.name, binChoice, count: '1' }, count.id, revision);
  await bin(receiver, 'Shelf', 1);
  await bin(receiver, 'Drawer', 2);
  await post(reviewer, 'RequestRecount', { reason: 'Check difference' }, count.id, 3);
  await expect(bin(receiver, 'Shelf', 4)).rejects.toMatchObject({ status: 403 });
  await bin(counter, 'Shelf', 4);
  await bin(counter, 'Drawer', 5);
  await expect(
    post(receiver, 'ReviewUsage', { reason: 'Reviewed', signature: receiver.name }, count.id, 6),
  ).rejects.toMatchObject({ status: 403 });
  await post(
    reviewer,
    'ReviewUsage',
    { reason: 'Confirmed gap', signature: reviewer.name },
    count.id,
    6,
  );

  const pack = async (name: string, tag: string, qty: string) => {
    const doc = await post(sender, 'Conversion', { item, name, tag, pack: qty, note: 'Bundle' });
    await post(receiver, 'Approve', {}, doc.id, 1);
  };
  await pack('tray', 'base', '6');
  await pack('carton', 'tray', '4');
  await expect(pack('carton', 'tray', '4')).rejects.toThrow(/already/);
  const menu = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'PUNCH',
      baseNameI18n: { en: 'Punch' },
      baseDescI18n: {},
      isActive: true,
      stockTracked: false,
      dietaryTags: [],
      allergenTags: [],
    },
  });
  const meal = await db.outletMenuItem.create({
    data: { outletId: rooms, menuItemId: menu.id, priceMinor: 1500 },
  });
  await post(sender, 'Recipe', {
    item: menu.id,
    mode: 'On sale',
    recipe: 'STORE-1=1 carton~20',
    yield: '15',
    note: '2 per serving',
  });
  const after = await balances();
  const available = after.find((b) => b.locationKey === 'shared')!.onHand;
  const requests = await loadSupply(
    db,
    p,
    rooms,
    [meal],
    [
      { outletMenuItemId: meal.id, quantity: 1 },
      { outletMenuItemId: listing, quantity: available - 1 },
    ],
  );
  expect(availableStock({ stockTracked: false, stockBalances: [] }, meal)).toBe(
    Math.floor(available / 2),
  );
  expect(requests.has(meal.id)).toBe(true);
  const review = await post(sender, 'Certificate', {
    source: 'shared',
    stage28: 'Opening',
    signature: sender.name,
    note: 'Counted',
  });
  await expect(
    post(sender, 'Countersign', { signature: sender.name, note: 'Counted' }, review.id, 1),
  ).rejects.toMatchObject({ status: 403 });
  await post(receiver, 'Countersign', { signature: receiver.name, note: 'Counted' }, review.id, 1);
  const updated = await storeRead(db, p, sender, true);
  expect(updated.rows.some((r) => r.section === 'Store day')).toBe(true);
  expect(updated.rows.some((r) => r.section === 'Stock planning')).toBe(true);
});

it('reconciles a beer purchase through receipt, transfer, sale, COGS and bank match', async () => {
  const { id: p } = await db.property.create({ data: { name: 'Inventory cycle' } });
  async function operator(name: string) {
    const u = await db.user.create({
      data: { name, email: randomUUID() + '@example.invalid', propertyId: p },
    });
    return { ...u, propertyId: p, roles: [{ role: 'property_admin', propertyId: p }] };
  }
  const lead = await operator('Lead'),
    other = await operator('Checker'),
    third = await operator('Manager');
  const submit = async (
    user: typeof lead,
    action: string,
    values: Record<string, string>,
    id?: string,
    preview = false,
  ) => {
    const latest = id
      ? (await storeRead(db, p, user, true)).records.find((r) => r.id === id)
      : null;
    return storeWrite(db, p, user, true, {
      request: randomUUID(),
      action,
      id,
      revision: latest?.revision,
      values,
      preview,
    });
  };
  const source = 'shared',
    note = 'Testing';

  const { id: outlet } = await db.outlet.create({
    data: { propertyId: p, nameI18n: { en: 'Bar' }, type: 'restaurant' },
  });
  const { id: item } = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'BEER',
      baseNameI18n: { en: 'Beer' },
      baseDescI18n: {},
      stockTracked: true,
      stockUnit: 'bottle',
      alcoholic: true,
      dietaryTags: [],
      allergenTags: [],
    },
  });
  const binding = await db.outletMenuItem.create({
    data: { outletId: outlet, menuItemId: item, stockMode: 'outlet', priceMinor: 1200 },
  });
  const { today } = await storeRead(db, p, lead, true);
  const { id: supplier } = await db.supplier.create({ data: { propertyId: p, name: 'Supply' } });
  const { id: expense } = await db.expenseCategory.create({
    data: { propertyId: p, name: 'Supplies', code: 'SUP' },
  });
  const { id: budget } = await db.budget.create({
    data: {
      propertyId: p,
      name: 'Weekly',
      periodStart: new Date(today),
      periodEnd: new Date(today),
      currency: (await storeRead(db, p, lead, true)).currency,
      amountMinor: 4000,
      categoryId: expense,
      createdBy: lead.id,
    },
  });

  const po = await submit(lead, 'Order', { source, supplier, budget, lines: 'BEER,6,5', note });
  await submit(other, 'Approve', {}, po.id);
  await submit(third, 'Unload', { note, lines: 'BEER,6,5,L001' }, po.id);
  await submit(
    third,
    'Bill',
    { due: today, expense, lines: 'BEER,6', invoice: 'QA100', total: '30' },
    po.id,
  );
  await submit(other, 'Post', { note }, po.id);
  const transfer = await submit(lead, 'Transfer', {
    source,
    destination: outlet,
    item,
    qty: '4',
    note,
  });
  await submit(other, 'Approve', {}, transfer.id);
  await submit(lead, 'Dispatch', { note }, transfer.id);
  await submit(third, 'Receive', { actual: '4', note }, transfer.id);
  const { reserveOrderStock, settleOrderStock } = await import('./catalog-inventory.js');
  const sale = await db.order.create({
    data: {
      propertyId: p,
      outletId: outlet,
      deliveredAt: new Date(),
      number: randomUUID(),
      status: 'completed',
      currency: 'NGN',
      paymentMethod: 'manual_pos',
      subtotalMinor: 1200,
      totalMinor: 1200,
      taxMinor: 0,
      serviceChargeMinor: 0,
    },
  });
  await db.orderItem.create({
    data: {
      orderId: sale.id,
      outletMenuItemId: binding.id,
      menuItemSnapshot: {},
      quantity: 1,
      unitPriceMinor: 1200,
      linePriceMinor: 1200,
    },
  });
  await db.$transaction((tx) => reserveOrderStock(tx, sale.id));

  await db.$transaction((tx) => settleOrderStock(tx, sale.id, 'fulfill', lead.id));
  expect(
    await db.stockBalance.findFirst({
      where: { propertyId: p, locationKey: outlet, menuItemId: item },
    }),
  ).toMatchObject({ onHand: 3, reserved: 0 });
  const part = await db.payment.create({
    data: {
      orderId: sale.id,
      amountMinor: 1200,
      currency: 'NGN',
      status: 'captured',
      provider: 'manual',
      method: 'manual_pos',
      idempotencyKey: randomUUID(),
      capturedAt: new Date(),
    },
  });

  const deposit = await submit(lead, 'BankBatch', {
    source: outlet,
    credit: 'BANKQA',
    allocation: part.id + ',12',
    fees: '0.10',
    net: '11.90',
    note,
  });
  await submit(other, 'Approve', {}, deposit.id);
  const report = await accountDashboard(db, lead, { propertyId: p, control: '1' });
  expect(report).toMatchObject({
    products: [{ sku: 'BEER', units: 1, revenue: 1200, cost: 500, missing: 0 }],
    bills: [{ amount: 3000 }],
  });
  expect(report.journal).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ account: 'Bank', delta: 1190 }),
      expect.objectContaining({ account: 'Cost of sales', delta: 500 }),
      expect.objectContaining({ account: 'Settlement clearing', delta: 0 }),
    ]),
  );
  expect(report.journal.reduce((n: number, j: { delta: number }) => n + j.delta, 0)).toBe(0);
  const dashboard = await accountDashboard(db, lead, { propertyId: p });
  expect(dashboard.payments).toMatchObject([{ status: 'Matched', diff: 0 }]);
  await db.order.create({
    data: {
      propertyId: p,
      outletId: outlet,
      number: randomUUID(),
      status: 'placed',
      currency: 'NGN',
      paymentMethod: 'manual_pos',
      subtotalMinor: 3300,
      totalMinor: 3300,
      taxMinor: 0,
      serviceChargeMinor: 0,
    },
  });
  const current = await accountDashboard(db, lead, { propertyId: p, days: '7' });
  expect(current.activity).toHaveLength(7);
  expect(current.activity.at(-1)).toMatchObject({
    orders: 2,
    outlets: [
      {
        id: outlet,
        sales: 4500,
        paid: 1200,
        due: 3300,
        delivered: 1200,
        receipts: 1200,
        review: 0,
      },
    ],
  });
  expect(current.stats[0]?.sales).toBe(1200);
});

it('limits low stock to assigned tracked balances and honours reservations, minimums and mute', async () => {
  const { id: p } = await db.property.create({ data: { name: 'Stock alerts' } });
  const { id: o } = await db.outlet.create({
    data: { propertyId: p, nameI18n: { en: 'Bar' }, type: 'restaurant' },
  });
  const { id: item } = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'B',
      baseNameI18n: { en: 'Bottle' },
      baseDescI18n: {},
      isActive: true,
      stockTracked: true,
      allergenTags: [],
      dietaryTags: [],
    },
  });
  for (const locationKey of [o, 'shared', 'transit:123'])
    await db.stockBalance.create({
      data: { propertyId: p, menuItemId: item, locationKey, onHand: 6, reserved: 1 },
    });
  const read = (role: string, outletId?: string) =>
    stockAlerts(db, p, {
      id: randomUUID(),
      propertyId: p,
      name: 'Test',
      email: 'test@example.invalid',
      roles: [{ role, propertyId: p, outletId }],
    });
  await expect(read('waiter')).rejects.toMatchObject({ status: 403 });
  expect(await read('stock_keeper', randomUUID())).toEqual([]);
  expect(await read('stock_keeper', o)).toMatchObject([
    { available: 5, minimum: 5, location: 'Bar' },
  ]);
  expect(await read('property_admin')).toHaveLength(2);
  await db.$executeRaw`insert into store_rules(property_id,item,location,minimum,target,pack,category,days) values(${p},${item},${o},4,12,1,'Drinks',1)`;
  expect(await read('group_admin')).toHaveLength(1);
  await db.$executeRaw`insert into hotel_view_options(property_id,settings) values(${p},'{"alertStock":false}'::jsonb)`;
  expect(await read('property_admin')).toEqual([]);
});
it('reconciles room issues and restores only the last minibar unit on an independent void', async () => {
  const { id: p } = await db.property.create({ data: { name: 'Inventory cycle' } });
  async function operator(name: string) {
    const u = await db.user.create({
      data: { name, email: randomUUID() + '@example.invalid', propertyId: p },
    });
    return { ...u, propertyId: p, roles: [{ role: 'property_admin', propertyId: p }] };
  }
  const lead = await operator('Lead'),
    other = await operator('Checker');
  const submit = async (
    user: typeof lead,
    action: string,
    values: Record<string, string>,
    id?: string,
    preview = false,
  ) => {
    const latest = id
      ? (await storeRead(db, p, user, true)).records.find((r) => r.id === id)
      : null;
    return storeWrite(db, p, user, true, {
      request: randomUUID(),
      action,
      id,
      revision: latest?.revision,
      values,
      preview,
    });
  };
  const source = 'shared',
    note = 'Testing';
  for (const sku of ['A1', 'B2'])
    await submit(lead, 'Material', { sku, name: sku, unit: 'ml', cost: '1' });
  const opening = { source, note, lines: 'A1,1,1,lot1\nB2,2,1,lot2' };
  const approve = async (action: string, values: Record<string, string>) => {
    const { id } = await submit(lead, action, values);
    await expect(submit(lead, 'Approve', {}, id)).rejects.toMatchObject({ status: 403 });
    await submit(other, 'Approve', {}, id);
    return (await storeRead(db, p, lead, true)).records.find((r) => r.id === id)!.ref;
  };
  await approve('Intake', opening);
  const room = await db.room.create({ data: { propertyId: p, number: '104' } });
  const { id: stay } = await db.roomStay.create({
    data: { roomId: room.id, guestNameDigest: 'private', folioRef: 'test' },
  });
  const mappings = 'A1|shared|Minibar|Bar\nB2|shared|Complimentary|Rooms';
  await db.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${randomUUID()},'GuestPolicy','supplies',${JSON.stringify({ json: JSON.stringify({ mappings }) })}::jsonb,${lead.id})`;
  const products = (await storeRead(db, p, lead, true)).products;
  const issue = {
    source,
    item: products.find((x) => x.sku === 'B2')!.id,
    qty: '2',
    room: '104',
    note,
  };
  await expect(
    submit(lead, 'RoomIssue', { ...issue, item: products.find((x) => x.sku === 'A1')!.id }),
  ).rejects.toThrow(/non-sale/);
  const keeper = { ...other, roles: [{ role: 'stock_keeper', propertyId: p }] };
  const reviewer = { ...keeper, grants: [{ propertyId: p, tasks: ['roomstock.review' as const] }] };
  await expect(submit(keeper, 'RoomIssue', issue)).rejects.toMatchObject({ status: 403 });
  const request = await submit(lead, 'RoomIssue', issue);
  expect((await storeRead(db, p, keeper, false)).records.some((r) => r.id === request.id)).toBe(
    false,
  );
  const record = (await storeRead(db, p, reviewer, false)).records.find(
    (r) => r.id === request.id,
  )!;
  expect(record.actions.map((a) => a.action)).toContain('Approve');
  await submit(reviewer, 'Approve', {}, request.id);
  const originalStock = record.ref;
  expect(
    (await storeRead(db, p, reviewer, false)).records.find((r) => r.id === request.id)!.details,
  ).not.toHaveProperty('unitMinor');

  const ret = { source, originalStock, qty: '1', note };
  await approve('RoomDamage', ret);
  await approve('RoomReturn', ret);
  await expect(submit(lead, 'RoomReturn', ret)).rejects.toThrow(/outstanding/);
  const sale = { source, stay, lines: 'A1,1', total: '10', credit: 'mini-1', note };
  await expect(submit(lead, 'GuestCharge', { ...sale, lines: 'B2,1' })).rejects.toThrow(
    /minibar stock/,
  );
  const original = await approve('GuestCharge', sale);
  await expect(approve('GuestCharge', { ...sale, credit: 'mini-2' })).rejects.toThrow(
    /Insufficient/,
  );
  const lots = () =>
    db.$queryRaw`select remaining from sku_lots where property_id=${p} order by lot`;
  expect(await lots()).toEqual([{ remaining: 0 }, { remaining: 1 }]);
  const undo = { source, originalStock: original, note };
  const a = await submit(lead, 'VoidMinibar', undo),
    b = await submit(lead, 'VoidMinibar', undo);
  const results = await Promise.allSettled([a, b].map((x) => submit(other, 'Approve', {}, x.id)));
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  await expect(submit(lead, 'VoidMinibar', undo)).rejects.toThrow(/Already reversed/);
  expect(await lots()).toEqual([{ remaining: 1 }, { remaining: 1 }]);
  expect((await db.roomStay.findUniqueOrThrow({ where: { id: stay } })).stayCharges).toMatchObject({
    other: 0,
    revision: 2,
  });
  expect(await db.auditLog.count({ where: { propertyId: p, action: 'store.minibar.void' } })).toBe(
    1,
  );
});
