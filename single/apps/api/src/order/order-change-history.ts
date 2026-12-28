import { Prisma } from '@prisma/client';
import { z } from 'zod';

// Reporting grants and payment responsibilities do not confer supervisory access.
export function mayInspectChanges(
  roles: readonly { role: string; propertyId: string; outletId?: string }[],
  property: string,
  outlet: string,
) {
  return roles.some(
    (r) =>
      r.propertyId === property &&
      (!r.outletId || r.outletId === outlet) &&
      ['supervisor', 'manager', 'property_admin', 'group_admin', 'director'].includes(r.role),
  );
}

const orderActions = {
  'order.void_assigned': 'Previous void assigned to items',
  'order.full_void': 'Full bill voided',
  'order.items_voided': 'Items voided',
  'order.unpaid_edited': 'Order edited',
  'order.service_charge_waived': 'Service charge waived',
  'order.payment_method.corrected': 'Payment method changed',
  'order.outlet_transferred': 'Outlet moved',
  'order.table_transferred': 'Table moved',
  'order.reversal_requested': 'Paid reversal requested',
  'order.reversal_approved': 'Paid reversal approved',
  'order.reversal_rejected': 'Paid reversal rejected',
  'order.shift_moved': 'Order moved to shift',
  'order.reassigned': 'Order taker changed',
  'order.runner_assigned': 'Runner changed',
  'order.converted_to_owner': 'Converted to Executive Order',
  'order.duplicate.linked': 'Duplicate cancelled and linked',
  'split.payment.voided': 'Split payment voided',
  'split.portion.voided': 'Split portion voided',
  'transaction.cancelled': 'Order cancelled',
  'manager_action.void.completed': 'Void completed',
  'manager_action.refund.completed': 'Refund completed',
  'manager_action.comp.completed': 'Comp completed',
} as const;
const paymentActions = { 'manual.payment.method.corrected': 'Recorded payment corrected' } as const;
const adjustmentActions = {
  'transaction.discount.applied': 'Discount applied',
  'transaction.discount.replaced': 'Discount changed',
  'transaction.discount.removed': 'Discount removed',
} as const;
const labels = { ...orderActions, ...paymentActions, ...adjustmentActions };
type Action = keyof typeof labels;
type Audit = {
  id: string;
  action: Action;
  actorId: string | null;
  actorType: string;
  createdAt: Date;
  reason: string | null;
  before: Prisma.JsonValue;
  after: Prisma.JsonValue;
};
type Change = { label: string; before?: string; after?: string };
type OrderRef = { id: string; propertyId: string; currency: string };
const paymentMethods: Record<string, string> = {
  manual_pos: 'POS terminal',
  manual_transfer: 'Bank transfer',
  cash_on_delivery: 'Cash',
  owner_internal: 'Executive Account',
  card: 'Online card',
  room_charge: 'Room charge',
};
const json = (v: Prisma.JsonValue | undefined): Prisma.JsonObject =>
  v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const text = (v: Prisma.JsonValue | undefined) => (typeof v === 'string' && v ? v : undefined);
const amount = (v: Prisma.JsonValue | undefined) => (typeof v === 'number' ? v : undefined);
const words = (name: string) => name.replaceAll('_', ' ');
const idValues = (rows: Audit[], keys: string[]) => [
  ...new Set(
    rows.flatMap(({ before, after }) =>
      [json(before), json(after)].flatMap((value) => keys.flatMap((key) => text(value[key]) ?? [])),
    ),
  ),
];

export function auditChanges(orderIds: string[] | null, propertyId: string) {
  const filter = orderIds === null ? Prisma.empty : Prisma.sql`AND o.id=ANY(${orderIds}::text[])`;
  return Prisma.sql`
    SELECT a.*, o.id AS "orderId"
    FROM active_orders o JOIN audit_logs a ON a."propertyId"=o."propertyId" AND a."targetId"=o.id
    WHERE o."propertyId"=${propertyId} ${filter}
      AND a."targetType"='order' AND a.action=ANY(${Object.keys(orderActions)}::text[])
    UNION ALL
    SELECT a.*, o.id AS "orderId"
    FROM active_orders o JOIN payments p ON p."orderId"=o.id
    JOIN audit_logs a ON a."propertyId"=o."propertyId" AND a."targetId"=p.id
    WHERE o."propertyId"=${propertyId} ${filter}
      AND a."targetType"='payment' AND a.action=ANY(${Object.keys(paymentActions)}::text[])
    UNION ALL
    SELECT a.*, o.id AS "orderId"
    FROM active_orders o JOIN manager_action_requests m ON m."orderId"=o.id AND m."propertyId"=o."propertyId"
    JOIN audit_logs a ON a."propertyId"=o."propertyId" AND a."targetId"=m.id
    WHERE o."propertyId"=${propertyId} ${filter}
      AND a."targetType"='manager_action_request' AND a.action=ANY(${Object.keys(adjustmentActions)}::text[])
  `;
}

