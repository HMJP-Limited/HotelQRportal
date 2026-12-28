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
    const key = JSON.stringify([name, item.stock?.stockOutlet, item.stock?.sku]);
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
