import { RepeatAlert } from './repeat-alert.js';
import { PaidReversals } from './paid-reversals.js';
import { OrderSearchHints } from './assisted-orders/order-label-search.js';
import { ModifiedOrderLabel, OrderChangeHistory } from './assisted-orders/order-change-history.js';
import { OrderTransactionButton } from './transactions.js';
import { OrderSavingsLabels } from './till/order-savings.js';
import { SupportOrderActions } from './staff-support.js';
import { BulkOutletMove } from './assisted-orders/bulk-outlet-move.js';
import { MoveOutlet } from '../features/assisted-orders/move-outlet.js';
import { OrderBatch } from './till/order-batch.js';
import { BulkMove, AssignmentRow } from './assisted-orders/reassign.js';
import { useWorkspaceScope } from '../lib/workspace-scope.js';
import { TransactionPanel } from './transactions.js';
import { CorrectRecordedPayment } from './till/recorded-method.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { OrderStatusSchema } from '@hotelqr/contracts';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  DoorOpen,
  MapPin,
  ReceiptText,
  RefreshCw,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.js';
import { currentUser, type StaffIdentity } from '../lib/auth.js';
import { type Results, label, place, price } from '../desktop/my-orders.js';
import { PaymentFilter, paymentLabels } from './payment-filter.js';
import { PeriodPicker, rangeTimes, bounds, type Selection } from '../desktop/report-period.js';
import './all-orders.css';