export async function modifiedOrders(
  db: Prisma.TransactionClient,
  propertyId: string,
  ids: string[],
) {
  if (!ids.length) return new Set<string>();
  const rows = await db.$queryRaw<{ orderId: string }[]>`
    SELECT DISTINCT "orderId" FROM (${auditChanges(ids, propertyId)}) changes
  `;
  return new Set(rows.map(({ orderId }) => orderId));
}

export const changeHistoryPage = z.coerce.number().int().min(1).max(10000).default(1);

export async function orderChanges(db: Prisma.TransactionClient, order: OrderRef, page: number) {
  const size = 20;
  const rows = await db.$queryRaw<Audit[]>`
    SELECT id, action, "actorId", "actorType", "createdAt", reason, before, after
    FROM (${auditChanges([order.id], order.propertyId)}) changes
    ORDER BY "createdAt" DESC, id DESC LIMIT ${size + 1} OFFSET ${(page - 1) * size}
  `;
  const pageRows = rows.slice(0, size);
  const staffIds = [
    ...new Set([
      ...pageRows.flatMap(({ actorId }) => actorId ?? []),
      ...idValues(pageRows, ['staffId', 'runnerId', 'beneficiary', 'recordedBy']),
    ]),
  ];
  const outletIds = idValues(pageRows, ['outletId', 'paymentOutletId']);
  const linkedIds = idValues(pageRows, ['originalId']);
  const lineIds = idValues(pageRows, ['correctionLineId']);
  const [users, outlets, linked, lines] = await Promise.all([
    staffIds.length
      ? db.user.findMany({
          where: {
            id: { in: staffIds },
            OR: [
              { propertyId: order.propertyId },
              { roleAssignments: { some: { propertyId: order.propertyId } } },
            ],
          },
          select: { id: true, name: true },
        })
      : [],
    outletIds.length
      ? db.outlet.findMany({
          where: { propertyId: order.propertyId, id: { in: outletIds } },
          select: { id: true, nameI18n: true },
        })
      : [],
    linkedIds.length
      ? db.order.findMany({
          where: { propertyId: order.propertyId, id: { in: linkedIds } },
          select: { id: true, number: true },
        })
      : [],
    lineIds.length
      ? db.orderItem.findMany({
          where: { orderId: order.id, id: { in: lineIds } },
          select: { id: true, menuItemSnapshot: true },
        })
      : [],
  ]);
  const staff = new Map(users.map(({ id, name }) => [id, name]));
  const sites = new Map(outlets.map(({ id, nameI18n }) => [id, text(json(nameI18n).en)]));
  const linkedOrders = new Map(linked.map(({ id, number }) => [id, number]));
  const itemNames = new Map(
    lines.map(({ id, menuItemSnapshot }) => [id, text(json(menuItemSnapshot).name)]),
  );
  const money = new Intl.NumberFormat('en-NG', { style: 'currency', currency: order.currency });
  const formatMoney = (v: Prisma.JsonValue | undefined) => {
    const minor = amount(v);
    return minor === undefined ? undefined : money.format(minor / 100);
  };
  const formatMethod = (v: Prisma.JsonValue | undefined) => {
    const method = text(v);
    return method ? (paymentMethods[method] ?? words(method)) : undefined;
  };
  function named(
    v: Prisma.JsonValue | undefined,
    index: Map<string, string | undefined>,
    fallback: string,
  ) {
    const id = text(v);
    return id ? (index.get(id) ?? fallback) : undefined;
  }

  return {
    next: rows.length > size ? page + 1 : undefined,
    entries: pageRows.map((row) => {
      const before = json(row.before);
      const after = json(row.after);
      const changes: Change[] = [];
      function field(label: string, old?: string, current?: string) {
        if (old !== current && (old || current))
          changes.push({ label, before: old, after: current });
      }
      function monetary(
        label: string,
        old: Prisma.JsonValue | undefined,
        current: Prisma.JsonValue | undefined,
      ) {
        field(label, formatMoney(old), formatMoney(current));
      }
      field('Payment method', formatMethod(before.method), formatMethod(after.method));
      field(
        'Status',
        text(before.status) && words(text(before.status)!),
        text(after.status) && words(text(after.status)!),
      );
      field(
        'Outlet',
        named(before.outletId, sites, 'Previous outlet'),
        named(after.outletId, sites, 'Outlet'),
      );
      field('Payment outlet', undefined, named(after.paymentOutletId, sites, 'Outlet'));
      field('Table', text(before.table), text(after.table));
      field('Shift', text(before.shift), text(after.shift));
      field(
        'Order taker',
        named(before.staffId, staff, 'Former staff'),
        named(after.staffId, staff, 'Former staff'),
      );
      field(
        'Runner',
        named(before.runnerId, staff, 'Former staff'),
        named(after.runnerId, staff, 'Former staff'),
      );
      field('Responsible person', undefined, named(after.beneficiary, staff, 'Former staff'));
      field('Payment recorded by', undefined, named(after.recordedBy, staff, 'Former staff'));
      field('Original order', undefined, named(after.originalId, linkedOrders, 'Linked order'));
      field('Adjusted item', undefined, named(after.correctionLineId, itemNames, 'Order item'));
      field(
        'Stock disposition',
        undefined,
        text(after.stockDisposition) && words(text(after.stockDisposition)!),
      );
      monetary('Subtotal', before.subtotalMinor, after.subtotalMinor);
      monetary('VAT', before.taxMinor, after.taxMinor);
      monetary('Order total', before.totalMinor, after.totalMinor);
      monetary('Service charge', before.serviceChargeMinor, after.serviceChargeMinor);
      if (row.action in adjustmentActions) {
        monetary('Discount', before.discountMinor, after.amountMinor);
        const basisPoints = amount(after.value);
        if (after.kind === 'percent' && basisPoints !== undefined)
          field('Discount rate', undefined, (basisPoints / 100).toString() + '%');
        monetary('Balance after discount', undefined, after.dueMinor);
      } else {
        monetary('Amount', undefined, after.amountMinor ?? after.amount);
      }
      if (Array.isArray(after.voidLines)) {
        monetary('Balance due', before.remaining, after.remaining);
        for (const entry of after.voidLines) {
          const l = json(entry);
          const title = [text(l.code), text(l.outlet), text(l.staff)].filter(Boolean).join(' · ');
          field(
            title,
            undefined,
            String(amount(l.qty)) +
              ' × ' +
              text(l.name) +
              ' · ' +
              formatMoney(amount(l.amount) ?? 0),
          );
        }
      }
      if (row.action.startsWith('split.')) {
        field('Portion', undefined, text(after.code));
        if (text(after.paymentId)) field('Payment ID', undefined, text(after.paymentId));
        monetary('Value', undefined, after.amountMinor);
        monetary('Balance due', before.remaining, after.remaining);
      }
      if (row.action === 'transaction.cancelled') field('Status', undefined, 'Cancelled');
      appendItemChanges(changes, before, after, formatMoney);
      return {
        id: row.id,
        title: labels[row.action],
        at: row.createdAt,
        by: row.actorId ? (staff.get(row.actorId) ?? 'Former staff') : words(row.actorType),
        reason: row.reason,
        revision: amount(after.revision),
        changes,
      };
    }),
  };
}

