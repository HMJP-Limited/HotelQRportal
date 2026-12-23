import { documentData, documentInclude, digitalSummary } from '../order/document-data.js';
import { TillController } from '../finance/till.controller.js';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { FinanceService } from '../finance/finance.service.js';
import { MenuCategoryService } from './menu-category.service.js';
import { TableOperationsService } from './table-operations.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const audit = new AuditService(prisma);
const categories = new MenuCategoryService(prisma, audit);
const tables = new TableOperationsService(prisma, audit);
const finance = new FinanceService(prisma, audit);
let propertyId: string;
let outletId: string;
let tableA: string;
let tableB: string;
let tableC: string;
let manager: StaffUserData;
let admin: StaffUserData;

const dateText = (date = new Date()) => date.toISOString().slice(0, 10);

describe.sequential('restaurant operations, finance, and immutable closeout', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({
      data: { name: `Restaurant operations ${marker}`, timeZone: 'UTC', baseCurrency: 'NGN' },
    });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Integration restaurant' }, type: 'restaurant' },
    });
    outletId = outlet.id;
    const [managerUser, adminUser] = await Promise.all([
      prisma.user.create({
        data: {
          propertyId,
          email: `ops-manager-${marker}@example.invalid`,
          name: 'Operations Manager',
          status: 'active',
          roleAssignments: { create: { propertyId, outletId, role: 'manager' } },
        },
      }),
      prisma.user.create({
        data: {
          propertyId,
          email: `ops-admin-${marker}@example.invalid`,
          name: 'Operations Admin',
          status: 'active',
          roleAssignments: { create: { propertyId, role: 'property_admin' } },
        },
      }),
    ]);
    manager = {
      id: managerUser.id,
      email: managerUser.email,
      name: managerUser.name,
      propertyId,
      roles: [{ role: 'manager', propertyId, outletId }],
    };
    admin = {
      id: adminUser.id,
      email: adminUser.email,
      name: adminUser.name,
      propertyId,
      roles: [{ role: 'property_admin', propertyId }],
    };
    const createdTables = await Promise.all(
      ['A1', 'A2', 'A3'].map((label) => prisma.table.create({ data: { outletId, label } })),
    );
    [tableA, tableB, tableC] = createdTables.map((table) => table.id) as [string, string, string];
  });

  it('enforces category hierarchy and prevents cycles', async () => {
    const parent = await categories.create(
      { propertyId, code: `food-${marker}`, nameI18n: { en: 'Food' }, sortOrder: 1 },
      admin,
    );
    const child = await categories.create(
      {
        propertyId,
        parentId: parent.id,
        code: `mains-${marker}`,
        nameI18n: { en: 'Mains' },
        sortOrder: 2,
      },
      admin,
    );
    await expect(categories.update(parent.id, { parentId: child.id }, admin)).rejects.toMatchObject(
      { status: 400 },
    );
    const visible = await categories.list(propertyId, manager);
    expect(visible.map((category) => category.id)).toEqual(
      expect.arrayContaining([parent.id, child.id]),
    );
  });

  it('atomically merges, rejects duplicate occupancy, and retains split history', async () => {
    const attempts = await Promise.allSettled([
      tables.merge({ outletId, label: 'Party one', tableIds: [tableA, tableB] }, admin),
      tables.merge({ outletId, label: 'Party two', tableIds: [tableA, tableC] }, admin),
    ]);
    expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const active = (await tables.listMerges(outletId, manager)).find(
      (merge) => merge.status === 'active',
    )!;
    const split = await tables.split(active.id, { reason: 'Party completed service' }, admin);
    expect(split.status).toBe('dissolved');
    expect(split.members.every((member) => member.leftAt)).toBe(true);
  });

  it('moves only active same-outlet orders and makes location history append-only', async () => {
    const order = await prisma.order.create({
      data: {
        propertyId,
        outletId,
        tableId: tableA,
        number: `MOVE-${marker}`,
        status: 'accepted',
        subtotalMinor: 1000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 1000,
        paymentMethod: 'cash_on_delivery',
      },
    });
    const moved = await tables.transferOrder(
      order.id,
      { tableId: tableC, reason: 'Guest requested a quieter table' },
      manager,
    );
    expect(moved.tableId).toBe(tableC);
    expect(moved.locationEvents).toHaveLength(1);
    await expect(
      prisma.orderLocationEvent.update({
        where: { id: moved.locationEvents[0]!.id },
        data: { reason: 'tampered' },
      }),
    ).rejects.toThrow();
    await prisma.order.update({ where: { id: order.id }, data: { status: 'completed' } });
    await expect(
      tables.transferOrder(order.id, { tableId: tableA, reason: 'Invalid closed move' }, manager),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('runs dual-control expenses, idempotent recurring generation, budgets, margin, and cash variance', async () => {
    const expenseCategory = await finance.createCategory(
      { propertyId, code: `supplies-${marker}`, name: 'Supplies' },
      admin,
    );
    const supplier = await finance.createSupplier(
      { propertyId, name: `Market ${marker}`, email: `market-${marker}@example.invalid` },
      admin,
    );
    const day = await finance.openBusinessDay(
      {
        propertyId,
        outletId,
        businessDate: dateText(),
        openingFloatMinor: 10_000,
        currency: 'NGN',
      },
      admin,
    );
    const menuItem = await prisma.menuItem.create({
      data: {
        propertyId,
        sku: `COST-${marker}`,
        baseNameI18n: { en: 'Costed dish' },
        baseDescI18n: { en: '' },
        allergenTags: [],
        dietaryTags: [],
      },
    });
    const binding = await prisma.outletMenuItem.create({
      data: { outletId, menuItemId: menuItem.id, priceMinor: 5_000 },
    });
    const sale = await prisma.order.create({
      data: {
        propertyId,
        outletId,
        tableId: tableA,
        number: `SALE-${marker}`,
        status: 'delivered',
        subtotalMinor: 5_000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 5_000,
        currency: 'NGN',
        paymentMethod: 'cash_on_delivery',
        deliveredAt: new Date(),
        items: {
          create: {
            outletMenuItemId: binding.id,
            menuItemSnapshot: { name: 'Costed dish', costPriceMinor: 2_000, costCurrency: 'NGN' },
            quantity: 1,
            unitPriceMinor: 5_000,
            linePriceMinor: 5_000,
            status: 'done',
          },
        },
      },
    });
    const tills = new TillController(prisma);
    const unpaid = await finance.businessDaySummary(day.id, admin);
    expect(unpaid.cashSalesMinor).toBe(0);
    await expect(
      tills.open(outletId, admin, { registerName: 'Counter', openingMinor: 1000 }),
    ).rejects.toMatchObject({ status: 404 });
    const counterCashier: StaffUserData = {
      ...admin,
      roles: [{ role: 'cashier', propertyId, outletId }],
    };
    const barCashier: StaffUserData = {
      ...manager,
      roles: [{ role: 'cashier', propertyId, outletId }],
    };
    const shift = await tills.open(outletId, counterCashier, {
      registerName: 'Counter',
      openingMinor: 1000,
    });
    const second = await tills.open(outletId, barCashier, {
      registerName: 'Bar',
      openingMinor: 500,
    });
    const first = {
      requestId: randomUUID(),
      shiftId: shift.id,
      orderId: sale.id,
      amountMinor: 3000,
      tenderedMinor: 5000,
    };
    const attempts = await Promise.all([
      tills.collect(outletId, counterCashier, first),
      tills.collect(outletId, counterCashier, first),
    ]);
    expect(attempts[0].id).toBe(attempts[1].id);
    await expect(
      tills.collect(outletId, barCashier, { ...first, requestId: randomUUID() }),
    ).rejects.toMatchObject({ status: 404 });
    const remainder = { ...first, shiftId: second.id, amountMinor: 2000, tenderedMinor: 2000 };
    const race = await Promise.allSettled(
      [1, 2].map(() =>
        tills.collect(outletId, barCashier, { ...remainder, requestId: randomUUID() }),
      ),
    );
    expect(race.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
    expect((await tills.dashboard(outletId, counterCashier, sale.number)).orders[0]?.dueMinor).toBe(
      0,
    );
    await expect(
      finance.closeBusinessDay(day.id, { countedClosingCashMinor: 0 }, admin),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      (await tills.close(outletId, shift.id, counterCashier, { countedMinor: 4000 })).expectedMinor,
    ).toBe(4000);
    expect(
      (await tills.close(outletId, second.id, barCashier, { countedMinor: 2400 })).expectedMinor,
    ).toBe(2500);
    const collected = await prisma.order.findUniqueOrThrow({
      where: { id: sale.id },
      include: documentInclude,
    });
    const summaryReceipt = digitalSummary(collected, documentData(collected, 'UTC', 0));
    expect(summaryReceipt).toMatchObject({ status: 'Paid', total: '5000', outstanding: '0' });
    expect(summaryReceipt.payments).toHaveLength(2);
    expect(summaryReceipt.payments).toContainEqual(
      expect.objectContaining({ method: 'Cash', tendered: '5000', change: '2000', amount: '3000' }),
    );
    expect(sale.id).toBeTruthy();
    const expense = await finance.createExpense(
      {
        propertyId,
        outletId,
        categoryId: expenseCategory.id,
        supplierId: supplier.id,
        businessDayId: day.id,
        incurredOn: dateText(),
        amountMinor: 1_000,
        currency: 'NGN',
        paymentMethod: 'cash',
        remarks: 'Fresh vegetables',
      },
      manager,
    );
    await finance.submitExpense(expense.id, manager);
    await expect(
      finance.decideExpense(
        expense.id,
        { decision: 'approve', reason: 'Self approval attempt' },
        manager,
      ),
    ).rejects.toMatchObject({ status: 403 });
    const approved = await finance.decideExpense(
      expense.id,
      { decision: 'approve', reason: 'Receipt and delivery verified' },
      admin,
    );
    expect(approved.status).toBe('approved');
    await finance.addCashMovement(
      day.id,
      { type: 'paid_in', amountMinor: 500, reason: 'Additional service float' },
      admin,
    );
    const summary = await finance.businessDaySummary(day.id, admin);
    expect(summary.expectedClosingCashMinor).toBe(14_500);
    const movement = summary.movements[0]!;
    await expect(
      prisma.cashMovement.update({ where: { id: movement.id }, data: { reason: 'tampered' } }),
    ).rejects.toThrow();
    const schedule = await finance.createRecurring(
      {
        propertyId,
        outletId,
        categoryId: expenseCategory.id,
        name: `Cleaning ${marker}`,
        amountMinor: 2_500,
        currency: 'NGN',
        frequency: 'monthly',
        interval: 1,
        startsOn: dateText(),
        nextDueOn: dateText(),
      },
      admin,
    );
    const firstGeneration = await finance.generateRecurring(propertyId, dateText(), admin);
    const secondGeneration = await finance.generateRecurring(propertyId, dateText(), admin);
    expect(firstGeneration.generated).toBe(1);
    expect(secondGeneration.generated).toBe(0);
    expect(schedule.id).toBeTruthy();
    await finance.createBudget(
      {
        propertyId,
        outletId,
        categoryId: expenseCategory.id,
        name: `Monthly supplies ${marker}`,
        periodStart: dateText(),
        periodEnd: dateText(),
        amountMinor: 3_000,
        currency: 'NGN',
      },
      admin,
    );
    const nextDay = new Date();
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const concurrentBudgets = await Promise.allSettled([
      finance.createBudget(
        {
          propertyId,
          outletId,
          categoryId: expenseCategory.id,
          name: `Concurrent A ${marker}`,
          periodStart: dateText(nextDay),
          periodEnd: dateText(nextDay),
          amountMinor: 4_000,
          currency: 'NGN',
        },
        admin,
      ),
      finance.createBudget(
        {
          propertyId,
          outletId,
          categoryId: expenseCategory.id,
          name: `Concurrent B ${marker}`,
          periodStart: dateText(nextDay),
          periodEnd: dateText(nextDay),
          amountMinor: 4_000,
          currency: 'NGN',
        },
        admin,
      ),
    ]);
    expect(concurrentBudgets.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(concurrentBudgets.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const report = await finance.report(
      { propertyId, outletId, from: dateText(), to: dateText() },
      manager,
    );
    expect(report.revenueMinor).toBeGreaterThanOrEqual(5_000);
    expect(report.costOfGoodsMinor).toBeGreaterThanOrEqual(2_000);
    expect(report.operatingExpenseMinor).toBe(1_000);
    expect(report.budgets[0]?.spentMinor).toBe(1_000);
    const closed = await finance.closeBusinessDay(
      day.id,
      { countedClosingCashMinor: 14_400, notes: 'Till counted by two staff' },
      admin,
    );
    expect(closed.varianceMinor).toBe(-100);
    await expect(
      finance.addCashMovement(
        day.id,
        { type: 'paid_out', amountMinor: 100, reason: 'Late mutation attempt' },
        admin,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  afterAll(async () => {
    // These records intentionally remain in the disposable integration database because the
    // append-only database triggers must never be disabled merely to clean a test fixture.
    await prisma.$disconnect();
  });
});
