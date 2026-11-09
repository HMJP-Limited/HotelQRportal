import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SystemFinanceQuerySchema } from '@hotelqr/contracts';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { SuperAdminService } from './superadmin.service.js';
const setup = new PrismaClient(),
  db = new TenantPrismaClient(),
  service = new SuperAdminService(db, new ConfigService());
let ids: string[], outlets: string[], actor: Parameters<SuperAdminService['finance']>[0];
const read = (extra: Record<string, unknown> = {}) =>
  runWithTenantScope(ids, () =>
    service.finance(
      actor,
      SystemFinanceQuerySchema.parse({
        from: '2026-11-01',
        to: '2026-11-03',
        currency: 'NGN',
        ...extra,
      }),
    ),
  );
describe.sequential(
  'system finance: currency, recognition dates, costs, budgets and tenant isolation',
  () => {
    beforeAll(async () => {
      if (!new URL(process.env.DATABASE_URL!).pathname.match(/_tests?$/))
        throw Error('Disposable test database required');
      const groupId = randomUUID();
      ids = (
        await Promise.all(
          [0, 1, 2].map((i) =>
            setup.property.create({
              data: { name: `Finance ${randomUUID()}`, groupId: i === 2 ? randomUUID() : groupId },
            }),
          ),
        )
      ).map((p) => p.id);
      outlets = (
        await Promise.all(
          ids.map((propertyId) =>
            setup.outlet.create({
              data: { propertyId, type: 'restaurant', nameI18n: { en: 'Restaurant' } },
            }),
          ),
        )
      ).map((o) => o.id);
      const user = await setup.user.create({
        data: { name: 'Finance owner', email: `${randomUUID()}@example.test`, propertyId: ids[0] },
      });
      actor = {
        id: user.id,
        email: user.email,
        roles: [
          { role: 'group_admin', propertyId: ids[0] },
          { role: 'waiter', propertyId: ids[2] },
        ],
      };
      async function order(
        i: number,
        amount: number,
        currency = 'NGN',
        synthetic = false,
        delivered = '2026-11-02T12:00:00Z',
      ) {
        const item = await setup.menuItem.create({
          data: {
            propertyId: ids[i],
            sku: randomUUID(),
            baseNameI18n: { en: 'Dish' },
            baseDescI18n: {},
            allergenTags: [],
            dietaryTags: [],
          },
        });
        const entry = await setup.outletMenuItem.create({
          data: { outletId: outlets[i], menuItemId: item.id, priceMinor: amount, currency },
        });
        return setup.order.create({
          data: {
            propertyId: ids[i],
            outletId: outlets[i],
            number: randomUUID(),
            currency,
            isSynthetic: synthetic,
            status: 'completed',
            placedAt: new Date('2026-10-01'),
            deliveredAt: new Date(delivered),
            subtotalMinor: amount,
            taxMinor: 0,
            serviceChargeMinor: 0,
            totalMinor: amount,
            paymentMethod: 'card',
            items: {
              create: [
                {
                  outletMenuItemId: entry.id,
                  quantity: 2,
                  unitPriceMinor: amount,
                  linePriceMinor: amount,
                  menuItemSnapshot: { costPriceMinor: 100, costCurrency: currency },
                },
              ],
            },
          },
        });
      }
      const a = await order(0, 10000),
        b = await order(1, 20000),
        usd = await order(1, 1000, 'USD'),
        synthetic = await order(0, 999999, 'NGN', true),
        foreign = await order(2, 888888);
      await order(0, 9999, 'NGN', false, '2026-11-04T00:00:00Z');
      const bLine = await setup.orderItem.findFirstOrThrow({ where: { orderId: b.id } });
      await setup.orderItem.update({
        where: { id: bLine.id },
        data: { menuItemSnapshot: { costPriceMinor: 500, costCurrency: 'USD' } },
      });
      const aLine = await setup.orderItem.findFirstOrThrow({ where: { orderId: a.id } });
      for (const snapshot of [
        { costPriceMinor: 300 },
        { costPriceMinor: null },
        { costPriceMinor: 999, costCurrency: 'NGN' },
      ])
        await setup.orderItem.create({
          data: {
            orderId: a.id,
            outletMenuItemId: aLine.outletMenuItemId,
            quantity: 1,
            unitPriceMinor: 100,
            linePriceMinor: 100,
            status: snapshot.costPriceMinor === 999 ? 'voided' : 'ready',
            menuItemSnapshot: snapshot,
          },
        });
      for (const o of [a, b, usd, synthetic, foreign])
        await setup.payment.create({
          data: {
            orderId: o.id,
            method: 'card',
            provider: 'paystack',
            currency: o.currency,
            amountMinor: o.totalMinor,
            status: o === a ? 'refund_pending' : 'captured',
            refundedAmountMinor: o === a ? 2000 : 0,
            capturedAt: new Date('2026-11-02T12:00:00Z'),
            idempotencyKey: randomUUID(),
          },
        });
      await setup.payment.create({
        data: {
          orderId: a.id,
          method: 'cash',
          provider: 'manual',
          currency: 'NGN',
          amountMinor: 500,
          status: 'pending',
          idempotencyKey: randomUUID(),
        },
      });
      await setup.payment.create({
        data: {
          orderId: a.id,
          method: 'card',
          provider: 'paystack',
          currency: 'NGN',
          amountMinor: 700,
          status: 'failed',
          updatedAt: new Date('2026-11-02'),
          idempotencyKey: randomUUID(),
        },
      });
      const categories = (
        await Promise.all(
          ids.map((propertyId) =>
            setup.expenseCategory.create({
              data: { propertyId, code: randomUUID(), name: 'Supplies' },
            }),
          ),
        )
      ).map((c) => c.id);
      async function expense(
        i: number,
        amount: number,
        currency = 'NGN',
        day = '2026-11-02',
        outlet: string | null = outlets[i],
        status = 'approved',
      ) {
        return setup.expense.create({
          data: {
            propertyId: ids[i],
            outletId: outlet,
            categoryId: categories[i],
            currency,
            amountMinor: amount,
            incurredOn: new Date(day),
            status,
            paymentMethod: 'cash',
            remarks: 'Integration test',
            createdBy: user.id,
          },
        });
      }
      await expense(0, 1000);
      await expense(0, 500, 'NGN', '2026-11-02', null);
      await expense(1, 2000);
      await expense(1, 100, 'USD');
      await expense(2, 888888);
      await expense(0, 5000, 'NGN', '2026-11-05');
      await expense(0, 999, 'NGN', '2026-11-02', outlets[0], 'draft');
      await expense(0, 400, 'NGN', '2026-10-15', outlets[0], 'submitted');
      await setup.budget.create({
        data: {
          propertyId: ids[0],
          name: 'Whole month budget',
          periodStart: new Date('2026-11-01'),
          periodEnd: new Date('2026-11-30'),
          amountMinor: 5000,
          currency: 'NGN',
          createdBy: user.id,
        },
      });
      for (const [i, variance, currency] of [
        [0, -100, 'NGN'],
        [1, 50, 'NGN'],
        [2, 9999, 'NGN'],
        [1, 2, 'USD'],
      ] as const)
        await setup.businessDay.create({
          data: {
            propertyId: ids[i],
            outletId: outlets[i],
            businessDate: new Date(currency === 'USD' ? '2026-11-03' : '2026-11-02'),
            currency,
            status: 'closed',
            openingFloatMinor: 0,
            openedBy: user.id,
            closedBy: user.id,
            closedAt: new Date('2026-11-03T12:00:00Z'),
            expectedClosingCashMinor: 10000,
            countedClosingCashMinor: 10000 + variance,
            varianceMinor: variance,
          },
        });
    });
    afterAll(async () => {
      await db.$disconnect();
      await setup.$disconnect();
    });
    it('covers all owned properties while excluding foreign and synthetic records, even under a broader staff tenant scope', async () => {
      const result = await read();
      expect(result.scope).toMatchObject({ propertyCount: 2, outletCount: 2 });
      expect(result.totals).toMatchObject({
        completedOrderValueMinor: '30000',
        completedOrders: 2,
        capturedMinor: '30000',
        refundAdjustmentsMinor: '2000',
        retainedCaptureMinor: '28000',
        approvedExpenseMinor: '3500',
        expenseCount: 3,
      });
      expect(result.daily.reduce((n, d) => n + BigInt(d.capturedMinor), 0n)).toBe(30000n);
      expect(result.outlets.reduce((n, o) => n + BigInt(o.completedOrderValueMinor), 0n)).toBe(
        30000n,
      );
      expect(result.unallocatedExpenseMinor).toBe('500');
    });
    it('keeps currencies distinct and uses delivery, capture and incurred dates rather than order placement', async () => {
      const result = await read({ currency: 'USD' });
      expect(result.totals).toMatchObject({
        completedOrderValueMinor: '1000',
        capturedMinor: '1000',
        approvedExpenseMinor: '100',
        knownItemCostMinor: '200',
      });
      expect(result.availableCurrencies).toEqual(['NGN', 'USD']);
      expect(result.daily.map((d) => d.date)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03']);
      expect(result.daily[0].completedOrderValueMinor).toBe('0');
    });
    it('distinguishes missing cost, unknown/mismatched currency and verified costs; voided lines never inflate costs', async () => {
      expect((await read()).totals).toMatchObject({
        knownItemCostMinor: '200',
        costedLines: 1,
        missingCostLines: 1,
        unverifiedCostCurrencyLines: 2,
      });
    });
    it('uses entire budget periods, including when one outlet or a shorter reporting window is selected', async () => {
      const result = await read({ propertyId: ids[0], outletId: outlets[0] });
      expect(result.totals.approvedExpenseMinor).toBe('1000');
      expect(result.budgets.items[0]).toMatchObject({
        amountMinor: '5000',
        spentMinor: '6500',
        remainingMinor: '-1500',
        outletName: null,
      });
    });
    it('keeps current exceptions separate and reports shortages, surpluses and signed variances without currency mixing', async () => {
      const result = await read();
      expect(result.exceptions).toMatchObject({
        pendingPayments: 1,
        pendingPaymentMinor: '500',
        failedPayments: 1,
        refundPending: 1,
        expenseApprovals: 1,
        expenseApprovalMinor: '400',
      });
      expect(result.cash).toEqual({
        closeoutCount: 2,
        varianceCount: 2,
        varianceMinor: '-50',
        shortagesMinor: '100',
        surplusesMinor: '50',
      });
    });
    it('rejects unauthorized scopes and returns honest empty reports', async () => {
      await expect(read({ propertyId: ids[2] })).rejects.toMatchObject({ status: 404 });
      await expect(read({ propertyId: ids[0], outletId: outlets[1] })).rejects.toMatchObject({
        status: 404,
      });
      const empty = await read({ from: '2026-09-01', to: '2026-09-02' });
      expect(empty.totals.completedOrderValueMinor).toBe('0');
      expect(empty.daily).toHaveLength(2);
      expect(empty.budgets.items).toEqual([]);
    });
  },
);
