import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import './print-register.css';

type Job = {
  job: string;
  requestId: string;
  team: string;
  station: string;
  state: string;
  canReview: boolean;
  created: string;
  original: boolean;
  ordinal: number;
};
type Entry = {
  id: string;
  number: string;
  teams: string;
  currency: string;
  total: number;
  services: string;
  cash: string;
  captured: string;
  refunds: string;
  payouts: string;
  postings: string | null;
};
type Fetcher = <T>(path: string, init?: RequestInit) => Promise<T>;

export function PrintRegister({ api, path, lead }: { api: Fetcher; path: string; lead: boolean }) {
  const [open, setOpen] = useState(false),
    [sales, setSales] = useState(false),
    [page, go] = useState(1),
    [busy, setBusy] = useState(false),
    [error, tell] = useState('');
  const ledger = lead && sales;
  const url = path + (ledger ? '/ledger?days=30&' : '/jobs?') + 'page=' + page;
  const rows = useQuery({
    queryKey: ['service-register', url],
    queryFn: () => api<(Job | Entry)[]>(url),
    enabled: open,
    refetchInterval: open ? 30000 : false,
  });
  async function review(row: Job, action: 'confirmed' | 'missing') {
    if (
      busy ||
      !window.confirm(
        action === 'confirmed'
          ? 'Confirm you saw this copy on paper?'
          : 'Confirm this copy did not print after checking the printer and queue?',
      )
    )
      return;
    setBusy(true);
    tell('');
    try {
      const r = await api<{ state: string }>(path + '/result', {
        method: 'POST',
        body: JSON.stringify({ job: row.job, request: row.requestId, team: row.team, action }),
      });
      if (r.state !== action) tell('Another operator reviewed this job first.');
      await rows.refetch();
    } catch {
      tell('Review could not be saved. Refresh before trying again.');
    } finally {
      setBusy(false);
    }
  }
  function exportRows() {
    if (!rows.data?.length) return;
    const line = (cells: unknown[]) =>
      cells
        .map((x) => {
          const v = String(x ?? '');
          return '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"';
        })
        .join(',');
    const csv = [
      line(Object.keys(rows.data[0]!)),
      ...rows.data.map((r) => line(Object.values(r))),
    ].join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download =
      (ledger ? 'service-sales-minor-units' : 'department-jobs') + '-' + page + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <details className="service-register" onToggle={(ev) => setOpen(ev.currentTarget.open)}>
      <summary>Print control centre{lead ? ' and service ledger' : ''}</summary>
      {open && (
        <>
          <div className="sr-controls">
            {lead && (
              <button
                type="button"
                onClick={() => {
                  go(1);
                  setSales(!sales);
                }}
              >
                {ledger ? 'View print jobs' : 'View service ledger'}
              </button>
            )}
            <button type="button" onClick={() => void rows.refetch()}>
              Refresh
            </button>
            <button type="button" disabled={!rows.data?.length} onClick={exportRows}>
              Export page · CSV
            </button>
          </div>
          <p>
            {ledger
              ? 'Last 30 days. Each row is an order, including any non-service items. Check room postings separately. CSV amounts use minor units.'
              : 'Each tracked ticket shows its last reported state. Check the paper before confirming a copy. Submitted means the printer received a job.'}
          </p>
          {rows.isPending && (
            <div className="sr-loading" role="status" aria-label="Loading register" />
          )}
          {(rows.isError || error) && <p role="alert">{error || 'Unable to load the register.'}</p>}
          {!rows.isError && rows.data?.length === 0 && <p>No records on this page.</p>}
          <div className="sr-grid">
            {rows.data?.map((r) => {
              if ('number' in r) {
                const fmt = (n: number | string) =>
                  new Intl.NumberFormat(undefined, {
                    style: 'currency',
                    currency: r.currency,
                  }).format(Number(n) / 100);
                const balance =
                  r.total -
                  Number(r.captured) -
                  Number(r.cash) +
                  Number(r.refunds) +
                  Number(r.payouts);
                return (
                  <article key={r.id}>
                    <strong>
                      {r.number} · {r.teams}
                    </strong>
                    <span>
                      Service lines {fmt(r.services)} · Total {fmt(r.total)}
                    </span>
                    <span>
                      Cash {fmt(r.cash)} · Captured {fmt(r.captured)}
                    </span>
                    <span>
                      Refunds {fmt(r.refunds)} · Payouts {fmt(r.payouts)}
                    </span>
                    <strong>Difference {fmt(balance)}</strong>
                    {r.postings && (
                      <span>
                        PMS · {r.postings} ({r.currency} minor units)
                      </span>
                    )}
                  </article>
                );
              }
              return (
                <article key={r.job}>
                  <strong>
                    {r.team} · {r.station}
                  </strong>
                  <span>
                    Request {r.requestId.slice(0, 8)} · Job {r.job.slice(0, 8)}
                  </span>
                  <span>{new Date(r.created).toLocaleString()}</span>
                  <strong>
                    {r.original ? 'Original' : 'Copy'} {r.ordinal} · {r.state}
                  </strong>
                  {r.canReview && !['confirmed', 'missing'].includes(r.state) && (
                    <div className="sr-controls">
                      <button
                        disabled={busy}
                        type="button"
                        onClick={() => void review(r, 'confirmed')}
                      >
                        Paper confirmed
                      </button>
                      <button
                        disabled={busy}
                        type="button"
                        onClick={() => void review(r, 'missing')}
                      >
                        No output
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          <div className="sr-controls">
            <button type="button" disabled={page === 1} onClick={() => go(page - 1)}>
              Previous
            </button>
            Page {page}
            <button type="button" disabled={rows.data?.length !== 25} onClick={() => go(page + 1)}>
              Next
            </button>
          </div>
        </>
      )}
    </details>
  );
}
