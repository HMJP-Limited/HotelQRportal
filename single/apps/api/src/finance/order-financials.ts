import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>;
type Candidate = { id: string; managerActions?: ReadonlyArray<unknown> };
type Amounts = {
  id: string;
  financialRevision: number;
  originalTotalMinor: number;
  creditMinor: number;
  voidMinor: number;
  discountMinor: number;
  netTotalMinor: number;
  subtotalMinor: number;
  taxMinor: number;
  serviceChargeMinor: number;
  tipMinor: number;
  badLink: boolean;
  unassigned: boolean;
};

// Callers first scope order IDs through their normal property / outlet access checks.
// Use these figures only for reading. Payment writes and dueOnBill take original orders.
export async function financials(db: Db, orders: Candidate[]) {
  const ids = orders
    .filter((o) => o.managerActions === undefined || o.managerActions.length)
    .map((o) => o.id);
  const rows = ids.length
    ? await db.$queryRaw<Amounts[]>`
 SELECT id,"financialRevision","totalMinor" as "originalTotalMinor",credit_minor as "creditMinor",
 void_minor as "voidMinor",discount_minor as "discountMinor",net_total as "netTotalMinor",
 net_sub as "subtotalMinor",net_tax as "taxMinor",net_service as "serviceChargeMinor",net_tip as "tipMinor",
 bad_link as "badLink",unassigned FROM financial_orders WHERE id=ANY(${ids}::text[]) AND credit_minor>0`
    : [];
  return new Map(rows.map((r) => [r.id, r]));
}

// Existing staff clients display discounts as a separate subtraction.
export function displayAmounts(f?: Amounts) {
  if (!f) return {};
  return {
    originalTotalMinor: f.originalTotalMinor,
    voidMinor: f.voidMinor,
    adjustmentMinor: f.creditMinor - f.discountMinor - f.voidMinor,
    totalMinor: f.netTotalMinor + f.discountMinor,
    subtotalMinor: f.subtotalMinor,
    taxMinor: f.taxMinor,
    serviceChargeMinor: f.serviceChargeMinor,
    tipMinor: f.tipMinor,
  };
}

type DocumentOrder = {
  id: string;
  financialRevision: number;
  totalMinor: number;
  subtotalMinor: number;
  taxMinor: number;
  tipMinor: number | null;
  serviceChargeMinor: number;
  items: { status: string; linePriceMinor: number }[];
  managerActions: { action: string; amountMinor: number }[];
};
export function activeLine(i: { status: string }) {
  return !['cancelled', 'voided', 'rejected', 'unavailable'].includes(i.status);
}

// Remove linked credits from the document's settlement inputs once their items
// are removed. Never mutate the saved order or settle the same amount twice.
export async function documentOrder<T extends DocumentOrder>(
  db: Db,
  o: T,
  invoice = false,
): Promise<T & { voidMinor?: number; originalTotalMinor?: number }> {
  const lines = o.items.filter(activeLine);
  const voids = o.managerActions?.filter((a) => ['partial_void', 'void'].includes(a.action)) ?? [];
  if (!voids.length) return { ...o, items: lines };
  const f = (await financials(db, [o])).get(o.id);
  if (
    !f ||
    f.financialRevision !== o.financialRevision ||
    f.badLink ||
    f.voidMinor !== voids.reduce((n, a) => n + a.amountMinor, 0)
  )
    throw new ConflictException('Order adjustment changed. Refresh and review the order.');
  if (
    invoice &&
    (f.unassigned ||
      !lines.length ||
      lines.reduce((n, i) => n + i.linePriceMinor, 0) !== f.subtotalMinor)
  )
    throw new ConflictException('Resolve the void and invoice line amounts before invoicing.');
  // An unassigned historical credit stays explicit until a reviewer matches the items.
  if (f.unassigned && f.netTotalMinor > 0) return { ...o, items: lines, taxMinor: f.taxMinor };
  return {
    ...o,
    items: f.netTotalMinor === 0 && f.voidMinor === o.totalMinor ? [] : lines,
    originalTotalMinor: f.originalTotalMinor,
    voidMinor: f.voidMinor,
    totalMinor: o.totalMinor - f.voidMinor,
    subtotalMinor: f.subtotalMinor,
    taxMinor: f.taxMinor,
    serviceChargeMinor: f.serviceChargeMinor,
    tipMinor: f.tipMinor,
    managerActions: o.managerActions.filter((a) => !voids.includes(a)),
  };
}

// One aggregate for owner reporting and hotel P&L. No tenant inference for raw SQL.
export async function deliveredSales(
  db: Db,
  properties: string[],
  start: Date,
  end: Date,
  outlet?: string,
  currency?: string,
  inclusive = false,
) {
  if (!properties.length) return [];
  const rows = await db.$queryRaw<
    {
      outletId: string;
      currency: string;
      totalMinor: number;
      taxMinor: number;
      serviceChargeMinor: number;
      tipMinor: number;
      n: number;
    }[]
  >`
 SELECT "outletId",currency,sum(net_total)::float8 "totalMinor",sum(net_tax)::float8 "taxMinor",
 sum(net_service)::float8 "serviceChargeMinor",sum(net_tip)::float8 "tipMinor",count(*)::int n
 FROM financial_orders WHERE "propertyId"=ANY(${properties}::text[]) AND NOT "isSynthetic"
 AND "paymentMethod"<>'owner_internal' AND status IN ('delivered','completed','completed_with_comp')
 AND "deliveredAt">=${start} AND ("deliveredAt"<${end} OR (${inclusive} AND "deliveredAt"=${end}))
 AND (${outlet ?? null}::text IS NULL OR "outletId"=${outlet ?? null})
 AND (${currency ?? null}::text IS NULL OR currency=${currency ?? null}) GROUP BY 1,2`;
  return rows.map(({ outletId, currency, n, ...amounts }) => ({
    outletId,
    currency,
    _sum: amounts,
    _count: { _all: n },
  }));
}

export async function adjustedRows<T extends { id: string; totalMinor: number }>(
  db: Db,
  rows: T[],
) {
  const figures = await financials(db, rows);
  return rows.map((o) => {
    const f = figures.get(o.id);
    return f
      ? {
          ...o,
          totalMinor: f.netTotalMinor,
          taxMinor: f.taxMinor,
          serviceChargeMinor: f.serviceChargeMinor,
        }
      : o;
  });
}

export async function reviewOrders(
  db: Db,
  properties: string[],
  outlet?: string,
  range?: { start: Date; end: Date; currency: string },
) {
  if (!properties.length) return [];
  return db.$queryRaw<{ number: string; issues: string[]; count: number }[]>`
 SELECT number,issues,count(*) over()::int count FROM order_financial_checks
 WHERE "propertyId"=ANY(${properties}::text[]) AND NOT "isSynthetic"
 AND (${outlet ?? null}::text IS NULL OR "outletId"=${outlet ?? null})
 AND (${range?.currency ?? null}::text IS NULL OR
 (currency=${range?.currency ?? null} AND "placedAt">=${range?.start ?? null}::timestamp AND "placedAt"<${range?.end ?? null}::timestamp))
 AND cardinality(issues)>0 ORDER BY "placedAt" DESC,id LIMIT 25`;
}
