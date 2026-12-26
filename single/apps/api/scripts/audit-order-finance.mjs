// Run from apps/api after compiling. Use an environment with database access.
// node scripts/audit-order-finance.mjs PROPERTY_UUID [ORDER_NUMBER]
// All values are integer minor units. No payment, snapshot or ledger writes.
import { PrismaClient } from '@prisma/client';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [property, reference] = process.argv.slice(2);
if (!/^[a-f\d-]{36}$/i.test(property ?? '')) throw Error('Supply a property UUID');
const load = (file) => import(pathToFileURL(resolve('dist', file)).href);
const { summary, outletSelect } = await load('finance/pos-summary.js');
const { balances } = await load('manager/settlement.js');
const db = new PrismaClient();
try {
  const results = await db.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const hotel = await tx.property.findUniqueOrThrow({
        where: { id: property },
        select: { baseCurrency: true },
      });
      const bills = await tx.$queryRaw`
      SELECT c.currency,count(*)::int bills,sum(c.net_total)::text sales,
        sum(c.net_tax)::text vat,sum(c.due)::text due,
        count(*) filter(where cardinality(c.issues)>0)::int exceptions
      FROM order_financial_checks c WHERE c."propertyId"=${property} AND NOT c."isSynthetic"
      GROUP BY c.currency ORDER BY c.currency`;
      const splits = await tx.$queryRaw`
      SELECT c.id,c.net_total,c.net_tax,c.due::int due
      FROM order_financial_checks c WHERE c."propertyId"=${property} AND NOT c."isSynthetic"
      AND EXISTS (select 1 from split_sales s where s.order_id=c.id)`;
      let splitExceptions = 0;
      for (let i = 0; i < splits.length; i += 200) {
        const batch = splits.slice(i, i + 200);
        const shares = await balances(
          tx,
          batch.map((r) => r.id),
        );
        for (const row of batch) {
          const parts = shares.filter((s) => s.order_id === row.id);
          const sum = (key) => parts.reduce((n, s) => n + s[key], 0);
          if (
            !parts.length ||
            sum('net') !== row.net_total ||
            sum('tax') !== row.net_tax ||
            sum('due') !== row.due ||
            sum('paid') + sum('due') !== row.net_total ||
            parts.some((s) => s.paid < 0 || s.due < 0 || (s.voided && (s.net || s.tax || s.due)))
          )
            splitExceptions++;
        }
      }
      const [ledger] = await tx.$queryRaw`
      SELECT count(*)::int entries, count(*) filter(where amount<=0 OR debit IS NULL OR
        credit IS NULL OR debit=credit OR event IS NULL)::int invalid,
        (count(*)-count(distinct event))::int repeated
      FROM store_effective24 WHERE property_id=${property}`;
      const reports = await tx.$queryRaw`
      SELECT r.shift_id id, r.staff_id staff, r.starts, r.ends, s."outletId" outlet,
        coalesce(r.detail->'latest',r.detail)->'totals' totals
      FROM shift_report r JOIN staff_shifts s ON s.id=r.shift_id AND s."propertyId"=r.property_id
       AND s."userId"=r.staff_id AND s."startsAt"=r.starts AND s."endsAt"=r.ends
       AND coalesce(s."outletId",'*')=r.scope AND s.status<>'cancelled'
      WHERE r.property_id=${property} AND r.ends <= now() AT TIME ZONE 'UTC'
      ORDER BY r.ends DESC, r.shift_id LIMIT 100`;
      const sites = await tx.outlet.findMany({
        where: { propertyId: property },
        select: outletSelect,
      });
      const shifts = [];
      for (const row of reports) {
        const scope = row.outlet ? sites.filter((s) => s.id === row.outlet) : sites;
        const { totals } = await summary(tx, scope, {
          start: row.starts,
          end: row.ends,
          operator: row.staff,
          scope: 'mine_all',
          timed: true,
        });
        const differences = Object.keys(totals).filter((k) => totals[k] !== row.totals[k]);
        shifts.push({
          id: row.id,
          sales: totals.sales,
          vat: totals.vat,
          net: totals.net,
          due: totals.outstanding,
          differences,
        });
      }
      const order = reference
        ? await tx.$queryRaw`
      SELECT f.number,f.currency,f."totalMinor" original,f.net_total,f.net_tax,f.void_minor,
        f.linked_minor,f.bad_link,f.unassigned,c.due::text due,
        (select count(*)::int from manager_action_requests a WHERE a."orderId"=f.id AND
          a.status='completed' AND a.action IN ('partial_void','void')) voids
      FROM financial_orders f LEFT JOIN order_financial_checks c ON c.id=f.id
      WHERE f."propertyId"=${property} AND f.number=${reference} AND NOT f."isSynthetic"`
        : undefined;
      return {
        currency: hotel.baseCurrency,
        bills,
        splits: splits.length,
        splitExceptions,
        ledger,
        shifts,
        order,
      };
    },
    { isolationLevel: 'RepeatableRead', timeout: 60000 },
  );
  console.log(JSON.stringify(results, null, 2));
  if (
    results.bills.some((row) => row.exceptions) ||
    results.splitExceptions ||
    results.ledger.invalid ||
    results.ledger.repeated ||
    results.shifts.some((s) => s.differences.length) ||
    (reference && results.order.length !== 1)
  )
    process.exitCode = 1;
} finally {
  await db.$disconnect();
}
