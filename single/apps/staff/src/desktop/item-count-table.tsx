import { useState } from 'react';
import { movementLabels } from '../../../api/src/reports/stock-entries.js';
import { stamp } from './summary-document.js';
import {
  stockMovements,
  verificationStatement,
  stockDetails,
  itemCounts,
  itemMetrics,
  itemColumns,
  itemLabel,
} from './item-counts.js';
import type { Report } from './summary-document.js';
import './item-count-table.css';

function PhysicalCount({ name, expected }: { name: string; expected: number }) {
  const [raw, setRaw] = useState('');
  const variance = /^\d{1,9}$/.test(raw) ? Number(raw) - expected : null;
  return (
    <div className="stock-check">
      <label>
        Physical count{' '}
        <input
          type="text"
          inputMode="numeric"
          maxLength={9}
          value={raw}
          aria-label={'Physical count for ' + name}
          onChange={(event) => setRaw(event.target.value)}
        />
      </label>
      <output aria-label={'Variance for ' + name} data-difference={!!variance}>
        {variance === null
          ? raw
            ? 'Enter whole units'
            : 'Variance —'
          : variance === 0
            ? 'Matches expected stock'
            : Math.abs(variance) + (variance > 0 ? ' over' : ' short')}
      </output>
    </div>
  );
}
export function ItemMetrics({
  totals,
  money,
}: {
  totals: ReturnType<typeof itemCounts>['totals'];
  money: (n: number) => string;
}) {
  return (
    <dl className="item-metrics">
      {itemMetrics(totals, money).map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function ItemCountTable({
  zone,
  items,
  money,
  unsold = false,
}: {
  zone: string;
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
      {!unsold && <ItemMetrics totals={totals} money={money} />}
      {unsold ? (
        <p>
          Count each product on hand and compare it with ST-A. Transfers in are included in ADDED.
          Use the printed copy for supervisor signatures.
        </p>
      ) : (
        <p>
          SOLD and EXEC show the selected sales. Stock movements cover the outlet. ST-B4 is opening
          stock, ADDED includes corrected receipts and transfers in, and ST-A is expected closing
          stock. A dash means no count was recorded. Sales values exclude executive orders and are
          before bill credits. Enter a physical count to compare with ST-A. These checks do not
          change inventory.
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
            const entries = i.stock?.entries;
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
                {entries?.length ? (
                  <tr>
                    <td className="stock-trace" colSpan={itemColumns.length}>
                      {movementLabels(entries).map((line, j) => (
                        <div key={j}>{line}</div>
                      ))}
                      <details>
                        <summary>
                          View {entries.length} {entries.length === 1 ? 'movement' : 'movements'}
                        </summary>
                        <ol>
                          {entries.map((e, j) => (
                            <li key={j}>
                              <time dateTime={e.at}>{stamp(e.at, zone)}</time>
                              <span>
                                {e.action} {e.quantity > 0 ? '+' : ''}
                                {e.quantity} · {e.staff}
                                {e.recordedBy && ' · Recorded by ' + e.recordedBy}
                              </span>
                            </li>
                          ))}
                        </ol>
                      </details>
                    </td>
                  </tr>
                ) : (
                  !unsold &&
                  stockDetails(i.stock) && (
                    <tr>
                      <td
                        colSpan={itemColumns.length}
                        style={{ whiteSpace: 'normal', textAlign: 'left' }}
                      >
                        {stockDetails(i.stock)}
                      </td>
                    </tr>
                  )
                )}
                {!unsold && i.stock?.after != null && (
                  <tr>
                    <td colSpan={itemColumns.length}>
                      <PhysicalCount key={JSON.stringify(i)} name={name} expected={i.stock.after} />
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
