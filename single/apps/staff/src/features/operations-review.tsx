import { useState } from 'react';
export type Check = {
  source: string;
  subject: string;
  category: string;
  detail: string;
  urgent?: boolean;
  group: string;
  at?: string;
  due?: number;
  currency?: string;
  order?: string;
  split?: boolean;
};
export function OperationsReview({
  rows,
  search,
  time,
  assign,
  inspect,
  handler,
  follow,
}: {
  rows: Check[];
  search: string;
  time: (s: string) => string;
  assign?: (r: Check) => void;
  inspect?: (s: string) => void;
  handler: (r: Check) => string | undefined;
  follow: (r: Check) => void;
}) {
  const [group, select] = useState('All');
  const matched = rows.filter((r) =>
    [r.subject, r.detail, r.group, handler(r)]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const filters = ['All', 'Urgent', 'Unassigned', ...new Set(rows.map((r) => r.group))];
  function subset(key: string) {
    return matched.filter(
      (r) =>
        key === 'All' ||
        (key === 'Urgent' ? r.urgent : key === 'Unassigned' ? !handler(r) : key === r.group),
    );
  }
  const list = subset(filters.includes(group) ? group : 'All');
  const totals = new Map<string, number>();
  for (const r of list)
    if (r.currency && r.due) totals.set(r.currency, (totals.get(r.currency) ?? 0) + r.due);
  return (
    <section className="duty">
      <h2>Cross-shift review</h2>
      <p>
        Live exceptions across all dates, independent of the shift selector. Confirm service and
        settlement separately. Assigning a review never charges a guest, reprints a ticket or
        changes stock.
      </p>
      <div className="duty-filter">
        {filters.map((k) => (
          <button key={k} aria-pressed={group === k} onClick={() => select(k)}>
            {k} · {subset(k).length}
          </button>
        ))}
      </div>
      <h3>
        {list.length} checks{' '}
        {Array.from(totals, ([c, n]) => (
          <span key={c}>
            {' '}
            · {c} {(n / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })} due
          </span>
        ))}
      </h3>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Review</th>
              <th>Record</th>
              <th>Evidence and next action</th>
              <th>Follow-up</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.source}>
                <td>
                  <b className={r.urgent ? 'due' : ''}>{r.group}</b>
                  {r.urgent && <small>Priority</small>}
                </td>
                <td>
                  {r.subject}
                  {r.at && <small>{time(r.at)}</small>}
                </td>
                <td>{r.detail}</td>
                <td>
                  {handler(r) ? (
                    <button onClick={() => follow(r)}>{handler(r)}</button>
                  ) : assign ? (
                    <button onClick={() => assign(r)}>Assign review</button>
                  ) : (
                    'Unassigned'
                  )}
                  {r.split && r.order && inspect && (
                    <button onClick={() => inspect(r.order!)}>Inspect split</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list.length && <p>No matching checks.</p>}
    </section>
  );
}
