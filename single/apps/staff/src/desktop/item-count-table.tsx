import { itemCounts } from './item-counts.js';
import type { Report } from './summary-document.js';
import './item-count-table.css';

export function ItemCountTable({
  items,
  money,
}: {
  items: Report['items'];
  money: (n: number) => string;
}) {
  const { lines, totals } = itemCounts(items);
  if (!lines.length) return <p>No items recorded in this period.</p>;
  const cells = (i: typeof totals) => (
    <>
      <td>{i.regular}</td>
      <td>
        <span className="executive-count">{i.executive}</span>
      </td>
      <td>
        <strong>{i.total}</strong>
      </td>
      <td>{money(i.sales)}</td>
      <td>{money(i.internal)}</td>
    </>
  );
  return (
    <>
      <p>
        Regular and executive quantities both count towards stock usage. Only regular items
        contribute to sales. Values are before bill credits.
      </p>
      <div className="item-count-table">
        <table aria-label="Regular and executive items">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Regular</th>
              <th scope="col">Executive</th>
              <th scope="col">Total</th>
              <th scope="col">Sales value</th>
              <th scope="col">Executive value</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((i) => (
              <tr key={i.name}>
                <th scope="row">{i.name}</th>
                {cells(i)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">All items</th>
              {cells(totals)}
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
