import { GitFork } from 'lucide-react';
import { splitBreakdown } from './item-counts.js';
import type { Report } from './summary-document.js';
import './split-totals.css';

export function SplitTotals({
  bills,
  money,
}: {
  bills: Report['bills'];
  money: (n: number) => string;
}) {
  const report = splitBreakdown(bills);
  if (!report) return null;
  const { rows, balances, split } = report;
  return (
    <section className="origin-panel" aria-label="Split orders by origin">
      <div className="origin-title">
        <GitFork size={18} aria-hidden="true" />
        Split orders by origin
        <span>
          {split.orders} split {split.orders === 1 ? 'order' : 'orders'}
        </span>
      </div>
      <table aria-label="Sales and balances by order origin">
        <thead>
          <tr>
            <th scope="col">Order origin</th>
            <th scope="col">Orders</th>
            <th scope="col">Sales</th>
            {balances && (
              <>
                <th scope="col">Unpaid</th>
                <th scope="col">Outstanding</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <th scope="row">{r.name}</th>
              <td data-title="Orders">{r.orders}</td>
              <td data-title="Sales">{money(r.sales)}</td>
              {balances && (
                <>
                  <td data-title="Unpaid">{r.open}</td>
                  <td data-title="Outstanding" className={r.due ? 'origin-due' : ''}>
                    {money(r.due)}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {!balances && (
        <small>Outstanding balances were unavailable when this report was saved.</small>
      )}
    </section>
  );
}
