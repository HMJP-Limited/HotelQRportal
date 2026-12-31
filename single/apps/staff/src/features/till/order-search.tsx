import { WalletCards } from 'lucide-react';
import { orderSearchLabels } from '../assisted-orders/order-label-search.js';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Results } from '../../desktop/my-orders.js';
import { api } from '../../lib/api.js';
import { PaymentOrderDetails } from './order-details.js';
import { ModifiedOrderLabel } from '../assisted-orders/order-change-history.js';
import { OrderSavingsLabels } from './order-savings.js';
import type { TillPeriod, TillView } from './view-options.js';

const stateLabels = {
  paid: 'Paid',
  pending: 'Not Paid',
  partial: 'Partially paid',
  owner: 'Executive Order',
  no_charge: 'No charge',
};

export function TillOrderSearch({
  propertyId,
  outletId,
  actor,
  period,
  view,
  term,
  change,
}: {
  propertyId: string;
  outletId?: string;
  actor: string;
  period: TillPeriod;
  view: TillView;
  term: string;
  change: (value: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const navigate = useNavigate();
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearch(term.trim());
    }, 230);
    return () => clearTimeout(timer);
  }, [term]);
  const searching = !!term.trim();
  const query = useQuery({
    queryKey: ['till-order-search', actor, propertyId, outletId, period, search, page],
    enabled: searching && search === term.trim(),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        day: period,
        q: search,
        page: String(page),
        ...(outletId && { outletId }),
      });
      return api<Results>('/api/v1/staff/assisted-orders/till/' + propertyId + '?' + params, {
        signal,
      });
    },
    retry: false,
    refetchInterval: 15000,
  });
  const data = search === term.trim() ? query.data : undefined;
  const pages = data ? Math.ceil(data.total / data.pageSize) : 0;

  return (
    <section className="till-order-search assisted-panel" aria-label="Find Till orders">
      <div className="till-search-line">
        <label>
          <Search size={16} aria-hidden />
          <input
            aria-label="Search Till orders"
            type="search"
            maxLength={80}
            placeholder="Order, record ID, label, room, table or item"
            value={term}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <select
          aria-label="Search by order label"
          value={orderSearchLabels.find((s) => s.toLowerCase() === term.toLowerCase()) ?? ''}
          onChange={(e) => change(e.target.value)}
        >
          <option value="">All labels</option>
          {orderSearchLabels.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {searching && (
          <button type="button" className="ops-button" onClick={() => change('')}>
            <X size={15} aria-hidden /> Clear
          </button>
        )}
      </div>
      {searching && (
        <div className="till-search-results">
          <h2>Matching orders {data && <small>· {data.total}</small>}</h2>
          {query.isError && (
            <p role="alert">
              Orders could not be loaded.{' '}
              <button
                type="button"
                className="ops-button order-action action-payment"
                onClick={() => void query.refetch()}
              >
                Retry
              </button>
            </p>
          )}
          {!data && !query.isError && <p role="status">Finding orders…</p>}
          {data && !data.orders.length && (
            <p role="status">No orders match this search and period.</p>
          )}
          {data && !!data.orders.length && (
            <ul className="till-search-list" data-view={view}>
              {data.orders.map((order) => {
                const outlet =
                  order.registerOutletName ??
                  data.outlets.find((o) => o.id === order.outletId)?.name ??
                  'Outlet';
                const destination = order.room ? 'Room ' + order.room : order.table || 'Pickup';
                const total = order.totalMinor - (order.discountMinor ?? 0);
                const canCollect =
                  order.dueMinor > 0 &&
                  data.outlets.some((site) => site.id === order.outletId) &&
                  ['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(
                    order.paymentMethod,
                  ) &&
                  !['cancelled', 'voided', 'refunded', 'expired'].includes(order.status);
                return (
                  <li key={order.id}>
                    <details>
                      <summary>
                        <span>
                          <strong>
                            {destination} · {outlet}
                          </strong>
                          <small>
                            #{order.number}
                            {order.dailyNumber ? ' · Record ID ' + order.dailyNumber : ''}
                          </small>
                        </span>
                        <span className="till-search-order-labels">
                          {order.paymentState && (
                            <b data-payment={order.paymentState}>
                              {stateLabels[order.paymentState]}
                            </b>
                          )}
                          {order.split && <b>Split</b>}
                          {order.breakfast && <b>Breakfast</b>}
                          <OrderSavingsLabels bill={order} />
                          <ModifiedOrderLabel modified={order.modified} />
                        </span>
                      </summary>
                      <PaymentOrderDetails
                        bill={{ ...order, propertyId }}
                        detail={{
                          by: order.staffName ?? 'Guest / system',
                          placedAt: order.placedAt,
                          paidAt: order.paidAt,
                          postedAt: order.postedAt,
                          clockState: order.clockState,
                          zone: data.timeZone,
                          total,
                          items: order.items.map((item) => ({
                            ...item,
                            amount: item.linePriceMinor,
                          })),
                        }}
                      />
                      {canCollect && (
                        <button
                          type="button"
                          className="ops-button is-primary"
                          onClick={() =>
                            void navigate({
                              to: '/assisted-orders/cashier',
                              search: {
                                outletId: order.outletId,
                                bill: order.number,
                                collection:
                                  order.paymentMethod === 'cash_on_delivery' ? 'cash' : 'manual',
                              },
                            })
                          }
                        >
                          <WalletCards size={17} aria-hidden /> Pay
                        </button>
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
          {pages > 1 && (
            <div className="till-search-pager">
              <button
                type="button"
                aria-label="Previous orders"
                className="ops-button"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={16} aria-hidden />
              </button>
              <span>
                {page} / {pages}
              </span>
              <button
                type="button"
                aria-label="Next orders"
                className="ops-button"
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={16} aria-hidden />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
