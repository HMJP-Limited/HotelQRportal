import { isExecutive } from '../desktop/item-counts.js';
import type { Report } from '../desktop/summary-document.js';
export function orderOrigins(bills: Report['bills']) {
  const map = new Map<
    string,
    { name: string; direct: number; split: number; exec: number; total: number; sales: number }
  >();
  for (const b of bills) {
    if (
      b.counted === false ||
      b.number.startsWith('Request ') ||
      /^(?:Internal · )?(?:cancelled|expired|voided)(?: ·|$)/.test(b.status)
    )
      continue;
    const name = b.originName || (b.split ? b.splitSource : b.outlet) || 'Unknown outlet';
    const key = b.originId || name;
    const row = map.get(key) ?? { name, direct: 0, split: 0, exec: 0, total: 0, sales: 0 };
    row.total++;
    if (isExecutive(b)) row.exec++;
    else {
      if (b.split) row.split++;
      else row.direct++;
      row.sales += b.amount;
    }
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}
export function OrderOrigins({
  bills,
  money,
}: {
  bills: Report['bills'];
  money: (n: number) => string;
}) {
  const rows = orderOrigins(bills);
  const total = rows.reduce((n, r) => n + r.total, 0);
  return (
    <section className="order-origins">
      <h3>
        Orders by origin <small>{total} orders</small>
      </h3>
      {rows.length ? (
        rows.map((r) => (
          <div key={r.name}>
            <div>
              <strong>{r.name}</strong>
              <b>
                {r.total} · {money(r.sales)}
              </b>
            </div>
            <div className="origin-track" aria-hidden="true">
              <span style={{ width: (r.total / total) * 100 + '%' }} />
            </div>
            <small>
              {r.direct} direct · {r.split} split · {r.exec} Executive
            </small>
          </div>
        ))
      ) : (
        <p>No orders in this period.</p>
      )}
    </section>
  );
}
