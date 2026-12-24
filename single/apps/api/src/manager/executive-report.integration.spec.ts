import { outletComparison } from './outlet-comparison.js';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it } from 'vitest';
import { outletSelect, summary } from '../finance/pos-summary.js';
import { hotelTrading } from '../finance/trading.js';
import { metrics } from './director-metrics.js';
import { executiveReport } from './executive-report.js';

it('reconciles units while isolating executive value, tax and costs in both profit reports', async () => {
  const client = new PrismaClient();
  const zone = 'Africa/Lagos';
  const date = '2026-12-20';
  const start = new Date(date + 'T00:00:00+01:00');
  const end = new Date(+start + 86400000);
  const placedAt = new Date(+start + 3600000);
  const rollback = new Error('Rollback test property');
  try {
    await client.$transaction(
      async (db) => {
        const { id: propertyId } = await db.property.create({
          data: { name: 'Reconciliation', timeZone: zone, baseCurrency: 'NGN' },
        });
        const site = await db.outlet.create({
          data: { propertyId, type: 'restaurant', nameI18n: { en: 'Restaurant' } },
          select: outletSelect,
        });
        const item = await db.menuItem.create({
          data: {
            propertyId,
            sku: randomUUID(),
            baseNameI18n: { en: 'Rice' },
            baseDescI18n: {},
            allergenTags: [],
            dietaryTags: [],
            costPriceMinor: 10000,
          },
        });
        const product = await db.outletMenuItem.create({
          data: { outletId: site.id, menuItemId: item.id, priceMinor: 50000, currency: 'NGN' },
        });
        for (const [paymentMethod, quantity] of [
          ['manual_pos', 3],
          ['owner_internal', 2],
        ] as const) {
          const totalMinor = 50000 * quantity;
          const line = {
            outletMenuItemId: product.id,
            quantity,
            unitPriceMinor: 50000,
            linePriceMinor: totalMinor,
            menuItemSnapshot: { name: 'Rice', costCurrency: 'NGN', costPriceMinor: 10000 },
          };
          await db.order.create({
            data: {
              propertyId,
              outletId: site.id,
              number: paymentMethod,
              placedAt,
              deliveredAt: placedAt,
              status: 'completed',
              paymentMethod,
              // Deliberately simulate a past executive record with a stale tax value.
              totalMinor,
              subtotalMinor: totalMinor,
              taxMinor: 1000,
              serviceChargeMinor: 0,
              items: { create: [line, { ...line, status: 'rejected' }] },
            },
          });
        }
        const report = await summary(db, [site], {
          start,
          end,
          scope: 'hotel',
          oversight: true,
          withCosts: true,
        });
        expect(report.totals).toMatchObject({ sales: 150000, vat: 1000, review: 100000 });
        expect(report.items).toHaveLength(2);
        expect(report.items).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ executive: true, qty: 2 }),
            expect.objectContaining({ executive: false, qty: 3 }),
          ]),
        );
        const executive = await executiveReport(db, [site], start, end, false);
        expect(executive.rows).toHaveLength(1);
        expect(executive.rows[0]).toMatchObject({
          amount: 100000,
          lines: [{ qty: 2, cost: null }],
        });
        const director = await metrics(
          db,
          [site],
          true,
          randomUUID(),
          { director: true, revision: 0, grants: ['finance'], schedules: [], hour: 8, target: 0 },
          start,
          end,
          false,
          end,
        );
        expect(director.finance).toMatchObject({
          revenue: 149000,
          cogs: 30000,
          consumption: 20000,
          profit: 119000,
        });
        expect(await hotelTrading(db, propertyId, zone, 'NGN', date, date)).toMatchObject({
          orders: 1,
          verifiedCostMinor: 30000,
          grossProfitMinor: 119000,
          operatingEstimateMinor: 119000,
        });
        const bar = await db.outlet.create({
          data: { propertyId, type: 'restaurant', nameI18n: { en: 'Bar' } },
          select: outletSelect,
        });
        const mixed = await db.order.create({
          data: {
            propertyId,
            outletId: site.id,
            number: 'shared',
            placedAt,
            paymentMethod: 'manual_pos',
            totalMinor: 2400000,
            subtotalMinor: 2400000,
            taxMinor: 0,
            serviceChargeMinor: 0,
            items: {
              create: [1500000, 900000].map((price, i) => ({
                outletMenuItemId: product.id,
                quantity: 1,
                unitPriceMinor: price,
                linePriceMinor: price,
                menuItemSnapshot: { name: i ? 'Juice' : 'Lunch' },
              })),
            },
          },
          include: { items: true },
        });
        await db.$executeRaw`insert into prep_orders(order_id,source,policy_revision,rule) values(${mixed.id},${site.id},1,'{}'::jsonb)`;
        for (const line of mixed.items) {
          const food = line.linePriceMinor === 1500000;
          await db.$executeRaw`insert into split_sales(id,order_id,destination,section,line_ids) values(${randomUUID()},${mixed.id},${food ? site.id : bar.id},${food ? 'food' : 'drinks'},ARRAY[${line.id}])`;
        }
        expect(mixed.items[0].menuItemSnapshot).toMatchObject({
          costPriceMinor: 10000,
          costCurrency: 'NGN',
          costCapturedAt: expect.any(String),
        });
        await db.menuItem.update({ where: { id: item.id }, data: { costPriceMinor: 40000 } });
        const result = await outletComparison(db, [site, bar], start, end, false, true, end);
        expect(result.outlets[0].current).toMatchObject({
          sales: 900000,
          finance: { cogs: 10000, coverage: [{ lowest: 10000, highest: 10000, missing: 0 }] },
          orders: 1,
          units: 1,
          executive: 0,
          products: [{ name: 'Juice' }],
        });
        expect(result.outlets[1].current).toMatchObject({
          sales: 1650000,
          orders: 2,
          units: 4,
          executive: 100000,
          executiveUnits: 2,
          finance: { gross: 1609000 },
        });
        expect(
          Object.values(result.outlets[1].current.points).reduce((s, row) => s + row.sales, 0),
        ).toBe(1650000);
        const scoped = await outletComparison(db, [bar], start, end, false, false, end);
        expect(scoped.outlets).toHaveLength(1);
        expect(scoped.outlets[0].current.finance).toBeNull();
        expect(scoped.outlets[0].prior.finance).toBeNull();
        expect((await executiveReport(db, [site], start, end, true)).rows[0].lines[0].cost).toBe(
          20000,
        );
        await expect(
          db.orderItem.update({
            where: { id: mixed.items[0].id },
            data: { menuItemSnapshot: { costPriceMinor: 40000 } },
          }),
        ).rejects.toThrow(/cost is frozen/);
        throw rollback;
      },
      { timeout: 20000 },
    );
  } catch (e) {
    if (e !== rollback) throw e;
  } finally {
    await client.$disconnect();
  }
}, 30000);
