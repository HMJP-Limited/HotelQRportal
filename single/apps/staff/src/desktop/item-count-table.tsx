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
  const showStock = lines.some((i) => i.stock);
  const cells = (i: typeof totals & { stock?: Report['items'][number]['stock'] }) => (
    <>
      <td>{i.regular}</td>
      <td>
        <span className="executive-count">{i.executive}</span>
      </td>
      <td>
        <strong>{i.total}</strong>
      </td>
      {showStock && (
        <>
          <td>{i.stock?.before ?? '—'}</td>
          <td>{i.stock?.after ?? '—'}</td>
        </>
      )}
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
      {showStock && (
        <p>
          Stock covers all movements at the outlet during this period. A dash means no recorded
          balance.
        </p>
      )}
      <div className="item-count-table">
        <table aria-label="Regular and executive items">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Regular</th>
              <th scope="col">Executive</th>
              <th scope="col">Total</th>
              {showStock && (
                <>
                  <th scope="col">Stock before</th>
                  <th scope="col">Stock after</th>
                </>
              )}
              <th scope="col">Sales value</th>
              <th scope="col">Executive value</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((i) => (
              <tr key={JSON.stringify([i.name, i.stock?.stockOutlet, i.stock?.sku])}>
                <th scope="row">
                  {i.name}
                  {i.stock && (
                    <small style={{ display: 'block', fontWeight: 400 }}>
                      {i.stock.stockOutlet} · {i.stock.sku}
                    </small>
                  )}
                </th>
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
