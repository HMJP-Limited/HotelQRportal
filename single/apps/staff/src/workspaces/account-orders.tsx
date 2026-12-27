import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../lib/api.js';
import './account-orders.css';

type Row = {
  id: string;
  number: string;
  record?: string;
  at: string;
  outlet: string;
  destination: string;
  status: string;
  method: string;
  total: number;
  originalTotal?: number;
  voided?: number;
  discount?: number;
  currency: string;
  tax: number;
  service: number;
  paid: number;
  due: number;
  state: string | null;
  modified: boolean;
  items: { name: string; quantity: number; amount: number; status: string }[];
  request?: {
    kind: string;
    amount: number | null;
    reason: string;
    state: string;
    requested: string;
    by: string;
    decision?: string;
    decided?: string;
    open: boolean;
  };
};
type Result = {
  checks?: { number: string; issues: string[]; count: number }[];
  timeZone: string;
  count: number;
  size: number;
  rows: Row[];
};
export function orderPath(propertyId: string, outlet: string, view: string) {
  return (
    '/api/v1/admin/finance/orders?' +
    new URLSearchParams({ propertyId, ...(outlet && { outletId: outlet }), view })
  );
}
function words(text: string) {
  return text.replaceAll('_', ' ');
}
export function AccountOrders({
  user,
  p,
  outlet,
  view,
}: {
  user: string;
  p: string;
  outlet: string;
  view: string;
}) {
  const all = view === 'all-orders';
  const [page, turn] = useState(1),
    [q, search] = useState(''),
    [history, setHistory] = useState('0');
  const orders = all || history === 'modified';
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ['account-orders', p, user, outlet, view, page, q, history],
    queryFn: () =>
      api<Result>(
        orderPath(p, outlet, view) + '&' + new URLSearchParams({ page: String(page), q, history }),
      ),
    refetchInterval: 30000,
    retry: false,
  });
  const data = list.data;
  const when = (s: string) =>
    new Date(s).toLocaleString('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: data?.timeZone,
    });
  return (
    <div className="ao-ledger">
      <p>
        {all
          ? 'Review order items, payments and balances across all dates.'
          : view === 'refund-requests'
            ? 'Review requested refunds and their outcomes.'
            : 'Review requests for voids, cancellations, Executive orders and other adjustments.'}{' '}
        {data?.timeZone}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          turn(1);
          search(String(new FormData(e.currentTarget).get('q') || '').trim());
        }}
      >
        <input
          aria-label="Find order"
          name="q"
          placeholder="Order, record, room, table or item"
          maxLength={100}
        />
        <button type="submit" className="primary">
          <Search size={16} />
          Search
        </button>
        {!all && (
          <select
            aria-label="Request status"
            value={history}
            onChange={(e) => {
              turn(1);
              setHistory(e.target.value);
            }}
          >
            <option value="0">Outstanding requests</option>
            <option value="1">All requests</option>
            {view === 'order-changes' && <option value="modified">Modified orders</option>}
          </select>
        )}
        <button
          type="reset"
          className="secondary"
          onClick={() => {
            search('');
            turn(1);
            setHistory('0');
          }}
        >
          Reset
        </button>
        <button
          type="button"
          className="secondary"
          aria-label="Refresh orders"
          onClick={() => {
            void list.refetch();
            void client.invalidateQueries({ queryKey: ['account-order-counts', p, outlet, user] });
          }}
        >
          <RefreshCw size={16} />
        </button>
      </form>
      {list.isError ? (
        <p role="alert">Unable to load this register. Check outlet access and refresh.</p>
      ) : !data ? (
        <p>Loading records…</p>
      ) : (
        <>
          {all && data.checks && (
            <details className="ao-checks">
              <summary>Reconciliation · {data.checks[0]?.count ?? 0} orders to review</summary>
              <p>
                All service dates in the selected outlet scope. Original records are preserved.{' '}
                {data.checks.length
                  ? 'Select an order to investigate. Showing the latest 25 at most.'
                  : 'No discrepancies detected.'}
              </p>
              {data.checks.map((c) => (
                <p key={c.number}>
                  <button
                    className="secondary"
                    onClick={() => {
                      search(c.number);
                      turn(1);
                    }}
                  >
                    {c.number}
                  </button>{' '}
                  {c.issues.join(' · ')}
                </p>
              ))}
            </details>
          )}
          <header>
            <strong>
              {data.count} {orders ? 'orders' : 'requests'}
            </strong>
            <span>
              Page {page} of {Math.max(1, Math.ceil(data.count / data.size))}
            </span>
            <button
              className="secondary"
              aria-label="Previous page"
              disabled={page === 1}
              onClick={() => turn(page - 1)}
            >
              <ChevronLeft />
            </button>
            <button
              className="secondary"
              aria-label="Next page"
              disabled={page * data.size >= data.count}
              onClick={() => turn(page + 1)}
            >
              <ChevronRight />
            </button>
          </header>
          {!data.rows.length && <p>No matching {orders ? 'orders' : 'requests'}.</p>}
          {data.rows.map((r) => {
            const money = (v: number) =>
              new Intl.NumberFormat('en-NG', { style: 'currency', currency: r.currency }).format(
                v / 100,
              );
            const a = r.request;
            return (
              <details key={r.id}>
                <summary>
                  <span>
                    <strong>{r.number}</strong>
                    <small>
                      {r.outlet} · {r.destination}
                      {r.record ? ' · ID ' + r.record : ''}
                    </small>
                  </span>
                  <span>
                    {a ? words(a.kind) : words(r.status)}
                    <small>{when(a?.requested ?? r.at)}</small>
                  </span>
                  <span>
                    <b>
                      {a
                        ? words(a.state)
                        : r.state === 'pending'
                          ? 'Not paid'
                          : r.state === 'owner'
                            ? 'Executive'
                            : words(r.state || r.status)}
                    </b>
                    <small>{a ? a.by : r.modified ? 'Modified' : ''}</small>
                  </span>
                  <span>
                    {a && a.amount == null ? '—' : money(a?.amount ?? r.total)}
                    <small>{a ? 'Requested' : 'Order total'}</small>
                  </span>
                </summary>
                <section>
                  {a && (
                    <div>
                      <p>
                        <strong>
                          {words(a.kind)} · {a.by}
                        </strong>{' '}
                        · {when(a.requested)}
                      </p>
                      <p>{a.reason || 'No reason recorded'}</p>
                      {a.decided && (
                        <p>
                          Reviewed {when(a.decided)} · {a.decision || words(a.state)}
                        </p>
                      )}
                    </div>
                  )}
                  <p>
                    {when(r.at)} · {words(r.status)} ·{' '}
                    {r.method === 'owner_internal' ? 'Executive Account' : words(r.method)}
                  </p>
                  {r.items.map((item, i) => (
                    <p key={i}>
                      <strong>
                        {item.quantity} × {item.name}
                      </strong>{' '}
                      · {words(item.status)} · {money(item.amount)}
                    </p>
                  ))}
                  {!!r.voided && (
                    <p>
                      Original total {money(r.originalTotal!)} · Voided {money(-r.voided)}
                    </p>
                  )}
                  {!!r.discount && <p>Discount {money(-r.discount)}</p>}
                  <p>
                    VAT {money(r.tax)} · Service {money(r.service)} · Total {money(r.total)}
                  </p>
                  {r.state !== 'owner' && (
                    <strong>
                      Net collected {money(r.paid)} · Balance {money(r.due)}
                    </strong>
                  )}
                </section>
              </details>
            );
          })}
        </>
      )}
    </div>
  );
}
