import { TransactionPanel } from './transactions.js';
import { CorrectRecordedPayment } from './till/recorded-method.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { OrderStatusSchema } from '@hotelqr/contracts';
import { RefreshCw } from 'lucide-react';
import { api, ApiError } from '../lib/api.js';
import { currentUser, type StaffIdentity } from '../lib/auth.js';
import { type Results, label, place, price } from '../desktop/my-orders.js';
import { PaymentFilter, paymentLabels } from './payment-filter.js';
import { PeriodPicker, bounds, type Selection } from '../desktop/report-period.js';
import './all-orders.css';

export function managedProperties(user: StaffIdentity | null | undefined) {
  return [
    ...new Set(
      user?.roles
        .filter(
          (r) =>
            r.role === 'manager' ||
            r.role === 'property_admin' ||
            (r.role === 'group_admin' && !r.outletId),
        )
        .map((r) => r.propertyId),
    ),
  ];
}
export function AllOrders() {
  const user = currentUser();
  const properties = managedProperties(user);
  const [selection, pick] = useState('');
  const id = properties.includes(selection) ? selection : properties[0];
  const names = useQuery({
    queryKey: ['order-property-names', user?.id],
    queryFn: () => api<{ id: string; name: string }[]>('/api/v1/admin/properties'),
    enabled:
      properties.length > 1 &&
      !!user?.roles.some((r) => ['property_admin', 'group_admin'].includes(r.role) && !r.outletId),
    retry: false,
  });
  if (!id || !user) return <p role="alert">You do not have access to order history.</p>;
  return (
    <section className="order-register">
      <div className="register-bar">
        <div>
          <h1>All orders</h1>
          <p>
            Guest and staff orders from your authorised outlets. Expand an order to review the bill
            or manage it.
          </p>
        </div>
        {properties.length > 1 && (
          <select aria-label="Property" value={id} onChange={(e) => pick(e.target.value)}>
            {properties.map((p) => (
              <option value={p} key={p}>
                {names.data?.find((x) => x.id === p)?.name ?? 'Property · ' + p.slice(0, 8)}
              </option>
            ))}
          </select>
        )}
      </div>
      <Register key={user.id + id} actor={user.id} property={id} />
    </section>
  );
}
function Register({ actor, property }: { actor: string; property: string }) {
  const [managed, manage] = useState<{ number: string; site: { id: string; name: string } }>();
  const [search, setSearch] = useState(''),
    [q, setQuery] = useState(''),
    [method, setMethod] = useState(''),
    [outlet, setOutlet] = useState(''),
    [status, setStatus] = useState(''),
    [page, move] = useState(1);
  const [dates, period] = useState<Selection>({ kind: 'all' });
  const [options, remember] =
    useState<Pick<Results, 'today' | 'timeZone' | 'outlets' | 'propertyName'>>();
  const range = bounds(dates, options?.today ?? '');
  const day = dates.kind === 'today' || dates.kind === 'all' ? dates.kind : range.start;
  const invalid = dates.kind !== 'today' && dates.kind !== 'all' && !!range.error;
  const params = new URLSearchParams({ day, page: String(page) });
  if (q) params.set('q', q);
  if (method) params.set('paymentMethod', method);
  if (outlet) params.set('outletId', outlet);
  if (status) params.set('status', status);
  if (['range', 'week', 'month'].includes(dates.kind)) params.set('through', range.end);
  const key = params.toString();
  const result = useQuery({
    queryKey: ['management-orders', actor, property, key],
    queryFn: ({ signal }) =>
      api<Results>(
        '/api/v1/staff/assisted-orders/all/' + encodeURIComponent(property) + '?' + key,
        { signal },
      ),
    enabled: !invalid,
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  const data = result.data;
  useEffect(() => {
    const timer = setTimeout(() => {
      if (search.trim() !== q) {
        setQuery(search.trim());
        move(1);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [search, q]);
  useEffect(() => {
    if (data) {
      const { today, outlets, timeZone, propertyName } = data;
      remember({ today, outlets, timeZone, propertyName });
      if (page > 1 && !data.orders.length) move(Math.max(1, Math.ceil(data.total / data.pageSize)));
    }
  }, [data, page]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const denied = result.error instanceof ApiError && [401, 403].includes(result.error.status);
  return (
    <>
      {managed && (
        <TransactionPanel
          property={property}
          operator={actor}
          sites={[managed.site]}
          initialNumber={managed.number}
          close={() => manage(undefined)}
        />
      )}
      <section className="register-controls">
        <div className="register-bar">
          <strong>
            {options?.propertyName} {options && ' · ' + options.timeZone}
          </strong>
          <PeriodPicker
            label="Order"
            value={dates}
            today={options?.today ?? ''}
            options={['all', 'today', 'day', 'week', 'month', 'range']}
            change={(v) => {
              period(v);
              move(1);
            }}
          />
          <button
            className="ops-button"
            disabled={invalid || result.isFetching}
            onClick={() => void result.refetch()}
          >
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
        <div className="register-filters">
          <input
            type="search"
            maxLength={80}
            aria-label="Find orders"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Order, room or table"
          />
          <select
            aria-label="Filter by outlet"
            value={outlet}
            onChange={(e) => {
              setOutlet(e.target.value);
              move(1);
            }}
          >
            <option value="">All outlets</option>
            {options?.outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              move(1);
            }}
          >
            <option value="">All statuses</option>
            {OrderStatusSchema.options.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
          <PaymentFilter
            value={method}
            change={(m) => {
              setMethod(m);
              move(1);
            }}
          />
          <button
            className="ops-button"
            onClick={() => {
              setSearch('');
              setQuery('');
              period({ kind: 'all' });
              setMethod('');
              setOutlet('');
              setStatus('');
              move(1);
            }}
          >
            Reset filters
          </button>
        </div>
      </section>
      {invalid ? null : result.isError ? (
        <p role="alert">
          {denied
            ? 'Access to these orders is unavailable.'
            : 'Could not load orders. Select Refresh to try again.'}
        </p>
      ) : !data ? (
        <LoadingSkeleton label="Loading orders…" />
      ) : (
        <>
          <div className="register-bar">
            <strong role="status">
              {data.total} matching {data.total === 1 ? 'order' : 'orders'}
            </strong>
            <span>
              Page {page} of {pages}
            </span>
          </div>
          {!data.total && <p>No orders match these filters.</p>}
          <div className="register-entries">
            {data.orders.map((o) => (
              <details key={o.id}>
                <summary>
                  <strong>
                    #{o.number}
                    <small>
                      {new Date(o.placedAt).toLocaleString('en-GB', { timeZone: data.timeZone })}
                    </small>
                  </strong>
                  <span>
                    {data.outlets.find((x) => x.id === o.outletId)?.name}
                    <small>{place(o)}</small>
                  </span>
                  <span className="register-status">{label(o.status)}</span>
                  <span>
                    {paymentLabels[o.paymentMethod as keyof typeof paymentLabels] ??
                      label(o.paymentMethod)}
                  </span>
                  <strong>{price(o)}</strong>
                </summary>
                <div className="register-bill">
                  <div>
                    <button
                      className="ops-button"
                      onClick={() =>
                        manage({
                          number: o.number,
                          site: {
                            id: o.outletId,
                            name:
                              data.outlets.find((x) => x.id === o.outletId)?.name ??
                              'Selected outlet',
                          },
                        })
                      }
                    >
                      Manage order
                    </button>{' '}
                    <CorrectRecordedPayment
                      propertyId={property}
                      outletId={o.outletId}
                      number={o.number}
                    />
                    {o.items.map((i, n) => (
                      <p key={n}>
                        <span>
                          {i.quantity} × {i.name} · {label(i.status)}
                        </span>
                        <b>{price(o, i.linePriceMinor)}</b>
                      </p>
                    ))}
                  </div>
                  <div>
                    {(
                      [
                        ['Subtotal', o.subtotalMinor],
                        ['VAT included', o.taxMinor],
                        ['Service charge', o.serviceChargeMinor],
                        ['Tip', o.tipMinor ?? 0],
                        ['Total', o.totalMinor],
                        ...(['voided', 'cancelled'].includes(o.status)
                          ? []
                          : [['Balance due', o.dueMinor]]),
                      ] as [string, number][]
                    ).map(([k, v]) => (
                      <p key={k}>
                        {k}
                        <b>{price(o, v)}</b>
                      </p>
                    ))}
                  </div>
                </div>
              </details>
            ))}
          </div>
          {pages > 1 && (
            <nav className="register-bar" aria-label="Order pages">
              <button className="ops-button" disabled={page <= 1} onClick={() => move(page - 1)}>
                Previous
              </button>
              <button
                className="ops-button"
                disabled={page >= pages}
                onClick={() => move(page + 1)}
              >
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </>
  );
}
