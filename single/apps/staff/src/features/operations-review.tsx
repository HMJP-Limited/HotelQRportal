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
  const [page, updatePage] = useState({ search, limit: 25 });
  const limit = page.search === search ? page.limit : 25;
  const extend = (size: number) => updatePage({ search, limit: size });
  const matched = rows.filter((r) =>
    [r.subject, r.detail, r.order, r.category, r.group, handler(r)]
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
  const active = filters.includes(group) ? group : 'All';
  const list = subset(active).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
  const amount = (currency: string, value: number) =>
    currency +
    ' ' +
    (value / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const totals = new Map<string, number>();
  for (const r of list)
    if (r.currency && r.due) totals.set(r.currency, (totals.get(r.currency) ?? 0) + r.due);
  return (
    <section className="duty cross-review">
      <div className="cr-head">
        <div>
          <small>ALL DATES · LIVE</small>
          <h2>Cross-shift review</h2>
        </div>
        <p>
          Check service and payment separately. Assigning a review leaves charges, tickets and stock
          unchanged.
        </p>
      </div>
      <div className="cr-metrics" role="group" aria-label="Review filters">
        {filters.slice(0, 3).map((k) => (
          <button
            key={k}
            aria-pressed={active === k}
            onClick={() => {
              select(k);
              extend(25);
            }}
          >
            <span>{k === 'All' ? 'All checks' : k}</span>
            <strong>{subset(k).length}</strong>
          </button>
        ))}
      </div>
      <div className="duty-filter">
        {filters.slice(3).map((k) => (
          <button
            key={k}
            aria-pressed={active === k}
            onClick={() => {
              select(active === k ? 'All' : k);
              extend(25);
            }}
          >
            {k}
            <b>{subset(k).length}</b>
          </button>
        ))}
      </div>
      <h3 aria-live="polite">
        <span>
          {active} · {list.length} {list.length === 1 ? 'check' : 'checks'}
        </span>
        {Array.from(totals, ([c, n]) => (
          <span className="cr-balance" key={c}>
            {amount(c, n)} due
          </span>
        ))}
      </h3>
      {list.length > 0 && (
        <div className="cr-table">
          <table aria-label="Cross-shift checks">
            <thead>
              <tr>
                <th>Review</th>
                <th>Record</th>
                <th>Evidence and next action</th>
                <th>Follow-up</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={r.source} className={i >= limit ? 'cr-extra' : undefined}>
                  <td data-label="Review">
                    <b className={r.urgent ? 'due' : ''}>{r.group}</b>
                    {r.urgent && <small className="cr-priority">Priority</small>}
                  </td>
                  <td data-label="Record">
                    <b>{r.subject}</b>
                    {r.currency && !!r.due && (
                      <small className="cr-balance">{amount(r.currency, r.due)} due</small>
                    )}
                    {r.at && <small>{time(r.at)}</small>}
                  </td>
                  <td data-label="Evidence and next action">{r.detail}</td>
                  <td data-label="Follow-up">
                    {handler(r) ? (
                      <>
                        <button onClick={() => follow(r)}>{handler(r)}</button>
                        <span className="cr-print">{handler(r)}</span>
                      </>
                    ) : assign ? (
                      <>
                        <button onClick={() => assign(r)}>Assign review</button>
                        <span className="cr-print">Unassigned</span>
                      </>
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
      )}
      {list.length > limit && (
        <button className="cr-more" onClick={() => extend(limit + 25)}>
          Show more · {limit} of {list.length}
        </button>
      )}
      {!list.length && (
        <p className="ho-empty" role="status">
          {rows.length
            ? 'No matching checks. Try another filter or clear the search.'
            : 'No open checks across shifts.'}
        </p>
      )}
    </section>
  );
}
