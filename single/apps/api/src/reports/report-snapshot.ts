import { adjustedRows } from '../finance/order-financials.js';
import { billPayments, dueOnBill } from '../finance/bill-balance.js';
import { collectAggregateReport } from './report-aggregate.js';
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ReportSnapshot, ReportTable, ReportColumn, ReportPack } from '@hotelqr/contracts';
import { REPORT_PACKS } from '@hotelqr/contracts';
import { dateWindow, localToday } from './report-calendar.js';
const LIMIT = 20_000;
const completed = ['delivered', 'closed', 'partial_void'];
const voidItems = ['voided', 'cancelled', 'rejected', 'unavailable'];
const captured = [
  'captured',
  'refunded',
  'partially_refunded',
  'refund_initiating',
  'refund_pending',
  'refund_unknown',
];
const count = (v: number) => String(v);
const name = (value: Prisma.JsonValue) => {
  const obj = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return String(obj.en ?? Object.values(obj).find((v) => typeof v === 'string') ?? 'Unnamed');
};
const text = (key: string, label: string): ReportColumn => ({ key, label, type: 'text' });
const num = (key: string, label: string): ReportColumn => ({ key, label, type: 'number' });
const cash = (key: string, label: string): ReportColumn => ({
  key,
  label,
  type: 'minor',
  currencyKey: 'currency',
});
export interface SnapshotInput {
  propertyId: string;
  outletIds: string[];
  pack: ReportPack;
  title: string;
  localFrom: string;
  localTo: string;
  timeZone: string;
  revision: number;
  supersedesId?: string | null;
}
export async function collectReportSnapshot(
  db: Prisma.TransactionClient,
  input: SnapshotInput,
  now = new Date(),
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
    select: { id: true, nameI18n: true, leadTimeMinutes: true },
  });
  if (input.outletIds.some((id) => !outlets.some((o) => o.id === id)))
    throw new BadRequestException('Report outlet does not belong to this property');
  const outletNames = new Map(outlets.map((o) => [o.id, name(o.nameI18n)]));
  const scope = {
    propertyId: input.propertyId,
    ...(input.outletIds.length ? { outletId: { in: input.outletIds } } : {}),
  };
  const warnings: string[] = [];
  const tables: ReportTable[] = [];
  const summary: ReportSnapshot['summary'] = [];
  let rows = 0;
  function add(table: ReportTable) {
    rows += table.rows.length;
    if (table.rows.length > LIMIT || rows > 35_000)
      throw new BadRequestException(
        'This report exceeds 35,000 detail rows. Narrow the period or outlet scope. No truncated report was published.',
      );
    tables.push(table);
  }
  const when = { gte: start, lt: end };
  const businessDates = {
    gte: new Date(from + 'T00:00:00Z'),
    lt: new Date(new Date(to + 'T00:00:00Z').getTime() + 86_400_000),
  };
  if (end.getTime() - start.getTime() > 93 * 86400000)
    return collectAggregateReport(db, input, now);
  const needsOrders = !['access', 'reliability'].includes(input.pack);
  const matchingOrders = needsOrders
    ? await db.order.count({
        where: {
          ...scope,
          paymentMethod: { not: 'owner_internal' },
          isSynthetic: false,
          OR: [{ placedAt: when }, { deliveredAt: when }],
        },
      })
    : 0;
  if (matchingOrders > LIMIT) return collectAggregateReport(db, input, now);
  const orderRecords = needsOrders
    ? await db.order.findMany({
        where: {
          ...scope,
          paymentMethod: { not: 'owner_internal' },
          isSynthetic: false,
          OR: [{ placedAt: when }, { deliveredAt: when }],
        },
        select: {
          id: true,
          number: true,
          dailyNumber: true,
          outletId: true,
          status: true,
          placedAt: true,
          acceptedAt: true,
          readyAt: true,
          outAt: true,
          deliveredAt: true,
          totalMinor: true,
          taxMinor: true,
          serviceChargeMinor: true,
          currency: true,
          paymentMethod: true,
        },
        orderBy: [{ placedAt: 'asc' }, { id: 'asc' }],
        take: LIMIT + 1,
      })
    : [];
  if (orderRecords.length > LIMIT)
    throw new BadRequestException(
      'More than 20,000 orders match. Narrow the report period or outlet scope.',
    );
  const needItems = ['management', 'finance', 'payments', 'products'].includes(input.pack);
  const items = needItems
    ? await db.orderItem.findMany({
        where: { orderId: { in: orderRecords.map((o) => o.id) } },
        select: {
          id: true,
          orderId: true,
          menuItemSnapshot: true,
          quantity: true,
          linePriceMinor: true,
          status: true,
        },
        take: 35_001,
      })
    : [];
  if (items.length > 35_000) return collectAggregateReport(db, input, now);
  const grouped = new Map<string, typeof items>();
  for (const item of items) {
    if (['voided', 'cancelled', 'rejected', 'unavailable'].includes(item.status)) continue;
    const list = grouped.get(item.orderId) ?? [];
    list.push(item);
    grouped.set(item.orderId, list);
  }
  const orders = (await adjustedRows(db, orderRecords)).map((order) => ({
    ...order,
    items: grouped.get(order.id) ?? [],
  }));
  const delivered = orders.filter(
    (o) =>
      completed.includes(o.status) &&
      o.deliveredAt &&
      o.deliveredAt >= start &&
      o.deliveredAt < end,
  );
  const placed = orders.filter((o) => o.placedAt >= start && o.placedAt < end);
  const totals = new Map<
    string,
    {
      completed: bigint;
      captured: bigint;
      refundBalance: bigint;
      pendingRefund: bigint;
      expenses: bigint;
      cost: bigint;
      tax: bigint;
      service: bigint;
    }
  >();
  function total(currency: string) {
    let t = totals.get(currency);
    if (!t) {
      t = {
        completed: 0n,
        captured: 0n,
        refundBalance: 0n,
        pendingRefund: 0n,
        expenses: 0n,
        cost: 0n,
        tax: 0n,
        service: 0n,
      };
      totals.set(currency, t);
    }
    return t;
  }
  for (const o of delivered) {
    const t = total(o.currency);
    t.completed += BigInt(o.totalMinor);
    t.tax += BigInt(o.taxMinor);
    t.service += BigInt(o.serviceChargeMinor);
  }
  const definitions = [
    'All monetary fields ending in Minor are exact integer minor units. Currencies are never combined. No foreign-exchange conversion is applied.',
    'Completed service value uses deliveredAt in the local period and delivered/closed/partial_void states. Demand uses placedAt. Synthetic orders are excluded.',
    'Payment captures use capturedAt. Refund balances are the currently recorded balance of those captures, including separate pending-refund states; this is not refunds paid during the period or a PSP settlement statement.',
    'Expenses use incurred business date and approved status. Budgets retain their own full period. Cash closeout uses businessDate, including sessions crossing midnight.',
    'Statuses, stock balances and staff status describe the collection cutoff; historical status at period end cannot be reconstructed from current-state records.',
    'Recorded product cost uses the original order-item cost snapshot only when costCurrency matches order currency. Missing or unverified costs are not zero. This report is not a net-profit statement.',
    'This version freezes its cutoff and data. Late postings require an explicit corrected revision. Scheduled shifts are not attendance or payroll.',
  ];
  const financial = ['management', 'finance', 'payments'].includes(input.pack);
  if (financial) {
    const payments = await db.payment.findMany({
      where: {
        order: { ...scope, isSynthetic: false },
        OR: [{ capturedAt: when }, { createdAt: when }],
      },
      select: {
        id: true,
        method: true,
        provider: true,
        amountMinor: true,
        currency: true,
        status: true,
        capturedAt: true,
        refundedAmountMinor: true,
        order: { select: { number: true, dailyNumber: true, outletId: true } },
      },
      take: LIMIT + 1,
      orderBy: { createdAt: 'asc' },
    });
    if (payments.length > LIMIT)
      throw new BadRequestException('Too many payment rows; narrow the period.');
    if (
      payments.some(
        (p) =>
          ['refunded', 'partially_refunded'].includes(p.status) && p.refundedAmountMinor === null,
      )
    )
      warnings.push(
        'One or more refunded captures have no recorded refund amount. Refund totals are incomplete.',
      );
    for (const p of payments)
      if (
        p.capturedAt &&
        p.capturedAt >= start &&
        p.capturedAt < end &&
        captured.includes(p.status)
      ) {
        const t = total(p.currency);
        t.captured += BigInt(p.amountMinor);
        if (['refunded', 'partially_refunded'].includes(p.status))
          t.refundBalance += BigInt(p.refundedAmountMinor ?? 0);
        else if (p.status.startsWith('refund_'))
          t.pendingRefund += BigInt(p.refundedAmountMinor ?? 0);
      }
    if (
      payments.some((p) =>
        [
          'pending',
          'initiating',
          'unknown',
          'refund_pending',
          'refund_initiating',
          'refund_unknown',
        ].includes(p.status),
      )
    )
      warnings.push('Payment/refund reconciliation is incomplete at the collection cutoff.');
    const expenses = await db.expense.findMany({
      where: { ...scope, incurredOn: businessDates },
      select: {
        id: true,
        incurredOn: true,
        outletId: true,
        amountMinor: true,
        currency: true,
        status: true,
        paymentMethod: true,
        category: { select: { name: true } },
      },
      orderBy: { incurredOn: 'asc' },
      take: LIMIT + 1,
    });
    if (expenses.length > LIMIT)
      throw new BadRequestException('Too many expense rows; narrow the period.');
    for (const e of expenses)
      if (e.status === 'approved') total(e.currency).expenses += BigInt(e.amountMinor);
    if (expenses.some((e) => ['draft', 'submitted', 'pending'].includes(e.status)))
      warnings.push('Unapproved expenses are excluded from approved expense totals.');
    const days = await db.businessDay.findMany({
      where: { ...scope, businessDate: businessDates },
      select: {
        businessDate: true,
        outletId: true,
        currency: true,
        status: true,
        openingFloatMinor: true,
        expectedClosingCashMinor: true,
        countedClosingCashMinor: true,
        varianceMinor: true,
      },
      orderBy: { businessDate: 'asc' },
      take: LIMIT + 1,
    });
    if (days.length > LIMIT)
      throw new BadRequestException('Too many cash sessions; narrow the period.');
    if (days.some((d) => d.status !== 'closed'))
      warnings.push('One or more cash business days in this period remain open.');
    let missingCosts = 0;
    for (const o of delivered)
      for (const item of o.items) {
        if (voidItems.includes(item.status)) continue;
        const snap = item.menuItemSnapshot as Record<string, unknown>;
        if (
          Number.isSafeInteger(snap.costPriceMinor) &&
          Number(snap.costPriceMinor) >= 0 &&
          snap.costCurrency === o.currency
        )
          total(o.currency).cost += BigInt(Number(snap.costPriceMinor)) * BigInt(item.quantity);
        else missingCosts++;
      }
    if (missingCosts)
      warnings.push(
        `${missingCosts} completed order lines have missing or currency-unverified cost snapshots. Recorded cost is incomplete.`,
      );
    add({
      id: 'payments',
      title: 'Payment records',
      columns: [
        text('order', 'Order'),
        text('dailyNumber', 'Record ID:'),
        text('outlet', 'Outlet'),
        text('method', 'Method'),
        text('provider', 'Provider'),
        text('status', 'Status'),
        text('currency', 'Currency'),
        cash('amountMinor', 'Amount'),
        cash('refundBalanceMinor', 'Recorded refund balance'),
        text('capturedAt', 'Captured at'),
      ],
      rows: payments.map((p) => ({
        order: p.order.number,
        dailyNumber: p.order.dailyNumber ?? '',
        outlet: outletNames.get(p.order.outletId) ?? '',
        method: p.method,
        provider: p.provider,
        status: p.status,
        currency: p.currency,
        amountMinor: String(p.amountMinor),
        refundBalanceMinor: p.refundedAmountMinor === null ? null : String(p.refundedAmountMinor),
        capturedAt: p.capturedAt?.toISOString() ?? null,
      })),
    });
    add({
      id: 'expenses',
      title: 'Expenses by incurred business date',
      columns: [
        text('date', 'Business date'),
        text('outlet', 'Outlet'),
        text('category', 'Category'),
        text('status', 'Status'),
        text('currency', 'Currency'),
        cash('amountMinor', 'Amount'),
      ],
      rows: expenses.map((e) => ({
        date: e.incurredOn.toISOString().slice(0, 10),
        outlet: e.outletId ? (outletNames.get(e.outletId) ?? '') : 'Property-wide',
        category: e.category.name,
        status: e.status,
        currency: e.currency,
        amountMinor: String(e.amountMinor),
      })),
    });
    add({
      id: 'cash',
      title: 'Cash business days',
      columns: [
        text('date', 'Business date'),
        text('outlet', 'Outlet'),
        text('status', 'Status'),
        text('currency', 'Currency'),
        cash('openingMinor', 'Opening float'),
        cash('expectedMinor', 'Expected closing'),
        cash('countedMinor', 'Counted closing'),
        cash('varianceMinor', 'Variance'),
      ],
      rows: days.map((d) => ({
        date: d.businessDate.toISOString().slice(0, 10),
        outlet: outletNames.get(d.outletId) ?? '',
        status: d.status,
        currency: d.currency,
        openingMinor: String(d.openingFloatMinor),
        expectedMinor:
          d.expectedClosingCashMinor === null ? null : String(d.expectedClosingCashMinor),
        countedMinor: d.countedClosingCashMinor === null ? null : String(d.countedClosingCashMinor),
        varianceMinor: d.varianceMinor === null ? null : String(d.varianceMinor),
      })),
    });
    const tills = await db.tillShift.findMany({
      where: { businessDay: { ...scope, businessDate: businessDates } },
      include: { businessDay: { select: { currency: true, outletId: true, businessDate: true } } },
      orderBy: { openedAt: 'asc' },
      take: LIMIT + 1,
    });
    if (tills.length > LIMIT)
      throw new BadRequestException('Too many till shifts. Narrow the period.');
    add({
      id: 'cashier-shifts',
      title: 'Cashier shift reconciliation',
      columns: [
        text('date', 'Business date'),
        text('outlet', 'Outlet'),
        text('register', 'Till'),
        text('cashier', 'Cashier ID'),
        text('state', 'State'),
        text('currency', 'Currency'),
        cash('opening', 'Opening float'),
        cash('expected', 'Expected cash'),
        cash('counted', 'Counted cash'),
        cash('variance', 'Variance'),
      ],
      rows: tills.map((t) => ({
        date: t.businessDay.businessDate.toISOString().slice(0, 10),
        outlet: outletNames.get(t.businessDay.outletId) ?? '',
        register: t.registerName,
        cashier: t.cashierId,
        state: t.closedAt ? 'Closed' : 'Open',
        currency: t.businessDay.currency,
        opening: String(t.openingMinor),
        expected: t.expectedMinor === null ? null : String(t.expectedMinor),
        counted: t.countedMinor === null ? null : String(t.countedMinor),
        variance:
          t.countedMinor === null || t.expectedMinor === null
            ? null
            : String(t.countedMinor - t.expectedMinor),
      })),
    });
    const collections = await db.cashCollection.findMany({
      where: { shift: { businessDay: { ...scope, businessDate: businessDates } } },
      include: {
        order: { select: { number: true, dailyNumber: true, currency: true, outletId: true } },
        shift: { select: { registerName: true } },
      },
      orderBy: { collectedAt: 'asc' },
      take: LIMIT + 1,
    });
    if (collections.length > LIMIT)
      throw new BadRequestException('Too many cash collections. Narrow the period.');
    add({
      id: 'cash-collection',
      title: 'Cash collections by bill',
      columns: [
        text('date', 'Collected at'),
        text('outlet', 'Outlet'),
        text('register', 'Till'),
        text('order', 'Order'),
        text('dailyNumber', 'Record ID:'),
        text('collector', 'Collector ID'),
        text('currency', 'Currency'),
        cash('applied', 'Applied'),
        cash('received', 'Tendered'),
        cash('change', 'Change'),
      ],
      rows: collections.map((c) => ({
        date: c.collectedAt.toISOString(),
        outlet: outletNames.get(c.order.outletId) ?? '',
        register: c.shift.registerName,
        order: c.order.number,
        dailyNumber: c.order.dailyNumber ?? '',
        collector: c.collectorId,
        currency: c.order.currency,
        applied: String(c.amountMinor),
        received: String(c.tenderedMinor),
        change: String(c.tenderedMinor - c.amountMinor),
      })),
    });
    if (from === to) {
      const outstanding = await db.order.findMany({
        where: { ...scope, isSynthetic: false, trackCashCollection: true, placedAt: when },
        include: billPayments,
        take: LIMIT + 1,
        orderBy: { placedAt: 'asc' },
      });
      if (outstanding.length > LIMIT)
        throw new BadRequestException('Too many bills for this shift report. Select an outlet.');
      add({
        id: 'shift-bill-exceptions',
        title: 'Unresolved bills from the business date at report generation',
        columns: [
          text('number', 'Order'),
          text('dailyNumber', 'Record ID:'),
          text('outlet', 'Outlet'),
          text('service', 'Service status'),
          text('method', 'Original payment method'),
          text('currency', 'Currency'),
          cash('due', 'Outstanding'),
        ],
        rows: outstanding
          .filter(
            (o) =>
              dueOnBill(o) > 0 ||
              ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'].includes(o.status),
          )
          .map((o) => ({
            number: o.number,
            dailyNumber: o.dailyNumber ?? '',
            outlet: outletNames.get(o.outletId) ?? '',
            service: o.status,
            method: o.paymentMethod,
            currency: o.currency,
            due: String(dueOnBill(o)),
          })),
      });
      const unmatched = await db.settlementLine.findMany({
        where: { outletId: { in: outlets.map((o) => o.id) }, createdAt: when, paymentId: null },
        take: LIMIT + 1,
      });
      if (unmatched.length > LIMIT)
        throw new BadRequestException('Too many settlement exceptions. Select an outlet.');
      add({
        id: 'unmatched-deposits',
        title: 'Unmatched statement entries imported on the business date',
        columns: [
          text('outlet', 'Outlet'),
          text('batch', 'Batch'),
          text('reference', 'Reference'),
          text('provider', 'Processor'),
          text('currency', 'Currency'),
          cash('gross', 'Gross amount'),
        ],
        rows: unmatched.map((l) => ({
          outlet: outletNames.get(l.outletId) ?? '',
          batch: l.batch,
          reference: l.reference,
          provider: l.provider,
          currency: l.currency,
          gross: String(l.amountMinor),
        })),
      });
    }
    const budgets = await db.budget.findMany({
      where: {
        ...scope,
        periodStart: { lt: businessDates.lt },
        periodEnd: { gte: businessDates.gte },
      },
      take: 1001,
    });
    if (budgets.length > 1000) throw new BadRequestException('Too many overlapping budgets.');
    const budgetRows = [];
    for (const b of budgets) {
      const spent = await db.expense.aggregate({
        where: {
          propertyId: input.propertyId,
          ...(b.outletId ? { outletId: b.outletId } : {}),
          ...(b.categoryId ? { categoryId: b.categoryId } : {}),
          currency: b.currency,
          status: 'approved',
          incurredOn: { gte: b.periodStart, lte: b.periodEnd },
        },
        _sum: { amountMinor: true },
      });
      const amount = spent._sum.amountMinor ?? 0;
      if (!Number.isSafeInteger(amount)) throw Error('Inexact budget aggregate');
      budgetRows.push({
        name: b.name,
        from: b.periodStart.toISOString().slice(0, 10),
        to: b.periodEnd.toISOString().slice(0, 10),
        currency: b.currency,
        budgetMinor: String(b.amountMinor),
        spentMinor: String(amount),
        varianceMinor: String(BigInt(b.amountMinor) - BigInt(amount)),
      });
    }
    add({
      id: 'budgets',
      title: 'Budgets over their full defined periods',
      note: 'Overlapping budgets are independent and must not be added together.',
      columns: [
        text('name', 'Budget'),
        text('from', 'Start'),
        text('to', 'End'),
        text('currency', 'Currency'),
        cash('budgetMinor', 'Budget'),
        cash('spentMinor', 'Approved spend'),
        cash('varianceMinor', 'Remaining'),
      ],
      rows: budgetRows,
    });
  }
  if (['management', 'operations', 'products'].includes(input.pack)) {
    add({
      id: 'orders',
      title: 'Orders placed or completed in the period',
      columns: [
        text('number', 'Order'),
        text('dailyNumber', 'Record ID:'),
        text('outlet', 'Outlet'),
        text('status', 'Current status'),
        text('placedAt', 'Placed at'),
        text('deliveredAt', 'Delivered at'),
        text('currency', 'Currency'),
        cash('totalMinor', 'Order value'),
      ],
      rows: orders.map((o) => ({
        number: o.number,
        dailyNumber: o.dailyNumber ?? '',
        outlet: outletNames.get(o.outletId) ?? '',
        status: o.status,
        placedAt: o.placedAt.toISOString(),
        deliveredAt: o.deliveredAt?.toISOString() ?? null,
        currency: o.currency,
        totalMinor: String(o.totalMinor),
      })),
    });
    const outletRows = outlets.map((outlet) => {
      const set = placed.filter((o) => o.outletId === outlet.id);
      const finished = delivered.filter((o) => o.outletId === outlet.id);
      const timed = finished.filter((o) => o.readyAt && o.acceptedAt);
      const deliveredTimed = finished.filter((o) => o.outAt);
      return {
        outlet: outletNames.get(outlet.id)!,
        placed: set.length,
        completed: finished.length,
        cancelled: set.filter((o) => ['cancelled', 'voided', 'rejected'].includes(o.status)).length,
        averagePrepMinutes: timed.length
          ? Math.round(
              (timed.reduce(
                (a, o) => a + (o.readyAt!.getTime() - o.acceptedAt!.getTime()) / 60000,
                0,
              ) /
                timed.length) *
                10,
            ) / 10
          : null,
        averageDeliveryMinutes: deliveredTimed.length
          ? Math.round(
              (deliveredTimed.reduce(
                (a, o) => a + (o.deliveredAt!.getTime() - o.outAt!.getTime()) / 60000,
                0,
              ) /
                deliveredTimed.length) *
                10,
            ) / 10
          : null,
        onTime: finished.filter(
          (o) => o.deliveredAt!.getTime() - o.placedAt.getTime() <= outlet.leadTimeMinutes * 60_000,
        ).length,
      };
    });
    add({
      id: 'outlets',
      title: 'Outlet service performance',
      note: 'On-time service uses each outlet’s target recorded at collection, not a historical target snapshot.',
      columns: [
        text('outlet', 'Outlet'),
        num('placed', 'Placed'),
        num('completed', 'Completed'),
        num('cancelled', 'Cancelled/voided'),
        num('averagePrepMinutes', 'Mean preparation minutes'),
        num('averageDeliveryMinutes', 'Mean delivery minutes'),
        num('onTime', 'Within target'),
      ],
      rows: outletRows,
    });
    const requests = await db.serviceRequest.findMany({
      where: { ...scope, createdAt: when },
      select: { type: true, status: true, createdAt: true, completedAt: true, outletId: true },
      take: LIMIT + 1,
    });
    add({
      id: 'service_requests',
      title: 'Guest service requests',
      columns: [
        text('outlet', 'Outlet'),
        text('type', 'Request type'),
        text('status', 'Current status'),
        text('requestedAt', 'Requested at'),
        text('completedAt', 'Completed at'),
      ],
      rows: requests.map((r) => ({
        outlet: outletNames.get(r.outletId) ?? '',
        type: r.type,
        status: r.status,
        requestedAt: r.createdAt.toISOString(),
        completedAt: r.completedAt?.toISOString() ?? null,
      })),
    });
    summary.push(
      { label: 'Orders placed', value: count(placed.length) },
      { label: 'Orders completed', value: count(delivered.length) },
    );
  }
  if (input.pack === 'products') {
    const sold = new Map<string, Record<string, string | number | null>>();
    for (const order of delivered)
      for (const item of order.items) {
        if (voidItems.includes(item.status)) continue;
        const snap = item.menuItemSnapshot as Record<string, unknown>;
        const label =
          typeof snap.name === 'string'
            ? snap.name
            : typeof snap.nameI18n === 'object'
              ? name(snap.nameI18n as Prisma.JsonValue)
              : 'Product';
        const key = `${order.outletId}:${label}:${order.currency}`;
        const old = sold.get(key) ?? {
          product: label,
          outlet: outletNames.get(order.outletId) ?? '',
          currency: order.currency,
          quantity: 0,
          salesMinor: '0',
        };
        old.quantity = Number(old.quantity) + item.quantity;
        old.salesMinor = String(BigInt(String(old.salesMinor)) + BigInt(item.linePriceMinor));
        sold.set(key, old);
      }
    add({
      id: 'sales',
      title: 'Completed product lines',
      columns: [
        text('product', 'Product'),
        text('outlet', 'Outlet'),
        text('currency', 'Currency'),
        num('quantity', 'Quantity'),
        cash('salesMinor', 'Line value'),
      ],
      rows: [...sold.values()],
    });
    const locations = input.outletIds.length ? { locationKey: { in: input.outletIds } } : {};
    const balances = await db.stockBalance.findMany({
      where: { propertyId: input.propertyId, ...locations },
      select: {
        onHand: true,
        reserved: true,
        locationKey: true,
        updatedAt: true,
        menuItem: { select: { sku: true, baseNameI18n: true, stockUnit: true } },
      },
      take: LIMIT + 1,
    });
    add({
      id: 'stock',
      title: 'Tracked stock at collection',
      note: input.outletIds.length
        ? 'Shared property stock is excluded from an outlet-only report.'
        : 'Balances are current recorded quantities, not historical closing stock or inventory valuation.',
      columns: [
        text('sku', 'SKU'),
        text('product', 'Product'),
        text('location', 'Location'),
        text('unit', 'Unit'),
        num('onHand', 'On hand'),
        num('reserved', 'Reserved'),
        num('available', 'Available'),
        text('updatedAt', 'Last update'),
      ],
      rows: balances.map((b) => ({
        sku: b.menuItem.sku,
        product: name(b.menuItem.baseNameI18n),
        location: outletNames.get(b.locationKey) ?? b.locationKey,
        unit: b.menuItem.stockUnit,
        onHand: b.onHand,
        reserved: b.reserved,
        available: b.onHand - b.reserved,
        updatedAt: b.updatedAt.toISOString(),
      })),
    });
    const movements = await db.stockMovement.findMany({
      where: {
        propertyId: input.propertyId,
        createdAt: when,
        ...(input.outletIds.length ? { balance: { locationKey: { in: input.outletIds } } } : {}),
      },
      select: {
        kind: true,
        quantity: true,
        reservedDelta: true,
        createdAt: true,
        balance: { select: { locationKey: true, menuItem: { select: { sku: true } } } },
      },
      take: LIMIT + 1,
    });
    add({
      id: 'movements',
      title: 'Recorded stock movements',
      columns: [
        text('sku', 'SKU'),
        text('location', 'Location'),
        text('kind', 'Kind'),
        num('quantity', 'Quantity delta'),
        num('reservedDelta', 'Reserved delta'),
        text('at', 'Recorded at'),
      ],
      rows: movements.map((m) => ({
        sku: m.balance.menuItem.sku,
        location: outletNames.get(m.balance.locationKey) ?? m.balance.locationKey,
        kind: m.kind,
        quantity: m.quantity,
        reservedDelta: m.reservedDelta,
        at: m.createdAt.toISOString(),
      })),
    });
  }
  if (['management', 'payments', 'reliability'].includes(input.pack)) {
    const firs = await db.firsInvoiceRecord.findMany({
      where: { order: { ...scope, isSynthetic: false }, createdAt: when },
      select: {
        invoiceNumber: true,
        status: true,
        attempts: true,
        errorCode: true,
        order: { select: { number: true, dailyNumber: true, outletId: true } },
      },
      take: LIMIT + 1,
    });
    const pms = await db.pmsPosting.findMany({
      where: { order: { ...scope, isSynthetic: false }, createdAt: when },
      select: {
        amountMinor: true,
        status: true,
        attempts: true,
        pmsVendor: true,
        order: { select: { number: true, dailyNumber: true, currency: true, outletId: true } },
      },
      take: LIMIT + 1,
    });
    const printing = await db.printJob.findMany({
      where: { ...scope, order: { isSynthetic: false }, createdAt: when },
      select: {
        status: true,
        attempts: true,
        createdAt: true,
        printedAt: true,
        outletId: true,
        order: { select: { number: true, dailyNumber: true } },
      },
      take: LIMIT + 1,
    });
    add({
      id: 'invoicing',
      title: 'FIRS invoice processing',
      columns: [
        text('invoice', 'Invoice'),
        text('order', 'Order'),
        text('dailyNumber', 'Record ID:'),
        text('outlet', 'Outlet'),
        text('status', 'Current status'),
        num('attempts', 'Attempts'),
        text('code', 'Error code'),
      ],
      rows: firs.map((f) => ({
        invoice: f.invoiceNumber,
        order: f.order.number,
        dailyNumber: f.order.dailyNumber ?? '',
        outlet: outletNames.get(f.order.outletId) ?? '',
        status: f.status,
        attempts: f.attempts,
        code: f.errorCode,
      })),
    });
    add({
      id: 'pms',
      title: 'Room-charge postings',
      columns: [
        text('order', 'Order'),
        text('dailyNumber', 'Record ID:'),
        text('outlet', 'Outlet'),
        text('provider', 'PMS'),
        text('status', 'Current status'),
        text('currency', 'Currency'),
        cash('amountMinor', 'Amount'),
        num('attempts', 'Attempts'),
      ],
      rows: pms.map((r) => ({
        order: r.order.number,
        dailyNumber: r.order.dailyNumber ?? '',
        outlet: outletNames.get(r.order.outletId) ?? '',
        provider: r.pmsVendor,
        status: r.status,
        currency: r.order.currency,
        amountMinor: String(r.amountMinor),
        attempts: r.attempts,
      })),
    });
    add({
      id: 'printing',
      title: 'Kitchen print processing',
      columns: [
        text('order', 'Order'),
        text('dailyNumber', 'Record ID:'),
        text('outlet', 'Outlet'),
        text('status', 'Current status'),
        num('attempts', 'Attempts'),
        text('createdAt', 'Queued at'),
        text('printedAt', 'Printed at'),
      ],
      rows: printing.map((r) => ({
        order: r.order.number,
        dailyNumber: r.order.dailyNumber ?? '',
        outlet: outletNames.get(r.outletId) ?? '',
        status: r.status,
        attempts: r.attempts,
        createdAt: r.createdAt.toISOString(),
        printedAt: r.printedAt?.toISOString() ?? null,
      })),
    });
    if (
      firs.some((f) => !['accepted', 'cleared', 'reported', 'disabled'].includes(f.status)) ||
      pms.some((p) => !['posted', 'succeeded'].includes(p.status))
    )
      warnings.push('Invoice or PMS processing has unresolved records in this period.');
    summary.push(
      { label: 'Invoice records', value: count(firs.length) },
      { label: 'Print jobs', value: count(printing.length) },
    );
    if (input.pack === 'reliability')
      warnings.push(
        'This pack reports recorded processing states. Infrastructure uptime and host health require the deployment monitoring system.',
      );
  }
  if (input.pack === 'access') {
    if (input.outletIds.length)
      throw new BadRequestException('Staff/access reports require the complete property scope');
    const users = await db.user.findMany({
      where: {
        OR: [
          { propertyId: input.propertyId },
          { roleAssignments: { some: { propertyId: input.propertyId } } },
        ],
      },
      select: {
        id: true,
        name: true,
        status: true,
        department: true,
        jobTitle: true,
        createdAt: true,
        lastAuthenticatedAt: true,
        roleAssignments: {
          where: { propertyId: input.propertyId },
          select: { role: true, outletId: true },
        },
      },
      take: LIMIT + 1,
    });
    add({
      id: 'staff',
      title: 'Current staff status and assignments',
      columns: [
        text('name', 'Staff member'),
        text('status', 'Status'),
        text('department', 'Department'),
        text('title', 'Job title'),
        text('roles', 'Roles and outlets'),
        text('lastSignIn', 'Last sign-in'),
      ],
      rows: users.map((u) => ({
        name: u.name,
        status: u.status,
        department: u.department,
        title: u.jobTitle,
        roles: u.roleAssignments
          .map(
            (r) =>
              `${r.role} (${r.outletId ? (outletNames.get(r.outletId) ?? r.outletId) : 'property'})`,
          )
          .join('; '),
        lastSignIn: u.lastAuthenticatedAt?.toISOString() ?? null,
      })),
    });
    const shifts = await db.staffShift.findMany({
      where: { propertyId: input.propertyId, startsAt: when },
      select: {
        role: true,
        startsAt: true,
        endsAt: true,
        status: true,
        outletId: true,
        user: { select: { name: true } },
      },
      take: LIMIT + 1,
    });
    add({
      id: 'shifts',
      title: 'Scheduled shifts',
      note: 'Scheduled shifts are not attendance, hours worked or payroll.',
      columns: [
        text('staff', 'Staff member'),
        text('role', 'Role'),
        text('outlet', 'Outlet'),
        text('start', 'Scheduled start'),
        text('end', 'Scheduled end'),
        text('status', 'Status'),
      ],
      rows: shifts.map((s) => ({
        staff: s.user.name,
        role: s.role,
        outlet: s.outletId ? (outletNames.get(s.outletId) ?? '') : 'Property',
        start: s.startsAt.toISOString(),
        end: s.endsAt.toISOString(),
        status: s.status,
      })),
    });
    const audit = await db.auditLog.findMany({
      where: { propertyId: input.propertyId, createdAt: when },
      select: { action: true, actorType: true, targetType: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: LIMIT + 1,
    });
    add({
      id: 'audit',
      title: 'Accountable activity',
      note: 'Sensitive before/after payloads and credentials are excluded.',
      columns: [
        text('action', 'Action'),
        text('actorType', 'Actor type'),
        text('target', 'Record type'),
        text('at', 'Recorded at'),
      ],
      rows: audit.map((a) => ({
        action: a.action,
        actorType: a.actorType,
        target: a.targetType,
        at: a.createdAt.toISOString(),
      })),
    });
    summary.push(
      {
        label: 'Active staff at cutoff',
        value: count(users.filter((u) => u.status === 'active').length),
      },
      { label: 'Scheduled shifts', value: count(shifts.length) },
    );
  }
  if (financial && totals.size) {
    const currencyRows = [...totals]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, t]) => ({
        currency,
        completedMinor: String(t.completed),
        capturedMinor: String(t.captured),
        refundBalanceMinor: String(t.refundBalance),
        pendingRefundMinor: String(t.pendingRefund),
        approvedExpenseMinor: String(t.expenses),
        recordedCostMinor: String(t.cost),
        taxMinor: String(t.tax),
        serviceMinor: String(t.service),
      }));
    tables.unshift({
      id: 'financial_summary',
      title: 'Financial totals by currency',
      columns: [
        text('currency', 'Currency'),
        cash('completedMinor', 'Completed order value'),
        cash('capturedMinor', 'Captured payments'),
        cash('refundBalanceMinor', 'Recorded confirmed refund balance'),
        cash('pendingRefundMinor', 'Pending refund balance'),
        cash('approvedExpenseMinor', 'Approved expenses'),
        cash('recordedCostMinor', 'Recorded product cost'),
        cash('taxMinor', 'Included order tax'),
        cash('serviceMinor', 'Included service charges'),
      ],
      rows: currencyRows,
    });
    for (const row of currencyRows)
      summary.push(
        {
          label: 'Completed service value (minor units)',
          value: row.completedMinor,
          currency: row.currency,
        },
        {
          label: 'Captured payments (minor units)',
          value: row.capturedMinor,
          currency: row.currency,
        },
      );
  }
  if (to >= localToday(input.timeZone, now))
    warnings.push('The selected period has not fully closed in the report timezone.');
  if (input.outletIds.length)
    definitions.push(
      'Property-wide expenses, budgets and shared stock are excluded from outlet-only scopes.',
    );
  return {
    schemaVersion: 'report-v1',
    title: input.title || REPORT_PACKS.find((p) => p.id === input.pack)!.name,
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
    scope: { outletIds: input.outletIds, outletNames: outlets.map((o) => name(o.nameI18n)) },
    warnings,
    definitions,
    tables,
    summary,
  };
}
