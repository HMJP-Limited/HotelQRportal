import { ItemMetrics } from '../../desktop/item-count-table.js';
import { itemCounts } from '../../desktop/item-counts.js';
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
  review?: { state: string; count: number; amount: number }[];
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
  'Kitchen production report',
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
export function outletSales(d: Daily) {
  const groups = new Map<string, Sale[]>();
  for (const t of d.transactions ?? []) {
    if (t.lines.every((l) => l.removed)) continue;
    const name = t.incoming ? t.origin || 'Unknown outlet' : d.outlet;
    const group = groups.get(name) ?? [];
    group.push(t);
    groups.set(name, group);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, orders]) => {
      const sales = orders.filter((t) => !t.executive);
      const total = sum(sales);
      const lines: [string, number][] = [
        ['Items', sum(sales, 'items')],
        ['Service charge', sum(sales, 'service')],
        ['Tips', sum(sales, 'tip')],
        ['Credits / adjustments', -sum(sales, 'credit') || 0],
        ['VAT included', sum(sales, 'vat')],
        ['Settled', total - sum(sales, 'due')],
        ['Outstanding', sum(sales, 'due')],
        ['Executive (excluded)', sum(orders.filter((t) => t.executive))],
      ];
      return { name, orders: orders.length, total, lines };
    });
}
function OutletSales({ d }: { d: Daily }) {
  const outlets = outletSales(d);
  return (
    <div className="kd-panel">
      <h2>Outlet sales</h2>
      <p>
        Kitchen share by ordering outlet. VAT is included. Executive orders are excluded from sales.
      </p>
      <div className="kd-outlets">
        {outlets.map((o) => (
          <article key={o.name}>
            <h3>
              {o.name} · {o.orders} {o.orders === 1 ? 'ticket' : 'tickets'}
            </h3>
            {o.lines.map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{cash(value)}</b>
              </div>
            ))}
            <div>
              <strong>Total sales</strong>
              <strong>{cash(o.total)}</strong>
            </div>
          </article>
        ))}
      </div>
      {!outlets.length && <p>No sales for this selection.</p>}
    </div>
  );
}
export function figures(d: Daily, mode: string) {
  const all = d.transactions ?? [],
    sales = all.filter((t) => !t.executive),
    exec = all.filter((t) => t.executive);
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
  if (mode === 'Items sold only') {
    const { lines, totals: counts } = itemCounts(
      all.flatMap((t) =>
        t.lines
          .filter((l) => !l.removed)
          .map((l) => ({ name: l.name, qty: l.qty, amount: l.total, executive: t.executive })),
      ),
    );
    return {
      caption: 'Values include allocated charges. Executive orders are shown separately.',
      header: [
        'Product',
        'Units sold',
        'Executive units',
        'Total units',
        'Sales value',
        'Executive value',
      ],
      rows: lines.map((l) => [
        l.name,
        String(l.regular),
        String(l.executive),
        String(l.total),
        cash(l.sales),
        cash(l.internal),
      ]),
      metrics: [],
      counts,
    };
  }
  const metrics = [
    ...(mode === formats[0] || mode === formats[1]
      ? []
      : [
          ['Direct', cash(sum(sales.filter((t) => !t.split)))],
          ['Local split share', cash(sum(sales.filter((t) => t.split && !t.incoming)))],
          ['Incoming split', cash(sum(sales.filter((t) => t.incoming)))],
        ]),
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
  const { header, rows, metrics, caption, counts } = figures(d, mode);
  return (
    <>
      {(mode === formats[0] || mode === formats[1]) && <OutletSales d={d} />}
      {(mode === formats[0] || mode === formats[1]) && !!d.review?.length && (
        <div className="kd-panel">
          <h2>Executive requests · excluded from sales</h2>
          {d.review.map((r) => (
            <p key={r.state}>
              {r.state === 'requested'
                ? 'Not yet approved'
                : r.state === 'rejected'
                  ? 'Declined'
                  : r.state}{' '}
              · {r.count} · {cash(r.amount)}
            </p>
          ))}
        </div>
      )}
      <div className="kd-panel">
        <h2>{mode}</h2>
        <p>{caption}</p>
        {counts && <ItemMetrics totals={counts} money={cash} />}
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
    </>
  );
}
