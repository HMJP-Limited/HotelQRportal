import { SplitReview, supervisorOnly } from '../features/supervision.js';
import { ReasonField } from '@hotelqr/report-ui';
import { splitAccess } from '../lib/portal-policy.js';
import { Link, redirect } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  AlarmClock,
  ChefHat,
  UserRoundSearch,
  Wallet,
  ArrowUpRight,
  RefreshCw,
} from 'lucide-react';
import { currentUser } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { splitPages, type SplitPagePath } from '../lib/split-pages.js';
import { Preparation, type Ticket } from './preparation.js';
import { elapsed } from './shared-bill.js';
import { SplitSales, SalesPanel, type Sale } from './split-sales.js';
import './split-hub.css';

const base = (p: string) => '/api/v1/staff/pos-operations/' + p;
const money = (v: number, c = 'NGN') =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: c }).format(v / 100);
export function checkSplit(path: SplitPagePath, p: string) {
  const user = currentUser();
  if (!user) throw redirect({ to: '/login' });
  if (!p) {
    const first = user.roles.find((r) => splitAccess(user, r.propertyId, path));
    if (first)
      throw redirect({ to: path, search: { propertyId: first.propertyId }, replace: true });
  }
  if (!p || !splitAccess(user, p, path)) throw redirect({ to: '/' });
}
function useWork(p: string, day = '', site = '') {
  const u = currentUser()!;
  const root = base(p);
  const tickets = useQuery({
    queryKey: ['split-work', u.id, p, day],
    queryFn: () => api<{ tickets: Ticket[] }>(root + '/tickets?' + new URLSearchParams({ day })),
    refetchInterval: day ? false : 15000,
    gcTime: 0,
  });
  const sales = useQuery({
    queryKey: ['split-work-sales', u.id, p, day, site],
    enabled: splitAccess(u, p, '/split-sales'),
    queryFn: () =>
      api<{ rows: Sale[] }>(
        root + '/sales?' + new URLSearchParams({ ...(day && { day }), ...(site && { site }) }),
      ),
    refetchInterval: day ? false : 20000,
    gcTime: 0,
  });
  const list = (tickets.data?.tickets ?? []).filter(
    (t) => t.destination !== t.source && (!site || [t.destination, t.source].includes(site)),
  );
  const rows = (sales.data?.rows ?? []).filter((r) => r.active);
  return {
    list,
    rows,
    open: list.filter((t) => !t.archived_at && !['ready', 'cancelled'].includes(t.stage)),
    missing: rows.filter((r) => !r.name),
    unpaid: rows.filter((r) => r.due > 0),
    error: sales.isError || tickets.isError,
    loading: tickets.isLoading || sales.isLoading,
    refresh: () => {
      void tickets.refetch();
      if (sales.isEnabled) void sales.refetch();
    },
  };
}
export function SplitReminder({ property, site }: { property: string; site?: string }) {
  const { open, missing, unpaid, error } = useWork(property, '', site);
  if (error)
    return <p role="alert">Split status unavailable. Check Split orders before handover.</p>;
  if (!site && !missing.length && !open.some((t) => t.level >= 4)) return null;
  const link = missing.length ? '/split-unassigned' : '/split-dashboard';
  return (
    <div className="split-note">
      <Link to={link} search={{ propertyId: property }}>
        Split orders · {missing.length} unassigned · {open.length} unfinished · {unpaid.length}{' '}
        unpaid portions {open.some((t) => t.level >= 4) ? '· Management attention required' : ''} ↗
      </Link>
      {site && (
        <details>
          <summary>Review split handover</summary>
          {open.map((t) => (
            <p key={t.id}>
              {t.number} · {t.receiving} · {t.section} · {t.stage}
            </p>
          ))}
          {[...new Set([...missing, ...unpaid])].map((r) => (
            <p key={r.id}>
              {r.code} · {r.outlet} · {r.name || 'Unassigned'} · {money(r.due, r.currency)} due
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
export function SplitHub({ path, property: p }: { path: SplitPagePath; property: string }) {
  const user = currentUser()!;
  if (
    supervisorOnly(p) &&
    ['/split-dashboard', '/split-incoming', '/split-outgoing'].includes(path)
  )
    return <SplitReview property={p} direction={path} />;
  const title = splitPages.find((i) => i.to === path)!.label;
  if (path === '/split-incoming' || path === '/split-outgoing')
    return <Preparation property={p} user={user.id} page initialMode={path.slice(7)} />;
  if (
    path === '/split-actions' ||
    path === '/split-sales' ||
    path === '/split-unassigned' ||
    path === '/split-collections'
  )
    return (
      <main className="split-hub">
        <SalesPanel
          property={p}
          inline={title}
          initialFilter={
            path === '/split-unassigned' ? 'missing' : path === '/split-collections' ? 'due' : ''
          }
          initialDay=""
          close={() => {}}
        />
      </main>
    );
  if (path === '/split-reconciliation') return <Review p={p} />;
  return <Overview p={p} report={path === '/split-reports'} />;
}
function Overview({ p, report }: { p: string; report: boolean }) {
  const u = currentUser()!;
  const [day, setDay] = useState(
    report
      ? new Intl.DateTimeFormat('sv-SE', {
          timeZone: u.grantProperties?.find((o) => o.id === p)?.timeZone || 'Africa/Lagos',
        }).format(new Date())
      : '',
  );
  const { list, rows, open, missing, unpaid, error, loading, refresh } = useWork(p, day);
  const sites = [
    ...new Set([...list.map((t) => t.receiving), ...rows.map((s) => s.outlet)]),
  ].sort();
  const sum = (items: Sale[], field: 'net' | 'due' | 'paid') =>
    money(
      items.reduce((n, s) => n + s[field], 0),
      items[0]?.currency,
    );
  const finance = splitAccess(u, p, '/split-sales');
  const attention = open
    .filter((t) => t.level >= 2)
    .sort((a, b) => b.level - a.level || b.seconds - a.seconds);
  const metrics = [
    { label: 'Unfinished tickets', value: open.length, icon: ChefHat, to: '/split-orders' },
    {
      label: 'Escalated',
      value: open.filter((t) => t.level >= 2).length,
      icon: AlarmClock,
      to: '/split-orders',
    },
    ...(finance
      ? [
          {
            label: 'Unassigned portions',
            value: missing.length,
            icon: UserRoundSearch,
            to: '/split-unassigned',
          },
          { label: 'Balance due', value: sum(unpaid, 'due'), icon: Wallet, to: '/split-sales' },
        ]
      : []),
  ] as const;
  return (
    <main className="split-hub">
      <header>
        <div>
          <small>SPLIT ORDERS / {day ? 'HISTORY' : 'LIVE'}</small>
          <h1>{report ? 'Split reports' : 'Split dashboard'}</h1>
        </div>
        {report && (
          <input
            type="date"
            aria-label="Order date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        )}
        <button onClick={refresh}>
          <RefreshCw size={16} /> Refresh
        </button>
      </header>
      {loading ? (
        <p>Loading tickets…</p>
      ) : error ? (
        <p role="alert">Unable to load split orders. Refresh to retry.</p>
      ) : (
        <>
          <div className="split-metrics">
            {metrics.map((m) => (
              <Link key={m.label} to={m.to as SplitPagePath} search={{ propertyId: p }}>
                <m.icon size={20} />
                <span>{m.label}</span>
                <strong>{m.value}</strong>
              </Link>
            ))}
          </div>
          {!report && (
            <nav>
              {splitPages
                .filter((v) => v.to !== '/split-dashboard' && splitAccess(u, p, v.to))
                .map((v) => (
                  <Link key={v.to} to={v.to} search={{ propertyId: p }}>
                    <v.icon size={17} />
                    {v.label}
                    <ArrowUpRight size={14} />
                  </Link>
                ))}
            </nav>
          )}
          <section className="urgent-board">
            <header>
              <h2>Attention required · {attention.length}</h2>
              <span>Highest escalation first</span>
            </header>
            {!attention.length && <p>No escalated tickets.</p>}
            {attention.map((t) => (
              <div key={t.id} data-priority={t.level}>
                <strong>
                  <AlarmClock size={16} />
                  {elapsed(t.seconds)}
                </strong>
                <div>
                  <b>
                    {t.location} · {t.section}
                  </b>
                  <small>#{t.number}</small>
                </div>
                <div>
                  {t.origin} → <b>{t.receiving}</b>
                  <small>{t.stage}</small>
                </div>
                <span>{['', '', 'Supervisor', 'Manager', 'Management'][t.level]}</span>
                {finance && t.order_id && (
                  <SplitSales property={p} order={t.order_id} label="Review" />
                )}
              </div>
            ))}
          </section>
          <section>
            <h2>Outlet performance</h2>
            <p>
              {day
                ? 'Includes settled portions for the selected order date.'
                : 'Live tickets and open or unassigned portions across dates.'}{' '}
              Only records in your access scope are shown.
            </p>
            <div>
              <table>
                <thead>
                  <tr>
                    <th>Outlet</th>
                    <th>Received</th>
                    <th>Ready</th>
                    <th>Avg. acceptance</th>
                    <th>Avg. preparation</th>
                    {finance && (
                      <>
                        <th>Sales</th>
                        <th>Paid</th>
                        <th>Due</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sites.map((name) => {
                    const tickets = list.filter(
                      (t) => t.receiving === name && t.stage !== 'cancelled' && !t.archived_at,
                    );
                    const sales = rows.filter((r) => r.outlet === name);
                    function average(
                      from: 'waiting_since' | 'accepted_at',
                      to: 'accepted_at' | 'ready_at',
                    ) {
                      const times = tickets
                        .flatMap((t) =>
                          t[from] && t[to] ? [Date.parse(t[to]!) - Date.parse(t[from]!)] : [],
                        )
                        .filter((v) => v >= 0);
                      return times.length
                        ? (times.reduce((n, v) => n + v, 0) / times.length / 60000).toFixed(1) +
                            ' min'
                        : '—';
                    }
                    return (
                      <tr key={name}>
                        <th>{name}</th>
                        <td>{tickets.length}</td>
                        <td>{tickets.filter((t) => t.stage === 'ready').length}</td>
                        <td>{average('waiting_since', 'accepted_at')}</td>
                        <td>{average('accepted_at', 'ready_at')}</td>
                        {finance && (
                          <>
                            <td>{sum(sales, 'net')}</td>
                            <td>{sum(sales, 'paid')}</td>
                            <td>{sum(sales, 'due')}</td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!sites.length && <p>No split activity in this view.</p>}
          </section>
          {report && (
            <section>
              <h2>Staff sales credit</h2>
              <div>
                <table>
                  <thead>
                    <tr>
                      <th>Staff</th>
                      <th>Outlet</th>
                      <th>Portion</th>
                      <th>Sales</th>
                      <th>Paid</th>
                      <th>Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s.id}>
                        <th>{s.name || 'Unassigned'}</th>
                        <td>{s.outlet}</td>
                        <td>{s.code}</td>
                        <td>{money(s.net, s.currency)}</td>
                        <td>{money(s.paid, s.currency)}</td>
                        <td>{money(s.due, s.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
type Candidate = {
  id: string;
  stamp: string;
  number: string;
  total: number;
  currency: string;
  sections: string[];
  missing: boolean;
  open: boolean;
  canArchive: boolean;
};
function Review({ p }: { p: string }) {
  const url = base(p) + '/reconciliation';
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [url, currentUser()?.id],
    queryFn: () => api<Candidate[]>(url),
    gcTime: 0,
    retry: false,
  });
  const [entry, pick] = useState<{ item: Candidate; mode: 'archive' | 'allocate' }>();
  const [busy, lock] = useState(false),
    [message, say] = useState('');
  return (
    <main className="split-hub">
      <header>
        <div>
          <small>SPLIT ORDERS / REVIEW</small>
          <h1>Reconciliation</h1>
        </div>
        <button disabled={busy} onClick={() => void query.refetch()}>
          Refresh
        </button>
      </header>
      <p>
        Review fully paid POS and bank transfers. Confirm fulfilment before archiving. Allocations
        affect outlet reports and preserve the original payment and stock history.
      </p>
      {message && <p role="status">{message}</p>}
      {entry && (
        <form
          key={entry.item.id + entry.mode}
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const reason = String(new FormData(e.currentTarget).get('reason') || '').trim();
            lock(true);
            say('');
            try {
              await api(url, {
                method: 'POST',
                body: JSON.stringify({
                  id: entry.item.id,
                  stamp: entry.item.stamp,
                  mode: entry.mode,
                  reason,
                  verified: true,
                }),
              });
              pick(undefined);
              say('Review recorded.');
              await client.invalidateQueries();
            } catch (err) {
              say(err instanceof Error ? err.message : 'Could not confirm. Refresh the list.');
            } finally {
              lock(false);
            }
          }}
        >
          <h2>
            {entry.mode === 'archive' ? 'Archive waiting tickets' : 'Allocate historical sales'} ·{' '}
            {entry.item.number}
          </h2>
          <p>
            {money(entry.item.total, entry.item.currency)} · {entry.item.sections.join(' · ')}
          </p>
          <label>
            <input type="checkbox" required />{' '}
            {entry.mode === 'archive'
              ? 'I confirmed service is complete and these tickets can leave the live queue.'
              : 'I verified the receiving outlets. New portions will require staff review.'}
          </label>
          <ReasonField
            category="split"
            aria-label="Reason"
            required
            minLength={5}
            maxLength={200}
            name="reason"
            placeholder="Reason for correction"
          />
          <button type="button" disabled={busy} onClick={() => pick(undefined)}>
            Cancel
          </button>{' '}
          <button disabled={busy}>
            Confirm {entry.mode === 'archive' ? 'archive' : 'allocation'}
          </button>
        </form>
      )}
      {query.isError ? (
        <p role="alert">Review unavailable. Check your permissions.</p>
      ) : query.isLoading ? (
        <p>Loading…</p>
      ) : !query.data?.length ? (
        <p>No paid tickets need review.</p>
      ) : (
        query.data.map((c) => (
          <section key={c.id}>
            <h2>
              {c.number} · {money(c.total, c.currency)}
            </h2>
            <p>{c.sections.join(' · ')}</p>
            {c.missing &&
              (c.open ? (
                <button disabled={!!entry} onClick={() => pick({ item: c, mode: 'allocate' })}>
                  Review allocation
                </button>
              ) : (
                <span>Closed day · contact Finance</span>
              ))}{' '}
            {c.canArchive && (
              <button disabled={!!entry} onClick={() => pick({ item: c, mode: 'archive' })}>
                Review archive
              </button>
            )}
          </section>
        ))
      )}
    </main>
  );
}
