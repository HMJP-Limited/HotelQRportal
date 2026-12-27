import { bridge } from './reconciliation.js';
import type { CloseItem, CloseReview } from '@hotelqr/contracts';
import type { Section } from '../features/a4-report.js';
type Metric = { name: string; orders: Set<string>; value: number; due: number; collected: number };
export function analysis(
  items: CloseItem[],
  cash: (n: number) => string,
  review: CloseReview,
  whole: boolean,
) {
  const ledger = review.ledger;
  const days = new Map<string, Metric>(),
    sites = new Map<string, Metric>(),
    staff = new Map<string, Metric>(),
    methods = new Map<string, Metric>();
  const take = (m: Map<string, Metric>, key: string, name = key) => {
    let row = m.get(key);
    if (!row) {
      row = { name, value: 0, due: 0, collected: 0, orders: new Set() };
      m.set(key, row);
    }
    return row;
  };
  for (
    let day = review.from;
    day <= review.through;
    day = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10)
  )
    take(days, day);
  const aging = [0, 0, 0, 0];
  let vat = 0;
  for (const i of items) {
    const day = i.at.slice(0, 10);
    if (i.category === 'Orders') {
      const row = take(days, day);
      row.orders.add(i.reference);
      row.value += i.value;
      row.due += i.due;
      vat += i.vat ?? 0;
      const age = (Date.parse(review.hotel.today) - Date.parse(day)) / 86400000;
      const j = age < 1 ? 0 : age <= 7 ? 1 : age <= 30 ? 2 : 3;
      aging[j] = aging[j]! + i.due;
    } else if (['Credited sales', 'Cash movements', 'Collections'].includes(i.category)) {
      const sale = i.category === 'Credited sales';
      for (const row of [
        take(sites, i.outlet),
        take(staff, i.staff || 'unknown', i.person || 'Unattributed'),
      ]) {
        if (sale) {
          row.orders.add(i.reference);
          row.value += i.value;
          row.due += i.due;
        } else row.collected += i.value;
      }
      if (!sale) {
        take(days, day).collected += i.value;
        const method = take(
          methods,
          i.category === 'Cash movements' ? 'Cash' : i.info.split(' · ')[0]!,
        );
        method.orders.add(i.reference);
        method.collected += i.value;
        method.due += i.due;
      }
    }
  }
  const trend = [...days.values()];
  const rank = (m: Map<string, Metric>) =>
    [...m.values()].sort(
      (a, b) => b.value - a.value || b.collected - a.collected || a.name.localeCompare(b.name),
    );
  const table = (title: string, rows: Metric[]): Section => ({
    title,
    headers: ['Group', 'Orders', 'Sales', 'Collected', 'Due'],
    widths: [3, 1.3, 2, 2, 2],
    rows: rows.map((x) => [x.name, x.orders.size, cash(x.value), cash(x.collected), cash(x.due)]),
  });
  const sections: Section[] = [
    table('By placement and payment date', trend),
    table('Credited outlet and collecting location', rank(sites)),
    table('Staff credit and collections', rank(staff)),
    {
      title: 'Collections by method',
      headers: ['Method', 'Checks', 'Net', 'Bank gap'],
      widths: [3, 1, 2, 2],
      rows: rank(methods).map((x) => [
        x.name,
        x.orders.size,
        cash(x.collected),
        x.name === 'Cash' ? 'Till review' : cash(x.due),
      ]),
    },
    {
      title: 'Customer balances by age today',
      headers: ['Age since order', 'Due'],
      widths: [4, 2],
      rows: ['Today', '1–7 days', '8–30 days', 'Over 30 days'].map((s, j) => [s, cash(aging[j]!)]),
    },
  ];
  if (whole && ledger)
    sections.push({
      title: 'Provisional ledger · ' + review.hotel.currency,
      headers: ['Posted activity', 'Result'],
      widths: [3, 3],
      rows: [
        ['Income', ledger.income],
        ['Expenses including costs', ledger.expense],
        ['Recorded cost of sales', ledger.cost],
        ['Recorded net result', ledger.result],
        ['Ledger checks', ledger.balanced ? 'Balanced' : 'Check differences'],
        ['Missing values', ledger.missing],
        ['Unclassified accounts', ledger.unclassified],
        ['Before sign-off', 'Verify product costs, opening balances and period certification.'],
      ],
    });
  sections.push(bridge(items, cash));
  return { sections, trend, vat };
}
type Props = {
  data: ReturnType<typeof analysis>;
  cash: (n: number) => string;
  drill: (day: string, tab: string) => void;
};
export function OperationsAnalysis({ data, cash, drill }: Props) {
  const high = Math.max(
    1,
    ...data.trend.flatMap((x) => [Math.abs(x.value), Math.abs(x.collected)]),
  );
  return (
    <section className="ops-insights">
      <h2>Sales and collections by day</h2>
      <p>
        Open a bar for the underlying records. Sales follow the ordering outlet here. The
        comparisons below credit each portion to its assigned outlet and staff member. Collections
        follow payment records.
      </p>
      <div className="ops-key">
        <span>Order value</span>
        <span>Net collected</span>
        <small>Scale to {cash(high)} · Negative values marked −</small>
      </div>
      <div className="ops-scroll">
        <div className="ops-chart">
          {data.trend.map((d) => (
            <div key={d.name}>
              {[d.value, d.collected].map((n, j) => {
                const detail = d.name + ' · ' + (j ? 'Collections' : 'Orders') + ' · ' + cash(n);
                return (
                  <button
                    type="button"
                    title={detail}
                    aria-label={detail}
                    key={j}
                    onClick={() => drill(d.name, j ? 'Money received' : 'Orders')}
                  >
                    <span style={{ height: (Math.abs(n) * 100) / high + '%' }}>
                      {n < 0 ? '−' : ''}
                    </span>
                  </button>
                );
              })}
              <small>{d.name.slice(5)}</small>
            </div>
          ))}
        </div>
      </div>
      {data.sections.map((s) => (
        <details key={s.title}>
          <summary>{s.title}</summary>
          <div className="ops-scroll">
            <table>
              <thead>
                <tr>
                  {s.headers.map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((v, j) => (
                      <td key={j}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </section>
  );
}
