import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import type { StoreData } from '../features/store-board.js';

type Row = StoreData['rows'][number];
export function AccountRegister({
  path,
  user,
  id,
  title,
  go,
  day,
}: {
  path: string;
  user: string;
  id: string;
  title: string;
  day: string;
  go: (page: string, record?: string) => void;
}) {
  const [search, find] = useState(''),
    [location, choose] = useState(''),
    [limit, more] = useState(50);
  const [period, set] = useState(''),
    [page, turn] = useState(0),
    [term, submit] = useState('');
  const ledger = useQuery({
    queryKey: ['account-ledger', user, path, period],
    queryFn: () => api<StoreData>(path + period),
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
  });
  const data = ledger.data;
  const journal = id === 'Journal' && !!data?.forms.some((f) => f.action === 'BankBatch');
  const history = useQuery({
    queryKey: ['account-history', user, path, period, page, term],
    enabled: journal,
    queryFn: () =>
      api<{ rows: Row[]; more: boolean }>(
        path +
          '?history=journal&page=' +
          page +
          '&search=' +
          encodeURIComponent(term) +
          (period ? '&' + period.slice(1) : ''),
      ),
    retry: false,
    gcTime: 0,
  });
  if (ledger.isError || history.isError)
    return <p role="alert">{ledger.error?.message || history.error?.message}</p>;
  if (!data || (journal && history.isPending)) return <p>Loading {title}…</p>;
  const entries = journal ? (history.data?.rows ?? []) : data.rows.filter((r) => r.section === id);
  const docs = data.records.filter((r) => r.open);
  const termLower = search.trim().toLowerCase();
  const rows = (
    id === 'Pending'
      ? docs.map((r) => ({
          date: r.date,
          location: r.location,
          product: r.product,
          detail: r.ref + ' · ' + r.kind,
          alert: r.state,
          record: r.id,
        }))
      : entries.map((r) => ({ ...r, record: '' }))
  ).filter(
    (r) =>
      (!location || r.location === location) &&
      (journal ||
        [r.date, r.location, r.product, r.detail, r.alert]
          .join(' ')
          .toLowerCase()
          .includes(termLower)),
  );
  return (
    <main className="rk">
      <h1>{title}</h1>
      {journal && (
        <form
          className="rk-tools"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            turn(0);
            submit(search.trim());
            set('?start=' + form.get('from') + '&end=' + form.get('through'));
          }}
        >
          <label>
            From
            <input
              name="from"
              type="date"
              max={day}
              defaultValue={new URLSearchParams(period).get('start') || day.slice(0, 7) + '-01'}
              required
            />
          </label>
          <label>
            Through
            <input
              name="through"
              type="date"
              max={day}
              defaultValue={new URLSearchParams(period).get('end') || day}
              required
            />
          </label>
          <button>Apply dates</button>
        </form>
      )}
      <form
        className="rk-tools"
        onSubmit={(e) => {
          e.preventDefault();
          turn(0);
          submit(search.trim());
        }}
      >
        <label>
          Search {title.toLowerCase()}
          <input type="search" value={search} onChange={(e) => find(e.target.value)} />
        </label>
        {journal ? (
          <button>Search journal</button>
        ) : (
          <label>
            Location
            <select value={location} onChange={(e) => choose(e.target.value)}>
              <option value="">All locations</option>
              {[
                ...new Set(
                  (id === 'Pending' ? docs : entries).map((r) => r.location).filter(Boolean),
                ),
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={() => go('actions')}>
          Accounting forms
        </button>
      </form>
      <div className="rk-card">
        <small>
          {journal ? 'Page ' + (page + 1) + ' · ' : ''}
          {rows.length} records · {data.property}
        </small>
        {rows.length ? (
          <div className="rk-table">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Entry</th>
                  <th>Location</th>
                  <th>Details</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((r, i) => (
                  <tr key={i}>
                    <td>{r.date}</td>
                    <td>
                      {r.record ? (
                        <button onClick={() => go('detail', r.record)}>
                          {r.product || r.detail}
                        </button>
                      ) : (
                        r.product
                      )}
                    </td>
                    <td>{r.location}</td>
                    <td>{r.detail}</td>
                    <td>{r.alert}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No matching records.</p>
        )}
        <div className="rk-tools">
          {limit < rows.length && <button onClick={() => more(limit + 50)}>Show more</button>}
          {journal && (
            <>
              <button disabled={!page} onClick={() => turn(page - 1)}>
                Previous
              </button>
              <button disabled={!history.data?.more} onClick={() => turn(page + 1)}>
                Next
              </button>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
