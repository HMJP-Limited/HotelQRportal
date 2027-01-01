import { ExecutiveNotices, type RequestNotice } from '../features/executive-notices';
import { OrderTimes, type OrderTiming } from '../features/order-times';
import { RepeatAlert } from '../features/repeat-alert.js';
import { StockPrint } from './stock-print.js';
import { cashierAccess } from '@hotelqr/contracts';
import { ArrowLeftRight, WalletCards } from 'lucide-react';
import { OrderSearchHints } from '../features/assisted-orders/order-label-search.js';
import {
  ModifiedOrderLabel,
  OrderChangeHistory,
} from '../features/assisted-orders/order-change-history.js';
import { OrderSavingsLabels, type OrderSavings } from '../features/till/order-savings.js';
import { ShiftRanges, type OrderShiftRange } from '../features/till/shift-range.js';
import { SupportOrderActions } from '../features/staff-support.js';
import { OrderTransactionButton } from '../features/transactions.js';
import { BulkOutletMove } from '../features/assisted-orders/bulk-outlet-move.js';
import { MoveOutlet } from '../features/assisted-orders/move-outlet.js';
import { BillDetails, OutletAmounts, type SharedBill } from '../features/shared-bill.js';
import { SplitSales } from '../features/split-sales.js';
import { OrderBatch } from '../features/till/order-batch.js';
import { createPortal } from 'react-dom';
import { BulkMove, AssignmentRow, type Assignment } from '../features/assisted-orders/reassign.js';
import { OwnerRequest } from '@hotelqr/report-ui';
import { CorrectRecordedPayment } from '../features/till/recorded-method.js';
import { PaymentFilter, paymentLabels } from '../features/payment-filter.js';
import { PeriodPicker, rangeTimes, bounds, type Selection } from './report-period.js';
import { OrderNotes } from '../features/assisted-orders/order-notes.js';
import { EditUnpaid } from '../features/assisted-orders/edit-unpaid.js';
import { SummaryButton } from './daily-summary.js';
import { useNavigate } from '@tanstack/react-router';
import { methodNames, type Method } from '../features/assisted-orders/payment-result.js';
import type { StaffIdentity } from '../lib/auth.js';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { OrderStatusSchema } from '@hotelqr/contracts';
import {
  History,
  ChevronLeft,
  ChevronRight,
  Printer,
  RefreshCw,
  X,
  ReceiptText,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.js';
import { printPosOrder } from '../features/assisted-orders/order-document.js';
import './my-orders.css';

type Order = OrderTiming &
  Assignment &
  OrderSavings & {
    portion?: string;
    originOnly?: boolean;
    bill?: SharedBill;
    masterTotal?: number;
    sourceOutlet?: string;
    breakfast?: boolean;
    modified?: boolean;
    canViewChanges?: boolean;
    split?: boolean;
    id: string;
    number: string;
    dailyNumber?: string;
    financialRevision: number;
    diningCheckId?: string | null;
    outletId: string;
    registerOutletId?: string;
    registerOutletName?: string;
    table: string | null;
    room: string | null;
    placedAt: string;
    paidAt?: string | null;
    postedAt?: string | null;
    clockState?: string;
    status: string;
    dueMinor: number;
    paymentState?: 'owner' | 'paid' | 'pending' | 'partial' | 'no_charge' | null;
    paymentMethod: string;
    currency: string;
    totalMinor: number;
    originalTotalMinor?: number;
    voidMinor?: number;
    adjustmentMinor?: number;
    subtotalMinor: number;
    serviceChargeMinor: number;
    taxMinor: number;
    tipMinor: number | null;
    items: { quantity: number; name: string; linePriceMinor: number; status: string }[];
  };
export type Results = {
  executiveRequests?: RequestNotice[];
  propertyName: string;
  outlets: { id: string; name: string }[];
  orders: Order[];
  total: number;
  pageSize: number;
  timeZone: string;
  today: string;
  shifts?: OrderShiftRange[];
};
export function label(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1).replaceAll('_', ' ');
}
function Indicators({ order }: { order: Order }) {
  const paymentStateLabels = {
    pending: 'Not Paid',
    partial: 'Partially paid',
    paid: 'Paid',
    no_charge: 'No charge',
    owner: 'Executive Order',
  };
  const state =
    order.paymentState === 'owner' && order.executiveDecision ? null : order.paymentState;
  return (
    <>
      {order.breakfast && <span className="history-badge">Breakfast</span>}{' '}
      {order.split && <span className="history-badge">Split order</span>}
      <OrderSavingsLabels bill={order} />
      <ModifiedOrderLabel modified={order.modified} />
      {state && (
        <span
          className={
            'history-badge ' +
            (state === 'paid'
              ? 'payment-paid'
              : state === 'pending' || state === 'partial'
                ? 'payment-pending'
                : '')
          }
        >
          {paymentStateLabels[state]}
        </span>
      )}
    </>
  );
}
export function place(o: Pick<Order, 'table' | 'room'>) {
  if (o.table) return /^table\b/i.test(o.table) ? o.table : 'Table ' + o.table;
  if (o.room) return /^room\b/i.test(o.room) ? o.room : 'Room ' + o.room;
  return 'Pickup';
}
export function price(
  o: Pick<Order, 'currency' | 'totalMinor' | 'discountMinor'>,
  amount = o.totalMinor - (o.discountMinor ?? 0),
) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: o.currency }).format(
    amount / 100,
  );
}
export function MyOrders({
  propertyId,
  user,
  close,
}: {
  propertyId: string;
  user: StaffIdentity;
  close: () => void;
}) {
  const [notice, notify] = useState('');
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(''), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  const userId = user.id;
  const navigate = useNavigate();

  const list = useRef<HTMLDivElement>(null);
  const [selected, select] = useState('');
  const [page, setPage] = useState(1);
  const [dates, setDates] = useState<Selection>({ kind: 'shift' });
  const [today, updateToday] = useState('');
  const range = bounds(dates, today);
  const fixed =
    dates.kind === 'shift' ||
    dates.kind === 'last_shift' ||
    dates.kind === 'today' ||
    dates.kind === 'all';
  const day = fixed ? dates.kind : range.start;
  const invalid = !fixed && !!range.error;
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [outlet, setOutlet] = useState('');
  const [method, setMethod] = useState('');
  const [status, setStatus] = useState('');
  const [catalog, setCatalog] = useState<Results['outlets']>([]);

  function reset() {
    select('');
    setPage(1);
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      if (search.trim() !== query) {
        setQuery(search.trim());
        reset();
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [search, query]);
  const params = new URLSearchParams({ day, page: String(page) });
  if (['week', 'month', 'range'].includes(dates.kind)) params.set('through', range.end);
  for (const [key, v] of Object.entries(rangeTimes(dates))) params.set(key, v);
  if (query) params.set('q', query);
  if (outlet) params.set('outletId', outlet);
  if (method) params.set('paymentMethod', method);
  if (status) params.set('status', status);
  const key = params.toString();
  const transferFilters = Object.fromEntries(
    [...params].filter(([name]) => name !== 'page' && name !== 'pageSize'),
  );
  const result = useQuery({
    enabled: !invalid,
    queryKey: ['personal-orders', userId, propertyId, key],
    queryFn: ({ signal }) =>
      api<Results>(
        '/api/v1/staff/assisted-orders/history/' + encodeURIComponent(propertyId) + '?' + key,
        { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) },
      ),
    gcTime: 0,
    retry: false,
    refetchInterval: 15000,
  });
  const data = invalid || result.isError ? undefined : result.data;
  useEffect(() => {
    if (!data) return;
    setCatalog(data.outlets);
    updateToday(data.today);
    if (page > 1 && !data.orders.length)
      setPage(Math.max(1, Math.ceil(data.total / data.pageSize)));
  }, [data, page]);
  useEffect(() => {
    list.current?.scrollTo(0, 0);
  }, [key]);
  const order = data?.orders.find((o) => o.id === selected) ?? data?.orders[0];
  const print = useMutation({
    mutationFn: (o: Order) => printPosOrder(o.outletId, o.id),
    retry: false,
  });

  const outletName = (o: Order) =>
    o.registerOutletName ?? data?.outlets.find((a) => a.id === o.outletId)?.name ?? 'Outlet';
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const denied = result.error instanceof ApiError && [401, 403].includes(result.error.status);
  const collect =
    order &&
    !order.portion &&
    order.dueMinor > 0 &&
    ['cash_on_delivery', 'manual_pos', 'manual_transfer'].includes(order.paymentMethod);
  const cashier =
    order &&
    user.roles.some(
      (r) =>
        cashierAccess(r) &&
        r.propertyId === propertyId &&
        (!r.outletId || r.outletId === order.outletId),
    );

  return (
    <section
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close();
      }}
      className="pos-history history-page"
      aria-labelledby="history-title"
    >
      <header>
        <History size={25} />
        <div>
          <h2 id="history-title">My orders</h2>
          <small>Your assigned orders{data ? ' · ' + data.timeZone : ''}</small>
        </div>
        <SummaryButton
          propertyId={propertyId}
          outletId={outlet || undefined}
          range={
            dates.kind === 'range'
              ? { ...dates, anchor: range.start, through: range.end }
              : undefined
          }
          lastShift={day === 'last_shift' ? (data?.shifts?.[0]?.shiftId ?? 'latest') : undefined}
        />
        <StockPrint {...{ propertyId, userId, outlet, notify }} />
        <PeriodPicker
          times
          label="Order"
          value={dates}
          today={today}
          options={['shift', 'last_shift', 'today', 'day', 'week', 'month', 'range', 'all']}
          change={(v) => {
            setDates(v);
            reset();
          }}
        />
        <button
          aria-label="Refresh my orders"
          disabled={invalid || result.isFetching}
          onClick={() => void result.refetch()}
        >
          <RefreshCw size={17} />
        </button>
        <button aria-label="Close my orders" onClick={close}>
          <X size={20} />
        </button>
      </header>
      {(dates.kind === 'shift' || dates.kind === 'last_shift') && data?.shifts && (
        <ShiftRanges ranges={data.shifts} zone={data.timeZone} />
      )}
      {notice &&
        createPortal(
          <button type="button" className="ops-button assignment-notice" onClick={() => notify('')}>
            <span role="status">{notice}</span>
            <X size={16} />
          </button>,
          document.body,
        )}
      <div className="history-filters">
        <input
          type="search"
          aria-label="Search my orders"
          list="personal-order-search-labels"
          placeholder="Order, record ID, room, table, label or item"
          maxLength={80}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <OrderSearchHints id="personal-order-search-labels" />
        <select
          aria-label="Filter by outlet"
          value={outlet}
          onChange={(e) => {
            setOutlet(e.target.value);
            reset();
          }}
        >
          <option value="">All my outlets</option>
          {catalog.map((o) => (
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
            reset();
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
          change={(value) => {
            setMethod(value);
            reset();
          }}
        />
      </div>
      <ExecutiveNotices rows={data?.executiveRequests} />
      {invalid ? null : result.isError ? (
        <div className="history-empty" role="alert">
          {denied
            ? 'You no longer have access to these orders.'
            : 'Could not load orders. Check your connection.'}
          <button onClick={() => void result.refetch()}>Try again</button>
        </div>
      ) : !data ? (
        <div className="history-empty" role="status">
          Loading your orders…
        </div>
      ) : !order ? (
        <div className="history-empty" role="status">
          <ReceiptText size={38} />
          <b>
            {day === 'last_shift' && !data?.shifts?.length
              ? 'No previous shift recorded for this selection.'
              : (day === 'today' || day === 'shift' || day === 'last_shift') &&
                  !query &&
                  !status &&
                  !method &&
                  !outlet
                ? day === 'shift' || day === 'last_shift'
                  ? 'No sales credited to you in this shift range.'
                  : 'No sales credited to you today.'
                : 'No matching orders'}
          </b>
          <button
            onClick={() => {
              setDates({ kind: 'all' });
              setSearch('');
              setQuery('');
              setOutlet('');
              setStatus('');
              setMethod('');
              reset();
            }}
          >
            Show all my orders
          </button>
        </div>
      ) : (
        <div className="history-body">
          <div className="history-results">
            <div className="history-list" ref={list} aria-label="Matching orders">
              {data.orders.map((o) => (
                <button key={o.id} aria-pressed={o.id === order.id} onClick={() => select(o.id)}>
                  <span>
                    <b>
                      {place(o)} · {outletName(o)} <Indicators order={o} />
                    </b>
                    <small>
                      {o.portion && <b>{o.portion} · </b>}
                      <span className="desk-id">#{o.number}</span> ·{' '}
                      {paymentLabels[o.paymentMethod as Method] ?? label(o.paymentMethod)}
                    </small>
                    <OrderTimes order={o} zone={data?.timeZone} />
                    <OutletAmounts bill={o.bill} money={(value) => price(o, value)} />
                  </span>
                  <span>
                    {(o.bill || o.masterTotal != null) && <small>Order total</small>}
                    <b>{price(o, o.bill?.total ?? o.masterTotal)}</b>
                    <small className="history-badge">{label(o.status)}</small>
                  </span>
                </button>
              ))}
            </div>
            <footer>
              <span>
                {data.total} {data.total === 1 ? 'order' : 'orders'}
              </span>
              <div className="bulk-order-actions" role="group" aria-label="Bulk order actions">
                <OrderBatch
                  propertyId={propertyId}
                  data={{ ...data, orders: data.orders.filter((o) => !o.portion) }}
                  disabled={result.isFetching || search.trim() !== query}
                />
                <BulkMove
                  key={key}
                  mine
                  propertyId={propertyId}
                  disabled={result.isFetching || search.trim() !== query}
                  onSuccess={notify}
                  orders={data.orders.map((order) => ({
                    order,
                    amount: price(order),
                    location: place(order) + ' · ' + outletName(order),
                  }))}
                />
                <BulkOutletMove
                  key={'outlet:' + key}
                  propertyId={propertyId}
                  data={data}
                  filters={transferFilters}
                  view="mine"
                  disabled={result.isFetching || search.trim() !== query}
                  onSuccess={notify}
                />
              </div>
              {pages > 1 && (
                <div className="history-pager">
                  <button
                    aria-label="Previous orders"
                    disabled={page === 1}
                    onClick={() => {
                      select('');
                      setPage(page - 1);
                    }}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  {page} / {pages}
                  <button
                    aria-label="Next orders"
                    disabled={page >= pages}
                    onClick={() => {
                      select('');
                      setPage(page + 1);
                    }}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              )}
            </footer>
          </div>
          <section key={order.id} className="history-detail" aria-label="Order details">
            <div className="history-lines">
              <small>
                {outletName(order)}
                <OrderTimes order={order} zone={data?.timeZone} />
              </small>
              <h3>
                {place(order)} <Indicators order={order} />{' '}
                <span className="history-badge">{label(order.status)}</span>
              </h3>
              <RepeatAlert
                key={order.id}
                property={propertyId}
                id={order.id}
                number={order.number}
              />
              <strong className="desk-id">#{order.number}</strong>
              {order.portion && (
                <small>
                  Portion {order.portion} · Guest bill {price(order, order.masterTotal)}
                </small>
              )}
              {order.dailyNumber && (
                <div>
                  <span className="record-label">Record ID:</span>{' '}
                  <span className="desk-id">{order.dailyNumber}</span>
                </div>
              )}
              {order.canViewChanges && (
                <OrderChangeHistory
                  key={order.id}
                  propertyId={propertyId}
                  orderId={order.id}
                  zone={data.timeZone}
                  view="history"
                />
              )}
              <MoveOutlet
                key={order.id + (order.registerOutletId ?? order.outletId)}
                propertyId={propertyId}
                order={order}
                onSuccess={notify}
              />
              <AssignmentRow
                propertyId={propertyId}
                order={order}
                location={place(order) + ' · ' + outletName(order)}
                amount={price(order)}
                mine
                disabled={search.trim() !== query || result.isFetching}
                onSuccess={notify}
              />
              {order.bill ? (
                <BillDetails bill={order.bill} money={(v) => price(order, v)} />
              ) : (
                <ul>
                  {order.items.map((item, i) => (
                    <li key={i}>
                      <span>
                        {item.quantity} × {item.name}
                        {item.status === 'voided' ? ' (voided)' : ''}
                      </span>
                      <b>{price(order, item.linePriceMinor)}</b>
                    </li>
                  ))}
                </ul>
              )}
              <dl>
                {!!order.voidMinor && (
                  <>
                    <dt>Original {order.portion ? 'portion' : 'total'}</dt>
                    <dd>{price(order, order.originalTotalMinor)}</dd>
                    <dt>Voided</dt>
                    <dd>{price(order, -order.voidMinor)}</dd>
                  </>
                )}
                <dt>{order.voidMinor ? 'Adjusted subtotal' : 'Subtotal'}</dt>
                <dd>{price(order, order.subtotalMinor)}</dd>
                <dt>
                  {order.paymentMethod === 'owner_internal' && !order.taxMinor
                    ? 'VAT not charged'
                    : 'VAT included'}
                </dt>
                <dd>{price(order, order.taxMinor)}</dd>
                <dt>Service charge</dt>
                <dd>{price(order, order.serviceChargeMinor)}</dd>
                {!!order.tipMinor && (
                  <>
                    <dt>Tip</dt>
                    <dd>{price(order, order.tipMinor)}</dd>
                  </>
                )}
                {!!order.promotionMinor && (
                  <div>
                    <dt>{order.promotionName ?? 'Promotion'} included</dt>
                    <dd>{price(order, -order.promotionMinor)}</dd>
                  </div>
                )}
                {!!order.discountMinor && (
                  <>
                    <dt>Discount</dt>
                    <dd>{price(order, -order.discountMinor)}</dd>
                  </>
                )}
                {!!order.adjustmentMinor && (
                  <>
                    <dt>Other credits</dt>
                    <dd>{price(order, -order.adjustmentMinor)}</dd>
                  </>
                )}
                <dt>
                  {order.portion
                    ? order.originOnly
                      ? 'Routed bill'
                      : 'My portion'
                    : order.voidMinor
                      ? 'Adjusted order total'
                      : 'Order total'}
                </dt>
                <dd>{price(order)}</dd>
              </dl>
              <small>
                Payment method ·{' '}
                {order.paymentMethod === 'owner_internal'
                  ? paymentLabels.owner_internal
                  : (methodNames[order.paymentMethod as Method] ?? label(order.paymentMethod))}
              </small>
              {collect &&
                !order.breakfast &&
                !order.voidMinor &&
                !order.adjustmentMinor &&
                order.dueMinor === order.totalMinor &&
                order.currency === 'NGN' &&
                ['placed', 'accepted', 'preparing'].includes(order.status) &&
                user.roles.some(
                  (r) =>
                    r.propertyId === propertyId &&
                    ['manager', 'property_admin', 'group_admin'].includes(r.role) &&
                    (!r.outletId || (r.outletId === order.outletId && r.role !== 'group_admin')),
                ) && (
                  <OwnerRequest
                    request={api}
                    operator={userId}
                    propertyId={propertyId}
                    guestOrder={order.id}
                    expected={order.totalMinor}
                    financialRevision={order.financialRevision}
                    orderLabel={order.number + ' · ' + place(order) + ' · ' + outletName(order)}
                    done={() => void result.refetch()}
                  />
                )}
              <div className="order-tools">
                {!['voided', 'cancelled', 'expired', 'refunded'].includes(order.status) &&
                  order.paymentMethod !== 'owner_internal' && (
                    <SupportOrderActions
                      property={propertyId}
                      number={order.number}
                      convertible={
                        !!collect &&
                        !order.breakfast &&
                        !order.voidMinor &&
                        !order.adjustmentMinor &&
                        order.dueMinor === order.totalMinor &&
                        ['placed', 'accepted', 'preparing'].includes(order.status)
                      }
                    />
                  )}
                {collect &&
                  cashier &&
                  !order.voidMinor &&
                  !order.adjustmentMinor &&
                  order.dueMinor === order.totalMinor && (
                    <button
                      type="button"
                      className="ops-button order-icon"
                      title="Change payment method"
                      aria-label="Change payment method"
                      disabled={print.isPending || search.trim() !== query}
                      onClick={() => {
                        void navigate({
                          to: '/assisted-orders/cashier',
                          search: {
                            outletId: order.outletId,
                            bill: order.number,
                            collection:
                              order.paymentMethod === 'cash_on_delivery' ? 'cash' : 'manual',
                            editMethod: true,
                          },
                        });
                      }}
                    >
                      <ArrowLeftRight size={18} aria-hidden />
                    </button>
                  )}
                {!order.portion &&
                  order.dueMinor === 0 &&
                  ['manual_pos', 'manual_transfer'].includes(order.paymentMethod) &&
                  !['cancelled', 'voided', 'expired'].includes(order.status) && (
                    <CorrectRecordedPayment
                      key={order.id}
                      outletId={order.outletId}
                      propertyId={propertyId}
                      number={order.number}
                    />
                  )}
              </div>
              <div className="history-due">
                <span>Balance due</span>
                <strong>{price(order, order.dueMinor)}</strong>
              </div>
              {collect && !cashier && (
                <small>Ask the outlet cashier to record payment in Till (F6).</small>
              )}
            </div>
            <footer>
              {order.portion ? (
                <SplitSales
                  key={order.id}
                  property={propertyId}
                  label={
                    cashier && (order.bill?.remaining ?? order.dueMinor) > 0
                      ? 'Pay / Request void'
                      : 'Split order actions'
                  }
                  order={order.id}
                  site={order.outletId}
                />
              ) : (
                <OrderNotes outletId={order.outletId} reference={order.id} />
              )}
              {!order.portion &&
                order.totalMinor > 0 &&
                !order.voidMinor &&
                !order.adjustmentMinor &&
                order.dueMinor === order.totalMinor &&
                ['placed', 'accepted', 'preparing'].includes(order.status) && (
                  <EditUnpaid
                    outletId={order.outletId}
                    reference={order.id}
                    disabled={print.isPending || search.trim() !== query}
                  />
                )}
              {(!order.portion || (order.sourceOutlet && order.canViewChanges)) && (
                <OrderTransactionButton
                  key={order.id}
                  property={propertyId}
                  operator={userId}
                  site={{
                    id: order.sourceOutlet ?? order.outletId,
                    name: order.portion ? 'Original bill' : outletName(order),
                  }}
                  number={order.number}
                  disabled={print.isPending || search.trim() !== query}
                />
              )}
              {!order.portion && order.dueMinor > 0 && !!order.discountMinor && (
                <OrderTransactionButton
                  key={order.id + '-discount'}
                  property={propertyId}
                  operator={userId}
                  site={{
                    id: order.sourceOutlet ?? order.outletId,
                    name: order.portion ? 'Original bill' : outletName(order),
                  }}
                  number={order.number}
                  correctDiscount
                />
              )}
              {print.variables?.id === order.id && (print.isError || print.isSuccess) && (
                <small role={print.isError ? 'alert' : 'status'}>
                  {print.error?.message ?? print.data}
                </small>
              )}
              {!order.portion && (
                <button
                  className="order-action action-print"
                  disabled={print.isPending || search.trim() !== query}
                  onClick={() => print.mutate(order)}
                >
                  <Printer size={18} />
                  {print.isPending ? 'Printing…' : 'Print'}
                </button>
              )}
              {collect && cashier && (
                <button
                  className="order-action action-payment"
                  disabled={print.isPending || search.trim() !== query}
                  onClick={() => {
                    void navigate({
                      to: '/assisted-orders/cashier',
                      search: {
                        outletId: order.outletId,
                        bill: order.number,
                        collection: order.paymentMethod === 'cash_on_delivery' ? 'cash' : 'manual',
                      },
                    });
                  }}
                >
                  <WalletCards size={17} aria-hidden /> Pay
                </button>
              )}
            </footer>
          </section>
        </div>
      )}
    </section>
  );
}
