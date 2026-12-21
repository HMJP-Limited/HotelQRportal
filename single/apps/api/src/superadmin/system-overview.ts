import type { Prisma } from '@prisma/client';
import type { OverviewPeriod, SystemOverview } from '@hotelqr/contracts';

export const ACTIVE = ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'];
export const COMPLETED = ['delivered', 'completed', 'completed_with_comp'];
const DAY = 86_400_000;
type Property = {
  id: string;
  name: string;
  baseCurrency: string;
  locale: string;
  _count: { rooms: number };
  outlets: Array<{
    id: string;
    nameI18n: Prisma.JsonValue;
    type: string;
    status: string;
    isAcceptingOrders: boolean;
    leadTimeMinutes: number;
    _count: { tables: number };
  }>;
};

/** Refuse an inexact financial aggregate instead of silently rounding it. */
export function money(value: number | null): string {
  const amount = value ?? 0;
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw new Error('Overview financial aggregate exceeds its supported range');
  return String(amount);
}

export async function collectSystemOverview(
  db: Prisma.TransactionClient,
  properties: Property[],
  period: OverviewPeriod,
  now: Date,
): Promise<SystemOverview> {
  const ids = properties.map((p) => p.id);
  const scope = { propertyId: { in: ids } };
  const order = { ...scope, isSynthetic: false };
  const linked = { order };
  const from = new Date(now.getTime() - DAY * (period === '30d' ? 30 : period === '7d' ? 7 : 1));
  const currentFrom = new Date(now.getTime() - DAY);
  const window = { gte: from, lte: now };
  const current = { ...order, status: { in: ACTIVE }, placedAt: { gte: currentFrom, lte: now } };
  const older = { ...order, status: { in: ACTIVE }, placedAt: { lt: currentFrom } };
  const outletList = properties.flatMap((p) => p.outlets);
  const risk = outletList.map((o) => ({
    outletId: o.id,
    placedAt: { lte: new Date(now.getTime() - Math.max(60_000, o.leadTimeMinutes * 60_000) * 0.8) },
  }));
  const staff = { roleAssignments: { some: scope } };
  const stock = { ...scope, menuItem: { isActive: true, stockTracked: true } };
  const pendingStates = ['pending', 'processing', 'retrying', 'transmitted', 'printing'];
  const failedStates = ['failed', 'blocked', 'dead_letter', 'dlq'];
  const buckets = period === '24h' ? 8 : period === '7d' ? 7 : 10;
  const bucketMs = (now.getTime() - from.getTime()) / buckets;
  const trendPromise = Promise.all(
    Array.from({ length: buckets }, async (_, i) => {
      const start = new Date(from.getTime() + i * bucketMs);
      const end = new Date(from.getTime() + (i + 1) * bucketMs);
      const count = await db.order.count({
        where: {
          ...order,
          placedAt: { gte: start, ...(i === buckets - 1 ? { lte: end } : { lt: end }) },
        },
      });
      return { from: start.toISOString(), to: end.toISOString(), count };
    }),
  );
  const [
    placed,
    completed,
    currentRows,
    olderRows,
    cancelled,
    atRisk,
    captures,
    expenses,
    pendingPayments,
    failedPayments,
    cashDays,
    expenseApprovals,
    people,
    signedIn,
    shifts,
    mfa,
    sso,
    requests,
    completedRequests,
    tracked,
    locations,
    emptyStock,
    review,
    qr,
    sessions,
    newSessions,
    activeProducts,
    menus,
    unavailableMenus,
    printing,
    invoices,
    roomCharges,
    webhooks,
    integrations,
    firs,
    trend,
  ] = await Promise.all([
    db.order.groupBy({
      by: ['outletId', 'status'],
      where: { ...order, placedAt: window },
      _count: { _all: true },
    }),
    db.order.groupBy({
      by: ['outletId', 'currency'],
      where: {
        ...order,
        paymentMethod: { not: 'owner_internal' },
        status: { in: COMPLETED },
        deliveredAt: window,
      },
      _sum: { totalMinor: true },
      _count: { _all: true },
    }),
    db.order.groupBy({ by: ['outletId', 'status'], where: current, _count: { _all: true } }),
    db.order.groupBy({ by: ['outletId', 'status'], where: older, _count: { _all: true } }),
    db.order.count({ where: { ...order, status: 'cancelled', cancelledAt: window } }),
    db.order.count({ where: { ...current, OR: risk } }),
    // Captures are gross receipts before refunds; never label this net revenue.
    db.payment.groupBy({
      by: ['currency'],
      where: {
        ...linked,
        capturedAt: window,
        status: {
          in: [
            'captured',
            'refunded',
            'partially_refunded',
            'refund_initiating',
            'refund_pending',
            'refund_unknown',
          ],
        },
      },
      _sum: { amountMinor: true },
    }),
    db.expense.groupBy({
      by: ['currency'],
      where: {
        ...scope,
        status: 'approved',
        incurredOn: {
          gte: new Date(from.toISOString().slice(0, 10)),
          lte: new Date(now.toISOString().slice(0, 10)),
        },
      },
      _sum: { amountMinor: true },
    }),
    db.payment.count({
      where: { ...linked, status: { in: ['pending', 'initializing', 'authorised'] } },
    }),
    db.payment.count({ where: { ...linked, status: 'failed', updatedAt: window } }),
    db.businessDay.count({ where: { ...scope, status: 'open' } }),
    db.expense.count({ where: { ...scope, status: 'submitted' } }),
    db.user.groupBy({ by: ['status'], where: staff, _count: { _all: true } }),
    db.user.count({
      where: { ...staff, status: 'active', lastAuthenticatedAt: { gte: currentFrom, lte: now } },
    }),
    db.staffShift.groupBy({
      by: ['userId'],
      where: {
        ...scope,
        status: 'scheduled',
        startsAt: { lte: now },
        endsAt: { gt: now },
        user: { status: 'active', ...staff },
      },
    }),
    db.user.count({ where: { ...staff, status: 'active', mfaSecret: { not: null } } }),
    db.staffAccessConfig.findMany({ where: scope, select: { propertyId: true, ssoEnabled: true } }),
    db.serviceRequest.groupBy({
      by: ['status'],
      where: { ...scope, status: { in: ['open', 'claimed'] } },
      _count: { _all: true },
    }),
    db.serviceRequest.count({ where: { ...scope, status: 'completed', completedAt: window } }),
    db.menuItem.count({ where: { ...scope, isActive: true, stockTracked: true } }),
    db.stockBalance.count({ where: stock }),
    db.stockBalance.count({
      where: { ...stock, onHand: { lte: db.stockBalance.fields.reserved } },
    }),
    db.menuItem.count({ where: { ...scope, isActive: true, reviewRequired: true } }),
    db.qrToken.count({ where: { outlet: scope, status: 'active', revokedAt: null } }),
    db.guestSession.count({
      where: {
        outlet: scope,
        lastSeenAt: { gte: new Date(now.getTime() - 15 * 60_000), lte: now },
      },
    }),
    db.guestSession.count({ where: { outlet: scope, createdAt: window } }),
    db.menuItem.count({ where: { ...scope, isActive: true } }),
    db.outletMenuItem.count({
      where: {
        outlet: { ...scope, status: 'active' },
        menuItem: { isActive: true },
        isAvailable: true,
      },
    }),
    db.outletMenuItem.count({
      where: {
        outlet: { ...scope, status: 'active' },
        menuItem: { isActive: true },
        isAvailable: false,
      },
    }),
    db.printJob.groupBy({
      by: ['status'],
      where: { ...scope, ...linked, status: { in: [...pendingStates, ...failedStates] } },
      _count: { _all: true },
    }),
    db.firsInvoiceRecord.groupBy({
      by: ['status'],
      where: { ...linked, status: { in: [...pendingStates, ...failedStates] } },
      _count: { _all: true },
    }),
    db.pmsPosting.groupBy({
      by: ['status'],
      where: { ...linked, status: { in: [...pendingStates, ...failedStates] } },
      _count: { _all: true },
    }),
    db.webhookDelivery.groupBy({
      by: ['status'],
      where: {
        event: scope,
        subscription: scope,
        status: { in: [...pendingStates, ...failedStates] },
      },
      _count: { _all: true },
    }),
    db.propertyIntegrationConfig.findMany({
      where: scope,
      select: { propertyId: true, pspProvider: true, pmsProvider: true, printerProvider: true },
    }),
    db.firsProviderConfig.findMany({ where: scope, select: { propertyId: true, mode: true } }),
    trendPromise,
  ]);
  type Group = { status: string; _count: { _all: number } };
  const sum = (rows: Array<{ _count: { _all: number } }>) =>
    rows.reduce((n, r) => n + r._count._all, 0);
  const statusCount = (rows: Group[], status: string) =>
    sum(rows.filter((r) => r.status === status));
  const queue = (rows: Group[]) => ({
    pending: sum(rows.filter((r) => pendingStates.includes(r.status))),
    failed: sum(rows.filter((r) => failedStates.includes(r.status))),
  });
  const currencies = [
    ...new Set([
      ...properties.map((p) => p.baseCurrency),
      ...completed.map((r) => r.currency),
      ...captures.map((r) => r.currency),
      ...expenses.map((r) => r.currency),
    ]),
  ].sort();
  return {
    period: { key: period, from: from.toISOString(), to: now.toISOString() },
    coverage: {
      properties: properties.length,
      outlets: outletList.length,
      acceptingOutlets: outletList.filter((o) => o.status === 'active' && o.isAcceptingOrders)
        .length,
      rooms: properties.reduce((n, p) => n + p._count.rooms, 0),
      tables: outletList.reduce((n, o) => n + o._count.tables, 0),
      activeQrCards: qr,
      activeProducts,
      availableMenuEntries: menus,
      unavailableMenuEntries: unavailableMenus,
      guestSessions15m: sessions,
      newSessions,
    },
    orders: {
      placed: sum(placed),
      completed: sum(completed),
      cancelled,
      currentOpen: sum(currentRows),
      olderOpen: sum(olderRows),
      atRiskCurrent: atRisk,
      ready: statusCount(currentRows, 'ready'),
      byStatus: [...new Set(placed.map((r) => r.status))]
        .sort()
        .map((status) => ({ status, count: statusCount(placed, status) })),
      trend,
    },
    finance: {
      currencies: currencies.map((currency) => ({
        currency,
        completedOrderValueMinor: money(
          completed
            .filter((r) => r.currency === currency)
            .reduce((n, r) => n + (r._sum.totalMinor ?? 0), 0),
        ),
        capturedPaymentsMinor: money(
          captures.find((r) => r.currency === currency)?._sum.amountMinor ?? 0,
        ),
        approvedExpensesMinor: money(
          expenses.find((r) => r.currency === currency)?._sum.amountMinor ?? 0,
        ),
      })),
      pendingPayments,
      failedPaymentsInPeriod: failedPayments,
      openCashDays: cashDays,
      expenseApprovals,
    },
    people: {
      byStatus: people.map((r) => ({ status: r.status, count: r._count._all })),
      active: statusCount(people, 'active'),
      signedIn24h: signedIn,
      onShift: shifts.length,
      mfaEnabled: mfa,
      ssoEnabledProperties: sso.filter((r) => r.ssoEnabled).length,
    },
    service: {
      open: statusCount(requests, 'open'),
      claimed: statusCount(requests, 'claimed'),
      completedInPeriod: completedRequests,
    },
    inventory: {
      trackedProducts: tracked,
      locations,
      outOfStockLocations: emptyStock,
      reviewRequired: review,
    },
    queues: {
      printing: queue(printing),
      invoices: queue(invoices),
      roomCharges: queue(roomCharges),
      webhooks: queue(webhooks),
    },
    outlets: properties.flatMap((p) =>
      p.outlets.map((o) => {
        const names =
          o.nameI18n && typeof o.nameI18n === 'object' && !Array.isArray(o.nameI18n)
            ? (o.nameI18n as Record<string, unknown>)
            : {};
        const name =
          names[p.locale] ??
          names.en ??
          names['en-NG'] ??
          Object.values(names).find((v) => typeof v === 'string');
        return {
          id: o.id,
          propertyId: p.id,
          name: typeof name === 'string' ? name : o.type,
          type: o.type,
          accepting: o.status === 'active' && o.isAcceptingOrders,
          currentOpen: sum(currentRows.filter((r) => r.outletId === o.id)),
          olderOpen: sum(olderRows.filter((r) => r.outletId === o.id)),
          ordersInPeriod: sum(placed.filter((r) => r.outletId === o.id)),
          completedValue: completed
            .filter((r) => r.outletId === o.id)
            .map((r) => ({ currency: r.currency, amountMinor: money(r._sum.totalMinor) })),
        };
      }),
    ),
    integrations: properties.map((p) => {
      const config = integrations.find((r) => r.propertyId === p.id);
      return {
        propertyId: p.id,
        propertyName: p.name,
        payments: config?.pspProvider ?? null,
        roomCharges: config?.pmsProvider ?? null,
        printing: config?.printerProvider ?? null,
        invoicing: firs.find((r) => r.propertyId === p.id)?.mode ?? 'disabled',
        sso: sso.some((r) => r.propertyId === p.id && r.ssoEnabled),
      };
    }),
  };
}
