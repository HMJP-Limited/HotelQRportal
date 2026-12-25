import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { type ReportSnapshot, type ReportColumn, type ReportTable } from '@hotelqr/contracts';
import { dateWindow, localToday } from './report-calendar.js';
import type { SnapshotInput } from './report-snapshot.js';
type Row = Record<string, string | number | null>;
const txt = (key: string, label: string): ReportColumn => ({ key, label, type: 'text' }),
  num = (key: string, label: string): ReportColumn => ({ key, label, type: 'number' }),
  cash = (key: string, label: string): ReportColumn => ({
    key,
    label,
    type: 'minor',
    currencyKey: 'currency',
  });
/** Database aggregation keeps high-volume annual packs bounded without sampling transactions. */
export async function collectAggregateReport(
  db: Prisma.TransactionClient,
  input: SnapshotInput,
  now: Date,
): Promise<ReportSnapshot> {
  const { start, end, from, to } = dateWindow(input.localFrom, input.localTo, input.timeZone);
  const property = await db.property.findUniqueOrThrow({
    where: { id: input.propertyId },
    select: { id: true, name: true, timeZone: true },
  });
  const outlets = await db.outlet.findMany({
    where: {
      propertyId: input.propertyId,
      ...(input.outletIds.length ? { id: { in: input.outletIds } } : {}),
    },
    select: { id: true, nameI18n: true },
  });
  const names = new Map(
    outlets.map((o) => [
      o.id,
      String(
        (o.nameI18n as Record<string, string>).en ?? Object.values(o.nameI18n ?? {})[0] ?? 'Outlet',
      ),
    ]),
  );
  const scope = Prisma.sql`o."propertyId"=${input.propertyId} AND o."isSynthetic"=false AND o."paymentMethod"<>'owner_internal' ${input.outletIds.length ? Prisma.sql`AND o."outletId" IN (${Prisma.join(input.outletIds)})` : Prisma.empty}`;
  const outletScope = input.outletIds.length
    ? Prisma.sql`AND "outletId" IN (${Prisma.join(input.outletIds)})`
    : Prisma.empty;
  const local = (column: Prisma.Sql) =>
    Prisma.sql`to_char(${column} AT TIME ZONE 'UTC' AT TIME ZONE ${input.timeZone},'YYYY-MM-DD')`;
  const tables: ReportTable[] = [];
  const summary: ReportSnapshot['summary'] = [];
  const warnings: string[] = [];
  const add = (id: string, title: string, columns: ReportColumn[], rows: Row[], note?: string) => {
    if (
      rows.length > 35_000 ||
      tables.reduce((sum, t) => sum + t.rows.length, 0) + rows.length > 35_000
    )
      throw new BadRequestException(
        'This report exceeds 35,000 aggregate rows. Select fewer outlets or a narrower period.',
      );
    tables.push({ id, title, columns, rows, note });
  };
  const query = (sql: Prisma.Sql) => db.$queryRaw<Row[]>(sql);
  const operation = ['management', 'operations'].includes(input.pack),
    financial = ['management', 'finance', 'payments'].includes(input.pack);
  const demand = await query(
    Prisma.sql`SELECT ${local(Prisma.sql`o."placedAt"`)} AS day,o."outletId" AS outlet,o.currency,o.status,count(*)::int AS orders,sum(o."totalMinor")::text AS "totalMinor" FROM active_orders o WHERE ${scope} AND o."placedAt">=${start} AND o."placedAt"<${end} GROUP BY day,o."outletId",o.currency,o.status ORDER BY day,o."outletId",o.currency,o.status`,
  );
  const completed = await query(
    Prisma.sql`SELECT ${local(Prisma.sql`o."deliveredAt"`)} AS day,o."outletId" AS outlet,o.currency,count(*)::int AS orders,sum(o."totalMinor")::text AS "totalMinor",sum(o."taxMinor")::text AS "taxMinor",sum(o."serviceChargeMinor")::text AS "serviceMinor",round(avg(extract(epoch from (o."deliveredAt"-o."placedAt"))/60)::numeric,2)::text AS "meanMinutes" FROM active_orders o WHERE ${scope} AND o.status IN ('delivered','closed','partial_void') AND o."deliveredAt">=${start} AND o."deliveredAt"<${end} GROUP BY day,o."outletId",o.currency ORDER BY day,o."outletId",o.currency`,
  );
  const label = (rows: Row[]) =>
    rows.map((r) => ({
      ...r,
      outlet: names.get(String(r.outlet)) ?? String(r.outlet ?? 'Property'),
    }));
  if (operation) {
    add(
      'daily_demand',
      'Daily order demand',
      [
        txt('day', 'Local day'),
        txt('outlet', 'Outlet'),
        txt('currency', 'Currency'),
        txt('status', 'Status at cutoff'),
        num('orders', 'Orders'),
        cash('totalMinor', 'Order value'),
      ],
      label(demand),
    );
    add(
      'daily_service',
      'Completed service by day',
      [
        txt('day', 'Local day'),
        txt('outlet', 'Outlet'),
        txt('currency', 'Currency'),
        num('orders', 'Completed orders'),
        cash('totalMinor', 'Completed service value'),
        txt('meanMinutes', 'Mean order-to-delivery minutes'),
      ],
      label(completed),
    );
    const requests = await query(
      Prisma.sql`SELECT ${local(Prisma.sql`"createdAt"`)} AS day,"outletId" AS outlet,type,status,count(*)::int AS requests FROM service_requests WHERE "propertyId"=${input.propertyId} ${outletScope} AND "createdAt">=${start} AND "createdAt"<${end} GROUP BY day,"outletId",type,status ORDER BY day`,
    );
    add(
      'request_totals',
      'Guest request totals',
      [
        txt('day', 'Local day'),
        txt('outlet', 'Outlet'),
        txt('type', 'Request type'),
        txt('status', 'Status at cutoff'),
        num('requests', 'Requests'),
      ],
      label(requests),
    );
    summary.push(
      { label: 'Orders placed', value: String(demand.reduce((n, r) => n + Number(r.orders), 0)) },
      {
        label: 'Orders completed',
        value: String(completed.reduce((n, r) => n + Number(r.orders), 0)),
      },
    );
  }
  if (financial) {
    const payments = await query(
      Prisma.sql`SELECT ${local(Prisma.sql`p."capturedAt"`)} AS day,o."outletId" AS outlet,p.currency,p.status,count(*)::int AS payments,sum(p."amountMinor")::text AS "amountMinor",sum(coalesce(p."refundedAmountMinor",0))::text AS "refundMinor",count(*) FILTER(WHERE p.status IN ('refunded','partially_refunded') AND p."refundedAmountMinor" IS NULL)::int AS "missingRefunds" FROM payments p JOIN active_orders o ON o.id=p."orderId" WHERE ${scope} AND p."capturedAt">=${start} AND p."capturedAt"<${end} GROUP BY day,o."outletId",p.currency,p.status ORDER BY day`,
    );
    const expenses = await query(
      Prisma.sql`SELECT to_char("incurredOn",'YYYY-MM-DD') AS day,"outletId" AS outlet,currency,status,count(*)::int AS expenses,sum("amountMinor")::text AS "amountMinor" FROM expenses WHERE "propertyId"=${input.propertyId} ${outletScope} AND "incurredOn">=${new Date(from + 'T00:00Z')} AND "incurredOn"<${new Date(new Date(to + 'T00:00Z').getTime() + 86400000)} GROUP BY day,"outletId",currency,status ORDER BY day`,
    );
    add(
      'completed_value',
      'Completed service value by day',
      [
        txt('day', 'Local day'),
        txt('outlet', 'Outlet'),
        txt('currency', 'Currency'),
        num('orders', 'Completed orders'),
        cash('totalMinor', 'Service value'),
        cash('taxMinor', 'Recorded tax'),
        cash('serviceMinor', 'Recorded service charge'),
      ],
      label(completed),
    );
    add(
      'payment_totals',
      'Capture cohorts by day and current state',
      [
        txt('day', 'Capture day'),
        txt('outlet', 'Outlet'),
        txt('currency', 'Currency'),
        txt('status', 'Status at cutoff'),
        num('payments', 'Payments'),
        cash('amountMinor', 'Recorded amount'),
        cash('refundMinor', 'Current refund balance'),
        num('missingRefunds', 'Missing refund amounts'),
      ],
      label(payments),
      'Refund balance belongs to captures in this period. It is not refunds paid during the period or a settlement statement.',
    );
    add(
      'expense_totals',
      'Expenses by business date and approval state',
      [
        txt('day', 'Business date'),
        txt('outlet', 'Outlet'),
        txt('currency', 'Currency'),
        txt('status', 'Status at cutoff'),
        num('expenses', 'Expenses'),
        cash('amountMinor', 'Recorded amount'),
      ],
      label(expenses),
    );
    const dates = {
      gte: new Date(from + 'T00:00Z'),
      lt: new Date(new Date(to + 'T00:00Z').getTime() + 86400000),
    };
    const days = await db.businessDay.groupBy({
      by: ['outletId', 'currency', 'status'],
      where: {
        propertyId: input.propertyId,
        ...(input.outletIds.length ? { outletId: { in: input.outletIds } } : {}),
        businessDate: dates,
      },
      _count: true,
      _sum: {
        openingFloatMinor: true,
        expectedClosingCashMinor: true,
        countedClosingCashMinor: true,
        varianceMinor: true,
      },
    });
    add(
      'cash_closeout',
      'Business-day cash closeout totals',
      [
        txt('outlet', 'Outlet'),
        txt('currency', 'Currency'),
        txt('status', 'Status at cutoff'),
        num('days', 'Business days'),
        cash('expectedMinor', 'Expected closing cash'),
        cash('countedMinor', 'Counted closing cash'),
        cash('varianceMinor', 'Recorded variance'),
      ],
      days.map((d) => ({
        outlet: names.get(d.outletId) ?? d.outletId,
        currency: d.currency,
        status: d.status,
        days: d._count,
        expectedMinor:
          d._sum.expectedClosingCashMinor === null ? null : String(d._sum.expectedClosingCashMinor),
        countedMinor:
          d._sum.countedClosingCashMinor === null ? null : String(d._sum.countedClosingCashMinor),
        varianceMinor: d._sum.varianceMinor === null ? null : String(d._sum.varianceMinor),
      })),
    );
    if (days.some((d) => d.status !== 'closed'))
      warnings.push('One or more business days remain open.');
    if (payments.some((p) => Number(p.missingRefunds) > 0))
      warnings.push('One or more refund amounts are missing.');
    for (const currency of new Set(
      [...completed, ...payments, ...expenses].map((r) => String(r.currency)),
    )) {
      const sum = (rows: Row[], key: string, match: (r: Row) => boolean = () => true) =>
        rows
          .filter((r) => r.currency === currency && match(r))
          .reduce((n, r) => n + BigInt(String(r[key] ?? 0)), 0n)
          .toString();
      summary.push(
        {
          label: 'Completed service value (minor units)',
          currency,
          value: sum(completed, 'totalMinor'),
        },
        {
          label: 'Captured payments (minor units)',
          currency,
          value: sum(payments, 'amountMinor', (r) =>
            [
              'captured',
              'refunded',
              'partially_refunded',
              'refund_initiating',
              'refund_pending',
              'refund_unknown',
            ].includes(String(r.status)),
          ),
        },
        {
          label: 'Approved expenses (minor units)',
          currency,
          value: sum(expenses, 'amountMinor', (r) => r.status === 'approved'),
        },
      );
    }
    const budgets = await query(
      Prisma.sql`SELECT b.name,to_char(b."periodStart",'YYYY-MM-DD') AS "periodStart",to_char(b."periodEnd",'YYYY-MM-DD') AS "periodEnd",b.currency,b."amountMinor"::text AS "budgetMinor",coalesce((SELECT sum(e."amountMinor") FROM expenses e WHERE e."propertyId"=b."propertyId" AND e.currency=b.currency AND e.status='approved' AND e."incurredOn">=b."periodStart" AND e."incurredOn"<=b."periodEnd" AND (b."outletId" IS NULL OR e."outletId"=b."outletId") AND (b."categoryId" IS NULL OR e."categoryId"=b."categoryId")),0)::text AS "spentMinor" FROM budgets b WHERE b."propertyId"=${input.propertyId} ${input.outletIds.length ? Prisma.sql`AND b."outletId" IN (${Prisma.join(input.outletIds)})` : Prisma.empty} AND b."periodStart"<=${new Date(to + 'T00:00Z')} AND b."periodEnd">=${new Date(from + 'T00:00Z')} ORDER BY b."periodStart",b.name LIMIT 35001`,
    );
    add(
      'budget_totals',
      'Full-period budgets and approved spending',
      [
        txt('name', 'Budget'),
        txt('periodStart', 'Budget starts'),
        txt('periodEnd', 'Budget ends'),
        txt('currency', 'Currency'),
        cash('budgetMinor', 'Budget amount'),
        cash('spentMinor', 'Approved spending'),
      ],
      budgets,
      'Budget spending uses its own full period and scope. Overlapping budgets must not be added together.',
    );
    const movements = await query(
      Prisma.sql`SELECT d."outletId" AS outlet,d.currency,m.type,count(*)::int AS movements,sum(m."signedAmountMinor")::text AS "amountMinor" FROM cash_movements m JOIN business_days d ON d.id=m."businessDayId" WHERE d."propertyId"=${input.propertyId} ${input.outletIds.length ? Prisma.sql`AND d."outletId" IN (${Prisma.join(input.outletIds)})` : Prisma.empty} AND d."businessDate">=${new Date(from + 'T00:00Z')} AND d."businessDate"<${new Date(new Date(to + 'T00:00Z').getTime() + 86400000)} GROUP BY d."outletId",d.currency,m.type ORDER BY d."outletId",d.currency,m.type`,
    );
    add(
      'cash_movements',
      'Cash movements by business-date scope',
      [
        txt('outlet', 'Outlet'),
        txt('currency', 'Currency'),
        txt('type', 'Movement type'),
        num('movements', 'Movements'),
        cash('amountMinor', 'Signed cash movement'),
      ],
      label(movements),
    );
    warnings.push(
      'Financial closeout and reconciliation must be reviewed. This aggregate version is preliminary; it is not a PSP settlement statement or an accounting profit statement.',
    );
  }
  if (input.pack === 'products' || financial) {
    const products = await query(
      Prisma.sql`SELECT coalesce(i."menuItemSnapshot"->>'name',i."menuItemSnapshot"->'nameI18n'->>'en','Unnamed product') AS product,o.currency,sum(i.quantity)::text AS units,sum(i."linePriceMinor")::text AS "salesMinor",sum(CASE WHEN i."menuItemSnapshot"->>'costCurrency'=o.currency AND i."menuItemSnapshot"->>'costPriceMinor' ~ '^[0-9]+$' THEN (i."menuItemSnapshot"->>'costPriceMinor')::numeric*i.quantity ELSE 0 END)::text AS "costMinor",count(*) FILTER(WHERE i."menuItemSnapshot"->>'costCurrency' IS DISTINCT FROM o.currency OR coalesce(i."menuItemSnapshot"->>'costPriceMinor','') !~ '^[0-9]+$')::int AS "missingCostLines" FROM order_items i JOIN active_orders o ON o.id=i."orderId" WHERE ${scope} AND o.status IN ('delivered','closed','partial_void') AND i.status NOT IN ('voided','cancelled','rejected','unavailable') AND o."deliveredAt">=${start} AND o."deliveredAt"<${end} GROUP BY product,o.currency ORDER BY product,o.currency LIMIT 35001`,
    );
    add(
      'product_totals',
      'Completed product sales and recorded cost',
      [
        txt('product', 'Product'),
        txt('currency', 'Currency'),
        txt('units', 'Units'),
        cash('salesMinor', 'Line value'),
        cash('costMinor', 'Recorded cost'),
        num('missingCostLines', 'Lines missing cost'),
      ],
      products,
    );
    if (products.some((p) => Number(p.missingCostLines) > 0))
      warnings.push('Recorded product cost is incomplete. Missing costs are not zero.');
  }
  if (input.pack === 'products') {
    const balances = await db.stockBalance.findMany({
      where: {
        propertyId: input.propertyId,
        ...(input.outletIds.length ? { locationKey: { in: input.outletIds } } : {}),
      },
      select: {
        onHand: true,
        reserved: true,
        locationKey: true,
        menuItem: { select: { sku: true } },
      },
      take: 35001,
    });
    add(
      'stock_balances',
      'Stock balances at collection cutoff',
      [
        txt('sku', 'SKU'),
        txt('outlet', 'Stock location'),
        num('onHand', 'On hand'),
        num('reserved', 'Reserved'),
      ],
      balances.map((b) => ({
        sku: b.menuItem.sku,
        outlet: names.get(b.locationKey) ?? b.locationKey,
        onHand: b.onHand,
        reserved: b.reserved,
      })),
    );
  }
  if (input.pack === 'products') {
    const movements = await query(
      Prisma.sql`SELECT b."locationKey" AS outlet,m.kind,sum(m.quantity)::text AS quantity,sum(m."reservedDelta")::text AS "reservedDelta",count(*)::int AS movements FROM stock_movements m JOIN stock_balances b ON b.id=m."balanceId" WHERE m."propertyId"=${input.propertyId} ${input.outletIds.length ? Prisma.sql`AND b."locationKey" IN (${Prisma.join(input.outletIds)})` : Prisma.empty} AND m."createdAt">=${start} AND m."createdAt"<${end} GROUP BY b."locationKey",m.kind ORDER BY b."locationKey",m.kind`,
    );
    add(
      'stock_movements',
      'Recorded stock movement totals',
      [
        txt('outlet', 'Stock location'),
        txt('kind', 'Movement kind'),
        txt('quantity', 'Quantity delta'),
        txt('reservedDelta', 'Reserved delta'),
        num('movements', 'Movements'),
      ],
      label(movements),
    );
  }
  if (['management', 'payments', 'reliability'].includes(input.pack)) {
    for (const [table, id, title] of [
      ['pms_postings', 'pms_totals', 'PMS posting states'],
      ['firs_invoice_records', 'invoice_totals', 'FIRS invoice states'],
    ] as const) {
      const records = await query(
        Prisma.sql`SELECT ${local(Prisma.sql`p."createdAt"`)} AS day,p.status,count(*)::int AS records FROM ${Prisma.raw(table)} p JOIN active_orders o ON o.id=p."orderId" WHERE ${scope} AND p."createdAt">=${start} AND p."createdAt"<${end} GROUP BY day,p.status ORDER BY day,p.status`,
      );
      add(
        id,
        title,
        [txt('day', 'Created day'), txt('status', 'Status at cutoff'), num('records', 'Records')],
        records,
      );
      if (
        records.some(
          (r) => !['accepted', 'cleared', 'reported', 'posted'].includes(String(r.status)),
        )
      )
        warnings.push(`${title} include unresolved records.`);
    }
    const prints = await db.printJob.groupBy({
      by: ['status'],
      where: {
        propertyId: input.propertyId,
        ...(input.outletIds.length ? { outletId: { in: input.outletIds } } : {}),
        createdAt: { gte: start, lt: end },
      },
      _count: true,
    });
    add(
      'print_totals',
      'Print-job states',
      [txt('status', 'Status at cutoff'), num('jobs', 'Jobs')],
      prints.map((p) => ({ status: p.status, jobs: p._count })),
    );
  }
  if (input.pack === 'access') {
    const users = await db.user.groupBy({
      by: ['status'],
      where: {
        OR: [
          { propertyId: input.propertyId },
          { roleAssignments: { some: { propertyId: input.propertyId } } },
        ],
      },
      _count: true,
    });
    add(
      'staff_status',
      'Staff account status at cutoff',
      [txt('status', 'Account status'), num('accounts', 'Accounts')],
      users.map((u) => ({ status: u.status, accounts: u._count })),
    );
    const roles = await db.roleAssignment.groupBy({
      by: ['role', 'outletId'],
      where: { propertyId: input.propertyId },
      _count: true,
    });
    add(
      'access_groups',
      'Current access assignments',
      [
        txt('role', 'Access group'),
        txt('outlet', 'Outlet scope'),
        num('assignments', 'Assignments'),
      ],
      roles.map((r) => ({
        role: r.role,
        outlet: r.outletId ? (names.get(r.outletId) ?? r.outletId) : 'Property-wide',
        assignments: r._count,
      })),
    );
    const shifts = await db.staffShift.groupBy({
      by: ['role', 'status'],
      where: { propertyId: input.propertyId, startsAt: { gte: start, lt: end } },
      _count: true,
    });
    add(
      'shift_totals',
      'Scheduled shift totals',
      [txt('role', 'Role'), txt('status', 'Status'), num('shifts', 'Shifts')],
      shifts.map((r) => ({ role: r.role, status: r.status, shifts: r._count })),
      'Scheduled shifts are not attendance, hours worked or payroll.',
    );
    const audit = await query(
      Prisma.sql`SELECT ${local(Prisma.sql`"createdAt"`)} AS day,action,"actorType",count(*)::int AS events FROM audit_logs WHERE "propertyId"=${input.propertyId} AND "createdAt">=${start} AND "createdAt"<${end} GROUP BY day,action,"actorType" ORDER BY day,action LIMIT 35001`,
    );
    add(
      'audit_totals',
      'Accountable events by local day',
      [
        txt('day', 'Local day'),
        txt('action', 'Action'),
        txt('actorType', 'Actor type'),
        num('events', 'Events'),
      ],
      audit,
      'Sensitive before/after payloads, personal identifiers and credentials are excluded.',
    );
  }
  if (input.pack === 'reliability') {
    const deliveries = await db.reportDelivery.groupBy({
      by: ['channel', 'status'],
      where: { propertyId: input.propertyId, createdAt: { gte: start, lt: end } },
      _count: true,
    });
    add(
      'report_deliveries',
      'Report delivery outcomes',
      [txt('channel', 'Channel'), txt('status', 'Status'), num('deliveries', 'Deliveries')],
      deliveries.map((d) => ({ channel: d.channel, status: d.status, deliveries: d._count })),
      'SMTP accepted is distinct from confirmed email delivery.',
    );
    const runs = await db.reportRun.groupBy({
      by: ['status'],
      where: { propertyId: input.propertyId, createdAt: { gte: start, lt: end } },
      _count: true,
    });
    add(
      'report_generation',
      'Report generation outcomes',
      [txt('status', 'Status'), num('reports', 'Reports')],
      runs.map((r) => ({ status: r.status, reports: r._count })),
    );
  }
  if (input.localTo >= localToday(input.timeZone, now))
    warnings.push('This report includes the current, incomplete local period.');
  return {
    schemaVersion: 'report-v1',
    title: input.title,
    pack: input.pack,
    property,
    period: {
      from,
      to,
      start: start.toISOString(),
      endExclusive: end.toISOString(),
      timeZone: input.timeZone,
    },
    generatedAt: now.toISOString(),
    revision: input.revision,
    quality: warnings.length ? 'preliminary' : input.supersedesId ? 'corrected' : 'final',
    scope: { outletIds: input.outletIds, outletNames: [...names.values()] },
    warnings: [...new Set(warnings)],
    definitions: [
      'High-volume aggregate mode: every matching transaction contributes to these totals. Individual transaction rows are not included; generate a narrower period for transaction detail. No sample or top-N truncation is used.',
      'Amounts ending in Minor are exact integer minor units; currencies are never combined.',
      'Demand uses placedAt. Completed service and product value use deliveredAt and delivered/closed/partial_void states. Synthetic orders are excluded.',
      'Capture cohorts use capturedAt; expenses and cash closeout use business dates. Status, stock and refund balances are current at the collection cutoff, not reconstructed historical states.',
      'Recorded cost requires a currency-matched original item snapshot. Missing costs are not zero. Budgets retain their full native period; transaction-level reconciliation remains available through narrower detailed reports.',
      'Each version is an immutable snapshot; late postings require a corrected version.',
    ],
    tables,
    summary,
  };
}