function itemRows(snapshot: Prisma.JsonObject) {
  const items = Array.isArray(snapshot.items) ? snapshot.items.map(json) : [];
  return new Map(items.flatMap((item) => (text(item.id) ? [[text(item.id)!, item] as const] : [])));
}

function appendItemChanges(
  changes: Change[],
  before: Prisma.JsonObject,
  after: Prisma.JsonObject,
  money: (v: Prisma.JsonValue | undefined) => string | undefined,
) {
  const first = itemRows(before);
  const next = itemRows(after);
  function description(item: Prisma.JsonObject | undefined) {
    if (!item || item.status === 'cancelled' || item.status === 'voided' || !amount(item.quantity))
      return undefined;
    const snapshot = json(item.menuItemSnapshot);
    const options = Array.isArray(snapshot.modifierDescriptions)
      ? snapshot.modifierDescriptions.filter((v): v is string => typeof v === 'string').join(', ')
      : '';
    return [
      item.quantity + ' × ' + (text(snapshot.name) ?? 'Item'),
      options,
      text(snapshot.notes),
      money(item.linePriceMinor),
    ]
      .filter(Boolean)
      .join(' · ');
  }
  for (const id of new Set([...first.keys(), ...next.keys()])) {
    const old = description(first.get(id));
    const current = description(next.get(id));
    if (old !== current)
      changes.push({
        label: !old ? 'Item added' : !current ? 'Item removed' : 'Item changed',
        before: old,
        after: current,
      });
  }
  const service = (items: Map<string, Prisma.JsonObject>) => {
    for (const item of items.values()) {
      const count = json(json(item.menuItemSnapshot).serviceCount);
      if (amount(count.units) !== undefined)
        return (
          count.units + ' ' + (text(count.unit) ?? 'units') + (count.waived ? ' (waived)' : '')
        );
    }
    return undefined;
  };
  const oldService = service(first);
  const newService = service(next);
  if (oldService !== newService)
    changes.push({ label: 'Service units', before: oldService, after: newService });
}
