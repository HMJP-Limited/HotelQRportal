import {
  stockMovements,
  verificationStatement,
  stockDetails,
  itemCounts,
  itemColumns,
  itemLabel,
} from './item-counts.js';
import type { Report } from './summary-document.js';
import './item-count-table.css';

export function ItemCountTable({
  items,
  money,
  unsold = false,
}: {
  unsold?: boolean;
  items: Report['items'];
  money: (n: number) => string;
}) {
  const { lines, totals } = itemCounts(items);
  const label = unsold ? 'Items not sold' : 'Items sold';
  const moves = unsold ? stockMovements(lines) : [];
  if (!lines.length) return <p>No items recorded in this period.</p>;
  return (
    <>
      {unsold ? (
        <p>
          Count each product on hand and compare it with ST-A. Transfers in are included in ADDED.
          Use the printed copy for supervisor signatures.
        </p>
      ) : (
        <p>
          Amounts exclude executive orders and are shown before bill credits. ST-A = ST-B4 + ADDED +
          returns − SOLD − EXEC − transfers out − damage, plus signed adjustments and other outlet
          movements. ADDED includes transfers in. Other movements reconcile selected sales with
          outlet stock. A dash means the count is unknown. Older reports without ADDED retain their
          original closing balances.
        </p>
      )}
      <div className="item-count-table">
        <table aria-label={label}>
          <thead>
            <tr>
              {itemColumns.map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          {lines.map((i, index) => {
            const name = itemLabel(lines, index);
            return (
              <tbody key={JSON.stringify([i.name, i.stock?.stockOutlet, i.stock?.sku])}>
                <tr>
                  <th colSpan={itemColumns.length} scope="rowgroup">
                    <div className="item-sale">
                      <span>{name}</span>
                      <span>{money(i.sales)}</span>
                    </div>
                  </th>
                </tr>
                <tr>
                  <td>{i.regular}</td>
                  <td>
                    <span className="executive-count">{i.executive}</span>
                  </td>
                  <td>
                    <strong>{i.total}</strong>
                  </td>
                  <td>{i.stock?.before ?? '—'}</td>
                  <td>{i.stock?.added ?? '—'}</td>
                  <td>{i.stock?.after ?? '—'}</td>
                  <td>
                    <input
                      key={JSON.stringify(i)}
                      type="checkbox"
                      aria-label={'Verified check for ' + name}
                    />
                  </td>
                </tr>
                {!unsold && stockDetails(i.stock) && (
                  <tr>
                    <td
                      colSpan={itemColumns.length}
                      style={{ whiteSpace: 'normal', textAlign: 'left' }}
                    >
                      {stockDetails(i.stock)}
                    </td>
                  </tr>
                )}
              </tbody>
            );
          })}
          {!unsold && (
            <tfoot>
              <tr>
                <th colSpan={itemColumns.length}>
                  <div className="item-sale">
                    <span>All items</span>
                    <span>{money(totals.sales)}</span>
                  </div>
                </th>
              </tr>
              <tr>
                <td>{totals.regular}</td>
                <td>{totals.executive}</td>
                <td>{totals.total}</td>
                <td colSpan={4}>Executive value {money(totals.internal)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {unsold && (
        <section className="unsold-check">
          <h3>Stock movements</h3>
          {!moves.length ? (
            <p>No movements recorded</p>
          ) : (
            <div className="item-count-table">
              <table aria-label="Stock movements">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Movement</th>
                    <th>Net units</th>
                  </tr>
                </thead>
                <tbody>
                  {moves.map((m, i) => (
                    <tr key={i}>
                      <th scope="row">{m.name}</th>
                      <td>{m.changes.join(' · ')}</td>
                      <td>{m.net}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h3>Supervisor certification</h3>
          <p>{verificationStatement}</p>
          <p>Complete and sign the printed report after counting the stock.</p>
        </section>
      )}
      <p>
        Checks apply only to this view. Printed copies have blank boxes for manual verification.
      </p>
    </>
  );
}
