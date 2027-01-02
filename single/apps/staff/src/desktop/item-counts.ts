import type { Report } from './summary-document.js';

export const isExecutive = (bill: Report['bills'][number]) =>
  bill.method === 'owner_internal' || (!bill.method && bill.status.startsWith('Internal'));

export function itemCounts(items: Report['items']) {
  const rows = new Map<
    string,
    {
      name: string;
      stock?: Report['items'][number]['stock'];
      regular: number;
      executive: number;
      total: number;
      sales: number;
      internal: number;
    }
  >();
  for (const item of items) {
    // Reports sealed before the flag was introduced only have the prefix.
    const internal = item.executive ?? item.name.startsWith('Internal · ');
    const name = internal ? item.name.replace(/^Internal · /, '') : item.name;
    const key = JSON.stringify([item.stock?.sku || name, item.stock?.stockOutlet, item.stock?.sku]);
    const row = rows.get(key) ?? {
      ...(item.stock ? { stock: item.stock } : {}),
      name,
      regular: 0,
      executive: 0,
      total: 0,
      sales: 0,
      internal: 0,
    };
    row[internal ? 'executive' : 'regular'] += item.qty;
    row[internal ? 'internal' : 'sales'] += item.amount;
    row.total += item.qty;
    rows.set(key, row);
  }
  const lines = [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
  const totals = { regular: 0, executive: 0, total: 0, sales: 0, internal: 0 };
  for (const row of lines)
    for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += row[key];
  return { lines, totals };
}

export const itemColumns = [
  'SOLD',
  'EXEC',
  'TOTAL',
  'ST-B4',
  'ADDED',
  'ST-A',
  'VERIFIED CHECK',
] as const;

export function itemLabel(lines: ReturnType<typeof itemCounts>['lines'], index: number) {
  const item = lines[index]!;
  const duplicate = lines[index - 1]?.name === item.name || lines[index + 1]?.name === item.name;
  return duplicate && item.stock
    ? [item.name, item.stock.stockOutlet, item.stock.sku].filter(Boolean).join(' · ')
    : item.name;
}

export function stockDetails(s: Report['items'][number]['stock']) {
  if (!s) return '';
  const signed = (n: number) => (n > 0 ? '+' + n : String(n));
  return [
    s.transferredIn && 'In ADDED (transfer) +' + s.transferredIn,
    s.returns && 'Returns +' + s.returns,
    s.transferredOut && 'Transfer out -' + s.transferredOut,
    s.damages && 'Damage -' + s.damages,
    s.adjustments && 'Adjustment ' + signed(s.adjustments),
    s.other && 'Other outlet movement ' + signed(s.other),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function splitBreakdown(bills: Report['bills']) {
  const empty = () => ({ orders: 0, sales: 0, due: 0, open: 0 });
  const origins = new Map<string, ReturnType<typeof empty> & { name: string }>();
  const direct = empty(),
    split = empty();
  for (const b of bills) {
    if (isExecutive(b) || ['cancelled', 'voided', 'expired'].includes(b.status)) continue;
    const add = (r: ReturnType<typeof empty>) => {
      r.orders++;
      r.sales += b.amount;
      r.due += b.due ?? 0;
      if (b.due) r.open++;
    };
    if (!b.split) {
      add(direct);
      continue;
    }
    const name = b.splitSource || 'Unknown origin',
      key = b.splitSourceId || name;
    const group = origins.get(key) ?? { ...empty(), name };
    add(group);
    add(split);
    origins.set(key, group);
  }
  if (!origins.size) return null;
  const rows = [
    { ...direct, name: 'Direct orders' },
    ...[...origins.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((r) => ({ ...r, name: 'From ' + r.name })),
    { ...split, name: 'Split subtotal' },
  ];
  return { rows, balances: bills.every((b) => b.due !== undefined), split };
}
export function splitSections(bills: Report['bills']) {
  const data = splitBreakdown(bills);
  if (!data) return [];
  const { rows, balances } = data;
  return [
    {
      title: 'ORDER SALES',
      rows: rows.map((r) => ({ label: r.name + ' (' + r.orders + ')', value: r.sales })),
    },
    ...(balances
      ? [
          {
            title: 'OUTSTANDING',
            rows: rows.map((r) => ({ label: r.name + ' (' + r.open + ')', value: r.due })),
          },
        ]
      : []),
  ];
}

export const verificationStatement =
  'I certify that I independently counted the stock on hand and compared it with this report. I recorded all differences below.';

export function stockMovements(lines: ReturnType<typeof itemCounts>['lines']) {
  const signed = (n: number) => (n > 0 ? '+' + n : String(n));
  return lines.flatMap((line, index) => {
    const s = line.stock;
    if (!s) return [];
    const {
      added,
      transferredIn = 0,
      transferredOut = 0,
      damages = 0,
      returns = 0,
      adjustments = 0,
    } = s;
    // Transfers in are part of ADDED. Include each movement only once.
    const received = (added ?? 0) - transferredIn;
    const classified = received + transferredIn + returns - transferredOut - damages + adjustments;
    const net =
      s.netMovement ??
      (s.after !== null && s.before !== null ? s.after - s.before : classified + (s.other ?? 0));
    const entries: [string, number][] = [
      ['Added', received],
      ['Transfer in', transferredIn],
      ['Returns', returns],
      ['Transfer out', -transferredOut],
      ['Damage / waste', -damages],
      ['Adjustment', adjustments],
      ['Other movement', net - classified],
    ];
    const changes = entries.filter(([, n]) => n !== 0).map(([label, n]) => label + ' ' + signed(n));
    return changes.length ? [{ name: itemLabel(lines, index), changes, net: signed(net) }] : [];
  });
}

export function itemMetrics(
  t: ReturnType<typeof itemCounts>['totals'],
  money: (value: number) => string,
) {
  return [
    ['Units sold', t.regular],
    ['Executive units', t.executive],
    ['Total units', t.total],
    ['Sales value', money(t.sales)],
    ['Executive value', money(t.internal)],
    ['Combined value', money(t.sales + t.internal)],
  ] as const;
}