export function managedProperties(user: StaffIdentity | null | undefined) {
  return [
    ...new Set(
      [
        ...(user?.roles ?? []),
        ...(user?.grants ?? [])
          .filter(
            (g) =>
              g.tasks.includes('orders.read') ||
              g.tasks.includes('orders.move_outlet') ||
              g.tasks.includes('orders.move_shift') ||
              g.tasks.includes('orders.reverse_request') ||
              g.tasks.includes('orders.reverse_approve'),
          )
          .map((g) => ({ role: 'manager', propertyId: g.propertyId, outletId: g.outletId })),
      ]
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
  useWorkspaceScope({ propertyId: id });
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
    <section className="order-register" aria-labelledby="register-title">
      <Register
        key={user.id + id}
        actor={user.id}
        property={id}
        propertyPicker={
          properties.length > 1 && (
            <label className="register-field">
              Property
              <select value={id} onChange={(e) => pick(e.target.value)}>
                {properties.map((p) => (
                  <option value={p} key={p}>
                    {names.data?.find((x) => x.id === p)?.name ?? 'Property · ' + p.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
          )
        }
      />
    </section>
  );
}

type Order = Results['orders'][number];
const pageSizes = [10, 20, 50, 100] as const;
type OrderSelection = { number: string; site: { id: string; name: string } };

function Register({
  actor,
  property,
  propertyPicker,
}: {
  actor: string;
  property: string;
  propertyPicker: React.ReactNode;
}) {
  const workspace = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchId = useId();
  const preview = useRef<HTMLElement>(null);
  const [wide, setWide] = useState(false);
  const [selectedId, selectOrder] = useState<string>();
  const [showDetail, setShowDetail] = useState(false);

  useEffect(() => {
    const node = workspace.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const isWide = entry.contentRect.width >= 900;
      setWide(isWide);
      if (isWide) setShowDetail(false);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const [managed, manage] = useState<OrderSelection>();
  const [moved, reportMove] = useState('');
  useEffect(() => {
    if (!moved) return;
    const hide = setTimeout(() => reportMove(''), 5500);
    return () => clearTimeout(hide);
  }, [moved]);
  const [search, setSearch] = useState(
      () => new URLSearchParams(window.location.search).get('order') || '',
    ),
    [q, setQuery] = useState(search),
    [method, setMethod] = useState(''),
    [outlet, setOutlet] = useState(''),
    [status, setStatus] = useState(''),
    [page, move] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [dates, period] = useState<Selection>({ kind: 'all' });
  const [options, remember] =
    useState<Pick<Results, 'today' | 'timeZone' | 'outlets' | 'propertyName'>>();
  const range = bounds(dates, options?.today ?? '');
  const day = dates.kind === 'today' || dates.kind === 'all' ? dates.kind : range.start;
  const invalid = dates.kind !== 'today' && dates.kind !== 'all' && !!range.error;
  const params = new URLSearchParams({ day, page: String(page), pageSize: String(pageSize) });
  if (q) params.set('q', q);
  if (method) params.set('paymentMethod', method);
  if (outlet) params.set('outletId', outlet);
  if (status) params.set('status', status);
  if (['range', 'week', 'month'].includes(dates.kind)) params.set('through', range.end);
  for (const [key, v] of Object.entries(rangeTimes(dates))) params.set(key, v);
  const key = params.toString();
  const transferFilters = Object.fromEntries(
    [...params].filter(([name]) => name !== 'page' && name !== 'pageSize'),
  );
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
  const data = invalid || result.isError ? undefined : result.data;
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
  const active =
    data?.orders.find((order) => order.id === selectedId) ?? (wide ? data?.orders[0] : undefined);
  const filtersApplied = !!(search || outlet || method || status || dates.kind !== 'all');
  const outletName = (order: Order) =>
    order.registerOutletName ??
    options?.outlets.find((item) => item.id === order.outletId)?.name ??
    'Outlet';
  const manageOrder = (order: Order) => {
    manage({
      number: order.number,
      site: {
        id: order.outletId,
        name:
          options?.outlets.find((item) => item.id === order.outletId)?.name ?? 'Original outlet',
      },
    });
  };
  const focusResults = () => heading.current?.focus();
  const changePage = (next: number) => {
    setShowDetail(false);
    selectOrder(undefined);
    move(next);
    focusResults();
  };
  const clearFilters = () => {
    setSearch('');
    setQuery('');
    period({ kind: 'all' });
    setMethod('');
    setOutlet('');
    setStatus('');
    changePage(1);
    searchInput.current?.focus();
  };
  const review =
    active && data ? (
      <>
        <RepeatAlert key={active.id} property={property} id={active.id} number={active.number} />
        <OrderDetails
          order={active}
          property={property}
          outlet={outletName(active)}
          timeZone={data.timeZone}
          manage={() => manageOrder(active)}
          onSuccess={reportMove}
        />
      </>
    ) : null;

  return (
    <>
      <header className="register-header">
        <div>
          {options && (
            <div className="register-context">
              <Building2 size={15} aria-hidden />
              <span>{options.propertyName}</span>
            </div>
          )}
          <h1 id="register-title">All orders</h1>
          <p>Find guest and staff orders, review bills, and manage payments and adjustments.</p>
        </div>
        <div className="register-header-actions">
          {propertyPicker}
          <PaidReversals property={property} onSuccess={reportMove} />
          <button
            type="button"
            className="ops-button register-button register-refresh"
            aria-label="Refresh orders"
            title="Refresh orders"
            disabled={invalid || result.isFetching}
            onClick={() => void result.refetch()}
          >
            <RefreshCw size={16} aria-hidden />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      <section className="register-controls" aria-label="Order search and filters">
        <div className="register-search-period">
          <div className="register-field">
            <label htmlFor={searchId}>Search orders</label>
            <div className="register-search">
              <Search size={18} aria-hidden />
              <input
                ref={searchInput}
                id={searchId}
                type="search"
                maxLength={80}
                aria-label="Find orders"
                list={searchId + '-labels'}
                value={search}
                onChange={(e) => {
                  setShowDetail(false);
                  setSearch(e.target.value);
                }}
                placeholder="Order, record ID, label, room or item"
              />
              <OrderSearchHints id={searchId + '-labels'} />
              {search && (
                <button
                  type="button"
                  aria-label="Clear order search"
                  onClick={() => {
                    setSearch('');
                    setQuery('');
                    changePage(1);
                    searchInput.current?.focus();
                  }}
                >
                  <X size={16} aria-hidden />
                </button>
              )}
            </div>
          </div>
          <div className="register-field" role="group" aria-label="Order date">
            <span>Order date</span>
            <PeriodPicker
              times
              label="Order"
              value={dates}
              today={options?.today ?? ''}
              options={['all', 'today', 'day', 'week', 'month', 'range']}
              change={(value) => {
                period(value);
                move(1);
              }}
            />
          </div>
        </div>
        <div className="register-filters">
          <label className="register-field">
            Outlet
            <select
              aria-label="Filter by outlet"
              value={outlet}
              onChange={(e) => {
                setOutlet(e.target.value);
                move(1);
              }}
            >
              <option value="">All outlets</option>
              {options?.outlets.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="register-field">
            Order status
            <select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                move(1);
              }}
            >
              <option value="">All statuses</option>
              {OrderStatusSchema.options.map((value) => (
                <option key={value} value={value}>
                  {label(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="register-field">
            Payment method
            <PaymentFilter
              emptyLabel="Any method"
              value={method}
              change={(value) => {
                setMethod(value);
                move(1);
              }}
            />
          </label>
          <button
            type="button"
            className="register-reset"
            disabled={!filtersApplied}
            onClick={clearFilters}
          >
            Reset filters
          </button>
        </div>
      </section>

      {moved && (
        <button
          className="ops-button assignment-notice"
          type="button"
          onClick={() => reportMove('')}
        >
          <span role="status">{moved}</span>
          <X size={16} aria-label="Dismiss" />
        </button>
      )}
      <div ref={workspace} className="register-workspace">
        <section
          className="register-results"
          aria-labelledby="register-results-title"
          aria-busy={result.isFetching}
        >
          <header className="register-results-header">
            <div>
              <h2 tabIndex={-1} ref={heading} id="register-results-title">
                Order history
              </h2>
              <p role="status">
                {data
                  ? `${data.total.toLocaleString()} matching ${data.total === 1 ? 'order' : 'orders'}`
                  : null}
              </p>
            </div>
            <div className="register-results-tools">
              {options && (
                <span
                  className="register-time-zone"
                  title="Orders are shown in the hotel’s local time"
                >
                  {options.timeZone}
                </span>
              )}
              <label className="register-field register-page-size">
                <span>Orders per page</span>
                <select
                  aria-label="Orders per page"
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    setShowDetail(false);
                    selectOrder(undefined);
                    move(1);
                  }}
                >
                  {pageSizes.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </header>
          {data && data.orders.length > 0 && (
            <div className="bulk-order-actions" role="group" aria-label="Bulk order actions">
              <OrderBatch propertyId={property} data={data} disabled={result.isFetching} />
              <BulkMove
                onSuccess={reportMove}
                key={key}
                propertyId={property}
                disabled={result.isFetching}
                orders={data.orders.map((order) => ({
                  order,
                  amount: price(order),
                  location: place(order) + ' · ' + outletName(order),
                }))}
              />
              <BulkOutletMove
                key={'outlet:' + key}
                propertyId={property}
                data={data}
                filters={transferFilters}
                view="management"
                disabled={result.isFetching || search.trim() !== q}
                onSuccess={reportMove}
              />
            </div>
          )}

          {invalid ? (
            <div className="register-message">
              <CalendarDays size={24} aria-hidden />
              <h3>Check the order dates</h3>
              <p>{range.error}</p>
            </div>
          ) : result.isError ? (
            <div className="register-message" role="alert">
              <ClipboardList size={24} aria-hidden />
              <h3>Orders unavailable</h3>
              <p>
                {denied
                  ? 'You do not have access to these orders.'
                  : 'The order list could not be loaded.'}
              </p>
              {!denied && (
                <button
                  type="button"
                  className="ops-button register-button"
                  onClick={() => void result.refetch()}
                >
                  Try again
                </button>
              )}
            </div>
          ) : !data ? (
            <div className="register-loading">
              <LoadingSkeleton label="Loading orders…" />
            </div>
          ) : !data.orders.length ? (
            <div className="register-message">
              <Search size={24} aria-hidden />
              <h3>{filtersApplied ? 'No matching orders' : 'No orders yet'}</h3>
              <p>
                {filtersApplied
                  ? 'Try a different order number, room, table, or filter.'
                  : 'Guest and staff orders will appear here.'}
              </p>
              {filtersApplied && (
                <button type="button" className="ops-button register-button" onClick={clearFilters}>
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="register-columns register-list-grid" aria-hidden="true">
                <span>Order / destination</span>
                <span>Status / payment</span>
                <span>Total</span>
                <span />
              </div>
              <ul className="register-entries">
                {data.orders.map((order) => (
                  <li key={order.id}>
                    <button
                      type="button"
                      className="register-order register-list-grid"
                      aria-current={wide && active?.id === order.id ? 'true' : undefined}
                      aria-haspopup={wide ? undefined : 'dialog'}
                      onClick={(event) => {
                        selectOrder(order.id);
                        if (!wide) setShowDetail(true);
                        else {
                          preview.current?.scrollTo({ top: 0 });
                          if (event.detail === 0) preview.current?.focus();
                        }
                      }}
                    >
                      <span className="register-order-identity">
                        <strong>#{order.number}</strong>
                        <span>
                          {outletName(order)} <span aria-hidden>·</span> {place(order)}
                        </span>
                        {order.staffName && <small>Credited to {order.staffName}</small>}
                        <span className="register-order-reference">
                          {order.dailyNumber && (
                            <span className="register-record-id">
                              Record ID <b>{order.dailyNumber}</b>
                            </span>
                          )}
                          <time dateTime={order.placedAt}>{orderTime(order, data.timeZone)}</time>
                        </span>
                      </span>
                      <span className="register-order-state">
                        <OrderStatus status={order.status} />
                        <span>{paymentName(order)}</span>
                      </span>
                      <strong className="register-amount">{price(order)}</strong>
                      <ChevronRight className="register-row-chevron" size={17} aria-hidden />
                      <OrderLabels order={order} />
                    </button>
                  </li>
                ))}
              </ul>
              <nav className="register-pagination" aria-label="Order pages">
                <span>
                  {(page - 1) * data.pageSize + 1}–{(page - 1) * data.pageSize + data.orders.length}{' '}
                  of {data.total.toLocaleString()}
                </span>
                <div>
                  <button
                    type="button"
                    className="ops-button"
                    aria-label="Previous page"
                    disabled={page <= 1}
                    onClick={() => changePage(page - 1)}
                  >
                    <ArrowLeft size={17} aria-hidden />
                  </button>
                  <span>
                    Page {page} of {pages}
                  </span>
                  <button
                    type="button"
                    className="ops-button"
                    aria-label="Next page"
                    disabled={page >= pages}
                    onClick={() => changePage(page + 1)}
                  >
                    <ArrowRight size={17} aria-hidden />
                  </button>
                </div>
              </nav>
            </>
          )}
        </section>

        {wide && review && (
          <aside
            className="register-preview"
            aria-label="Selected order"
            tabIndex={-1}
            ref={preview}
          >
            {review}
          </aside>
        )}
        {!wide && showDetail && review && (
          <OrderDialog close={() => setShowDetail(false)}>{review}</OrderDialog>
        )}
      </div>
      {managed && (
        <TransactionPanel
          property={property}
          operator={actor}
          sites={[managed.site]}
          initialNumber={managed.number}
          close={() => manage(undefined)}
        />
      )}
    </>
  );
}

function orderTime(order: Order, timeZone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(order.placedAt));
}

function paymentName(order: Order) {
  return (
    paymentLabels[order.paymentMethod as keyof typeof paymentLabels] ?? label(order.paymentMethod)
  );
}

function OrderStatus({ status }: { status: string }) {
  const tone = ['completed', 'completed_with_comp', 'delivered', 'ready'].includes(status)
    ? 'good'
    : ['cancelled', 'voided', 'refunded', 'expired'].includes(status)
      ? 'closed'
      : ['accepted', 'preparing', 'out_for_delivery', 'partial_void'].includes(status)
        ? 'progress'
        : 'neutral';
  return (
    <span className="register-status" data-tone={tone}>
      {label(status)}
    </span>
  );
}

const paymentLabelsByState = {
  paid: ['Paid', 'good'],
  pending: ['Not Paid', 'warning'],
  partial: ['Partially paid', 'warning'],
  owner: ['EXECUTIVE ORDER', 'neutral'],
  no_charge: ['No charge', 'neutral'],
} as const;

function OrderLabels({ order }: { order: Order }) {
  const payment = order.paymentState && paymentLabelsByState[order.paymentState];
  if (
    !payment &&
    !order.split &&
    !order.breakfast &&
    !order.modified &&
    !order.discountMinor &&
    !order.promotionMinor
  )
    return null;
  return (
    <span className="register-order-labels">
      {payment && <span data-tone={payment[1]}>{payment[0]}</span>}
      {order.split && <span data-tone="brand">Split</span>}
      {order.breakfast && <span>Breakfast</span>}
      <OrderSavingsLabels bill={order} />
      <ModifiedOrderLabel modified={order.modified} />
    </span>
  );
}

function OrderDetails({
  order,
  property,
  outlet,
  timeZone,
  manage,
  onSuccess,
}: {
  order: Order;
  property: string;
  outlet: string;
  timeZone: string;
  manage: () => void;
  onSuccess: (message: string) => void;
}) {
  const showBalance = !['cancelled', 'voided'].includes(order.status);
  const DestinationIcon = order.room && !order.table ? DoorOpen : MapPin;
  return (
    <article className="register-detail">
      <header className="register-detail-header">
        <div className="register-detail-mark">
          <ReceiptText size={22} aria-hidden />
        </div>
        <div>
          <h2>#{order.number}</h2>
          <time dateTime={order.placedAt}>{orderTime(order, timeZone)}</time>
        </div>
        <OrderStatus status={order.status} />
      </header>
      <dl className="register-detail-meta">
        <div>
          <dt>
            <Building2 size={15} aria-hidden /> Outlet
          </dt>
          <dd>{outlet}</dd>
          {order.registerOutletId && order.registerOutletId !== order.outletId && (
            <small>Payment recorded at the original outlet</small>
          )}
        </div>
        <div>
          <dt>
            <DestinationIcon size={15} aria-hidden /> Destination
          </dt>
          <dd>{place(order)}</dd>
        </div>
        <div>
          <dt>Payment method</dt>
          <dd>{paymentName(order)}</dd>
        </div>
        {order.dailyNumber && (
          <div>
            <dt>Record ID</dt>
            <dd>{order.dailyNumber}</dd>
          </div>
        )}
      </dl>
      {order.canViewChanges && (
        <OrderChangeHistory
          key={order.id}
          propertyId={property}
          orderId={order.id}
          zone={timeZone}
          view="all"
        />
      )}
      <PaidReversals
        key={'reverse' + order.id}
        property={property}
        order={order}
        onSuccess={onSuccess}
      />
      <MoveOutlet
        key={order.id + (order.registerOutletId ?? order.outletId)}
        propertyId={property}
        order={order}
        onSuccess={onSuccess}
      />
      <AssignmentRow
        onSuccess={onSuccess}
        key={order.id}
        order={order}
        propertyId={property}
        amount={price(order)}
        location={place(order) + ' · ' + outlet}
      />
      {showBalance &&
        order.paymentMethod !== 'owner_internal' &&
        !['expired', 'refunded'].includes(order.status) && (
          <SupportOrderActions
            property={property}
            number={order.number}
            convertible={
              !order.breakfast &&
              !order.voidMinor &&
              !order.adjustmentMinor &&
              order.dueMinor === order.totalMinor &&
              ['placed', 'accepted', 'preparing'].includes(order.status)
            }
          />
        )}
      {currentUser()?.roles.some(
        (r) =>
          r.propertyId === property &&
          (!r.outletId || r.outletId === order.outletId) &&
          ['manager', 'property_admin', 'group_admin'].includes(r.role),
      ) && (
        <div className="register-detail-actions">
          <button type="button" className="ops-button register-primary" onClick={manage}>
            <Settings2 size={16} aria-hidden /> Manage order
          </button>
          <CorrectRecordedPayment
            propertyId={property}
            outletId={order.outletId}
            number={order.number}
            buttonLabel="Correct payment method"
          />
        </div>
      )}
      {order.dueMinor > 0 && !!order.discountMinor && (
        <OrderTransactionButton
          property={property}
          operator={currentUser()!.id}
          site={{ id: order.outletId, name: outlet }}
          number={order.number}
          correctDiscount
        />
      )}
      <section className="register-items" aria-label="Order items">
        <h3>
          Order items <span>{order.items.reduce((total, line) => total + line.quantity, 0)}</span>
        </h3>
        {order.items.length ? (
          <ul>
            {order.items.map((item, index) => (
              <li key={index}>
                <span className="register-qty">{item.quantity}×</span>
                <span>
                  <strong>{item.name}</strong>
                  <small>{label(item.status)}</small>
                </span>
                <strong>{price(order, item.linePriceMinor)}</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p>No items on this order.</p>
        )}
      </section>
      <dl className="register-totals">
        {!!order.voidMinor && (
          <>
            <div>
              <dt>Original total</dt>
              <dd>{price(order, order.originalTotalMinor)}</dd>
            </div>
            <div className="register-void">
              <dt>Voided</dt>
              <dd>{price(order, -order.voidMinor)}</dd>
            </div>
          </>
        )}
        <div>
          <dt>{order.voidMinor ? 'Adjusted subtotal' : 'Subtotal'}</dt>
          <dd>{price(order, order.subtotalMinor)}</dd>
        </div>
        <div>
          <dt>
            {order.paymentMethod === 'owner_internal' && !order.taxMinor
              ? 'VAT not charged'
              : 'VAT included'}
          </dt>
          <dd>{price(order, order.taxMinor)}</dd>
        </div>
        <div>
          <dt>Service charge</dt>
          <dd>{price(order, order.serviceChargeMinor)}</dd>
        </div>
        <div>
          <dt>Tip</dt>
          <dd>{price(order, order.tipMinor ?? 0)}</dd>
        </div>
        {!!order.promotionMinor && (
          <div>
            <dt>{order.promotionName ?? 'Promotion'} included</dt>
            <dd>{price(order, -order.promotionMinor)}</dd>
          </div>
        )}
        {!!order.adjustmentMinor && (
          <div>
            <dt>Other credits</dt>
            <dd>{price(order, -order.adjustmentMinor)}</dd>
          </div>
        )}
        {!!order.discountMinor && (
          <div>
            <dt>Discount</dt>
            <dd>{price(order, -order.discountMinor)}</dd>
          </div>
        )}
        <div className="register-total">
          <dt>{order.voidMinor ? 'Adjusted order total' : 'Order total'}</dt>
          <dd>{price(order)}</dd>
        </div>
      </dl>
      {showBalance && (
        <div className="register-balance" data-due={order.dueMinor > 0}>
          <span>Balance due</span>
          <strong>{price(order, order.dueMinor)}</strong>
        </div>
      )}
    </article>
  );
}

function OrderDialog({ close, children }: { close: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="register-dialog"
      aria-label="Order details"
      onClose={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="register-dialog-bar">
        <button
          type="button"
          className="ops-button register-button"
          onClick={() => dialog.current?.close()}
        >
          <ArrowLeft size={17} aria-hidden /> Back to orders
        </button>
      </div>
      {children}
    </dialog>
  );
}
