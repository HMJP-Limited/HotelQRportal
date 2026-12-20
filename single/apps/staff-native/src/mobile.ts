import { buildLine } from './policy';

// Short-lived sharing only. A socket tick or explicit refresh gets a new generation.
export class QueueReads {
  private active = new Map<string, { until: number; value: Promise<any> }>();
  clear() {
    this.active.clear();
  }
  get(scope: string, path: string, load: (url: string) => Promise<any>) {
    const now = Date.now();
    for (const [k, v] of this.active) if (v.until <= now) this.active.delete(k);
    const key = scope + '|' + path;
    const match = this.active.get(key);
    if (match) return match.value;
    const task = loadQueue(path, load);
    const item = { until: now + 20000, value: task };
    this.active.set(key, item);
    task.then(
      () => {
        item.until = Date.now() + 2500;
      },
      () => {
        if (this.active.get(key) === item) this.active.delete(key);
      },
    );
    return task;
  }
}
export async function loadQueue(path: string, load: (url: string) => Promise<any>) {
  if (!path.endsWith('/manual-payments')) return load(path);
  const rows = new Map<string, any>(),
    visited = new Set<string>();
  let after = '';
  do {
    if (visited.has(after)) throw Error('Payment queue changed. Refresh to try again.');
    visited.add(after);
    const result = await load(
      path + '?view=mobile' + (after ? '&after=' + encodeURIComponent(after) : ''),
    );
    // Older API versions return a single bounded array.
    if (Array.isArray(result)) return { orders: result, limited: result.length >= 50 };
    if (!Array.isArray(result?.orders)) throw Error('Payment list unavailable');
    for (const row of result.orders) rows.set(row.id, row);
    after = result.nextCursor;
  } while (after);
  return { orders: Array.from(rows.values()), total: rows.size };
}
export function matches(row: any, query: string) {
  const key = query.trim().toLowerCase();
  if (!key) return true;
  return [
    row.name,
    row.baseNameI18n?.en,
    row.reference,
    row.category?.nameI18n?.en,
    row.number,
    row.label,
    row.title,
    row.nameI18n?.en,
    row.status,
    row.type,
    row.description,
    row.locationLabel,
    row.details,
    row.section,
    row.floor,
    row.notes,
    row.code,
    row.sku,
    row.category?.name,
    row.placementNote,
    row.outlet?.nameI18n?.en,
    row.room?.number,
    row.table?.label,
    row.room ? 'room ' + row.room.number : '',
    row.table ? 'table ' + row.table.label : '',
    ...(Array.isArray(row.items) ? row.items : []).flatMap((i: any) => [
      i.name,
      i.menuItemSnapshot?.name,
      i.menuItemSnapshot?.notes,
      i.notes,
    ]),
  ].some((v) => v != null && String(v).toLowerCase().includes(key));
}
export function recentIds(ids: string[], id: string) {
  return [id, ...ids.filter((k) => k !== id)].slice(0, 12);
}
export function repeatBasket(items: any[], lines: ReturnType<typeof buildLine>[]) {
  const next = [];
  for (const previous of lines) {
    const quantity = previous.entry.quantity;
    const line = repeatLine(
      items.find((i) => i.id === previous.entry.outletMenuItemId),
      previous,
    );
    if (!line || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) return;
    next.push({ ...line, entry: { ...line.entry, quantity } });
  }
  return next.length ? next : undefined;
}

export function repeatLine(item: any, previous: ReturnType<typeof buildLine>) {
  if (
    !item ||
    item.id !== previous.entry.outletMenuItemId ||
    item.available === false ||
    item.allergenTags?.length
  )
    return;
  const counts: Record<string, number> = {};
  for (const m of previous.entry.selectedModifiers) {
    const group = item.modifierGroups?.find((g: any) => g.id === m.groupId);
    if (!group?.options.some((v: any) => v.id === m.optionId && v.available !== false)) return;
    counts[m.optionId] = m.qty;
  }
  try {
    const next = buildLine(item, counts, 1, '');
    if (
      next.entry.unitPriceMinor !== previous.entry.unitPriceMinor ||
      next.options !== previous.options ||
      previous.entry.notes
    )
      return;
    return next;
  } catch {
    return;
  }
}
export function paymentTotals(rows: any[]) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const key = row.currency || 'NGN';
    totals.set(key, (totals.get(key) ?? 0) + Number(row.dueMinor ?? 0));
  }
  return Array.from(totals);
}

// routeGroup is a server sort key. Display the actual destination fields.
export function routeLabel(ticket: {
  routeRank: number;
  room?: { floor?: string | null; section?: string | null };
  table?: { section?: string | null };
  recommendedForCurrentRunner?: boolean;
}) {
  const floor = ticket.room?.floor?.trim();
  const section = (ticket.room?.section ?? ticket.table?.section)?.trim();
  return [
    'Suggested stop ' + ticket.routeRank,
    floor && (/^floor\b/i.test(floor) ? floor : 'Floor ' + floor),
    section && !/^unassigned$/i.test(section) && section,
    ticket.recommendedForCurrentRunner && 'Recommended for you',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function restoreTransfer(items: any[], lines: ReturnType<typeof buildLine>['entry'][]) {
  const cart = [];
  for (const l of lines) {
    const item = items.find((i) => i.id === l.outletMenuItemId);
    if (!item || item.available === false || item.allergenTags?.length || l.notes) return;
    const counts = Object.fromEntries(l.selectedModifiers.map((m) => [m.optionId, m.qty]));
    const next = buildLine(item, counts, l.quantity, '');
    if (next.entry.selectedModifiers.length !== l.selectedModifiers.length) return;
    const checked = repeatLine(item, { ...next, entry: l });
    if (!checked) return;
    cart.push(next);
  }
  return cart.length ? cart : undefined;
}
