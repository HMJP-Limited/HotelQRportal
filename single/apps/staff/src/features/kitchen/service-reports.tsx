import type { Daily } from './daily.js';
export type Amounts = {
  items: number;
  vat: number;
  service: number;
  tip: number;
  credit: number;
  total: number;
  due: number;
};
type Sale = Amounts & {
  number: string;
  placed: string;
  dailyNumber?: string | null;
  currency?: string;
  paidAt?: string | null;
  postedAt?: string | null;
  clockState?: string;
  origin: string;
  stage: string;
  executive: boolean;
  incoming: boolean;
  split: boolean;
  lines: (Amounts & { name: string; qty: number; removed: boolean })[];
};
export type ServiceData = {
  transactions?: Sale[];
  breakfast?: {
    available?: { dish: string; qty: number }[];
    meals: { meal: string; status: string; qty: number }[];
    charges: (Amounts & { number: string })[];
  } | null;
};
export const formats = [
  'Full report',
  'Without transactions',
  'Orders only',
  'Items sold only',
  'Ticket breakdown',
  'Breakfast report',
];
export const cash = (amount: number) =>
  'NGN ' +
  (amount / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function sum(lines: Amounts[], k: keyof Amounts = 'total') {
  return lines.reduce((s, l) => s + l[k], 0);
}
export function totals(lines: Amounts[]) {
  const total = sum(lines),
    due = sum(lines, 'due');
  return [
    ['Items', cash(sum(lines, 'items'))],
    ['Service charge', cash(sum(lines, 'service'))],
    ['Tips', cash(sum(lines, 'tip'))],
    ['Credits / adjustments', cash(-sum(lines, 'credit') || 0)],
    ['VAT included', cash(sum(lines, 'vat'))],
    ['Total sales', cash(total)],
    ['Settled', cash(total - due)],
    ['Outstanding', cash(due)],
  ];
}
export function figures(d: Daily, mode: string) {
  const all = d.transactions ?? [],
    sales = all.filter((t) => !t.executive),
    exec = all.filter((t) => t.executive);
  const product = new Map<string, { qty: number; value: number; base: number }>();
  for (const t of sales)
    for (const i of t.lines)
      if (!i.removed) {
        const row = product.get(i.name) ?? { qty: 0, value: 0, base: 0 };
        row.base += i.items;
        row.qty += i.qty;
        row.value += i.total;
        product.set(i.name, row);
      }
  const route = (t: Sale) => (t.incoming ? 'From ' + t.origin : t.split ? 'Local split' : 'Direct');
  const transactions = all.flatMap((t) => [
    [
      t.number + ' · ' + new Date(t.placed).toLocaleString('en-GB', { timeZone: d.zone }),
      route(t),
      t.executive ? 'Executive' : t.stage,
      cash(t.items),
      cash(-t.credit || 0),
      cash(t.tip),
      cash(t.service),
      cash(t.vat),
      cash(t.total),
      cash(t.due),
    ],
    ...(mode === 'Ticket breakdown'
      ? t.lines.map((l) => [
          l.qty + ' × ' + l.name,
          l.removed ? 'Removed' : '',
          '',
          cash(l.items),
          cash(-l.credit || 0),
          cash(l.tip),
          cash(l.service),
          cash(l.vat),
          cash(l.total),
          cash(l.due),
        ])
      : []),
  ]);
  if (mode === 'Breakfast report') {
    const b = d.breakfast;
    return {
      caption: b
        ? 'Breakfast register · service date · billed extras and delivery shown separately from meal counts. Charges can also appear in ticket sales.'
        : 'Choose the breakfast restaurant and all stations for register figures.',
      header: ['Meal or receipt', 'Status', 'Quantity', 'VAT', 'Total'],
      rows: b
        ? [
            ...(b.available ?? []).map((a) => [a.dish, 'Available', String(a.qty), '', '']),
            ...b.meals.map((m) => [m.meal, m.status, String(m.qty), '', '']),
            ...b.charges.map((c) => [c.number, 'Billed', '', cash(c.vat), cash(c.total)]),
          ]
        : [],
      metrics: b ? totals(b.charges) : [],
    };
  }
  if (mode === 'Items sold only')
    return {
      caption: 'Customer purchases only · excludes executive and removed items.',
      header: ['Product', 'Units sold', 'Item value', 'Sales incl. charges'],
      rows: [...product]
        .sort((a, b) => b[1].qty - a[1].qty)
        .map(([k, v]) => [k, String(v.qty), cash(v.base), cash(v.value)]),
      metrics: [
        ['Total units', String([...product.values()].reduce((n, i) => n + i.qty, 0))],
        ['Total sales', cash(sum(sales))],
      ],
    };
  const metrics = [
    ['Direct', cash(sum(sales.filter((t) => !t.split)))],
    ['Local split share', cash(sum(sales.filter((t) => t.split && !t.incoming)))],
    ['Incoming split', cash(sum(sales.filter((t) => t.incoming)))],
    ...totals(sales),
    ['Executive orders', cash(sum(exec))],
    ['Sales + executive', cash(sum(all))],
  ];
  return {
    caption: 'Only this kitchen’s share is included. VAT is already included in sales.',
    header: [
      'Ticket',
      'Route',
      'Status',
      'Items',
      'Credits',
      'Tips',
      'Service',
      'VAT',
      'Total',
      'Due',
    ],
    rows: mode === 'Without transactions' ? [] : transactions,
    metrics,
  };
}
export function ServiceFigures({ d, mode }: { d: Daily; mode: string }) {
  const { header, rows, metrics, caption } = figures(d, mode);
  return (
    <div className="kd-panel">
      <h2>{mode}</h2>
      <p>{caption}</p>
      {mode !== 'Without transactions' && (
        <div className="kd-scroll">
          <table aria-label={mode}>
            <thead>
              <tr>
                {header.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((line, n) => (
                <tr key={n}>
                  {line.map((v, j) => (
                    <td key={j}>{v}</td>
                  ))}
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={header.length}>No entries in this scope.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <div className="k-money">
        {metrics.map(([name, value]) => (
          <div key={name} data-total={name === 'Total sales' || name === 'Sales + executive'}>
            <span>{name}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
