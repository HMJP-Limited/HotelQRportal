import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AssistedPlacement } from '@hotelqr/contracts';
import { createHash } from 'node:crypto';
type Tx = Prisma.TransactionClient;
type Product = { outletMenuItemId: string; quantity: number };
function counts(items: Product[]) {
  const map = new Map<string, number>();
  for (const line of items)
    map.set(line.outletMenuItemId, (map.get(line.outletMenuItemId) ?? 0) + line.quantity);
  return map;
}
export function similarity(a: Product[], b: Product[], same: boolean) {
  const left = counts(a),
    right = counts(b);
  const common = [...left.keys()].filter((id) => right.has(id));
  if (!common.length) return;
  if (common.length === left.size && left.size === right.size)
    return common.every((id) => left.get(id) === right.get(id))
      ? 'Same products and quantities'
      : 'Same products, different quantities';
  if (same && common.length * 2 >= Math.max(left.size, right.size))
    return 'Related basket at same destination';
}
export async function repeatWindow(tx: Tx, property: string) {
  const [config] = await tx.$queryRaw<
    { minutes: number | null }[]
  >`SELECT (settings->>'duplicateMinutes')::int minutes FROM staff_support_settings WHERE property_id=${property}`;
  return config?.minutes ?? 5;
}
const select = {
  id: true,
  number: true,
  propertyId: true,
  outletId: true,
  placedAt: true,
  revision: true,
  status: true,
  roomId: true,
  tableId: true,
  totalMinor: true,
  currency: true,
  items: {
    where: { status: { not: 'voided' } },
    select: { outletMenuItemId: true, quantity: true, menuItemSnapshot: true },
  },
} satisfies Prisma.OrderSelect;
export async function related(
  tx: Tx,
  source: {
    id?: string;
    outletId: string;
    propertyId: string;
    placedAt: Date;
    roomId: string | null;
    tableId: string | null;
    items: Product[];
  },
) {
  const minutes = await repeatWindow(tx, source.propertyId);
  if (!minutes || !source.items.length) return [];
  const window = minutes * 60000;
  const orders = await tx.order.findMany({
    where: {
      propertyId: source.propertyId,
      outletId: source.outletId,
      isSynthetic: false,
      retiredBatchId: null,
      ...(source.id ? { id: { not: source.id } } : {}),
      status: { notIn: ['cart_pending', 'cancelled', 'voided', 'expired', 'refunded'] },
      placedAt: {
        gte: new Date(+source.placedAt - window),
        lte: new Date(+source.placedAt + window),
      },
      items: { some: { outletMenuItemId: { in: source.items.map((i) => i.outletMenuItemId) } } },
    },
    select,
    orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
  });
  return orders.flatMap((o) => {
    const same = source.tableId === o.tableId && source.roomId === o.roomId;
    const kind = similarity(source.items, o.items, same);
    return kind
      ? [
          {
            id: o.id,
            number: o.number,
            placedAt: o.placedAt,
            kind,
            same,
            revision: o.revision,
            status: o.status,
            total: o.totalMinor,
            currency: o.currency,
            items: o.items
              .map(
                (l) =>
                  l.quantity +
                  ' × ' +
                  String((l.menuItemSnapshot as { name?: string })?.name ?? 'Item'),
              )
              .join(', '),
          },
        ]
      : [];
  });
}
export async function checkPlacement(
  tx: Tx,
  propertyId: string,
  actor: string,
  draft: AssistedPlacement & { repeatCheck?: string },
) {
  const d = draft.destination;
  const matches = await related(tx, {
    outletId: draft.outletId,
    propertyId,
    placedAt: new Date(),
    tableId: d.kind === 'table' ? d.id : null,
    roomId: d.kind === 'room' ? d.id : null,
    items: draft.items,
  });
  if (!matches.length) return;
  const token = createHash('sha256')
    .update(JSON.stringify([actor, propertyId, draft.requestId, draft.items, d, matches]))
    .digest('hex');
  if (draft.repeatCheck !== token)
    throw new ConflictException({
      error: {
        code: 'CHECK_REPEAT',
        message:
          'Possible duplicate of ' +
          matches[0].number +
          '. Verify the earlier order before sending again.',
        details: { token, matches: matches.slice(0, 8), count: matches.length },
      },
    });
  return matches.map((x) => x.id);
}
export { select as repeatSelection };
