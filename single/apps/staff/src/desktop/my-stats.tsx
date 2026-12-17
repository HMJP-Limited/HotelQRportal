import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  PackageCheck,
  CircleX,
  ReceiptText,
  Truck,
  Utensils,
} from 'lucide-react';
import { api } from '../lib/api.js';
import type { StaffIdentity } from '../lib/auth.js';
import './my-stats.css';

type Stats = {
  from: string;
  to: string;
  timeZone: string;
  next: string | null;
  previous: string;
} & (
  | {
      kind: 'orders';
      total: number;
      fulfilled: number;
      cancelled: number;
      values: { currency: string; minor: number }[];
    }
  | { kind: 'service'; actions: Record<string, number> }
);
const periods = { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' };
const showDate = (s: string) =>
  new Date(s + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', dateStyle: 'medium' });

export function MyStats({
  propertyId,
  user,
  refresh,
}: {
  propertyId: string;
  user: StaffIdentity;
  refresh: number;
}) {
  const [period, choose] = useState('day');
  const [anchor, go] = useState('');
  const roles = user.roles.filter((r) => r.propertyId === propertyId);
  const orders = roles.some(
    (r) =>
      (r.role === 'group_admin' && !r.outletId) ||
      ASSISTED_ORDER_ROLES.some((role) => role === r.role),
  );
  const runner = roles.some((r) => r.role === 'runner');
  const kitchen = roles.some((r) => ['bar', 'kitchen'].includes(r.role));
  const enabled = orders || runner || kitchen;
  const query = useQuery({
    queryKey: ['personal-stats', user.id, propertyId, period, anchor, refresh],
    enabled,
    queryFn: ({ signal }) =>
      api<Stats>(
        '/api/v1/staff/assisted-orders/stats/' +
          encodeURIComponent(propertyId) +
          '?' +
          new URLSearchParams({ period, ...(anchor ? { anchor } : {}) }),
        { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) },
      ),
    refetchInterval: 30000,
    gcTime: 0,
    retry: false,
  });
  if (!enabled) return null;
  const data = query.isError ? undefined : query.data;
  const range = data
    ? showDate(data.from) +
      (data.from === data.to ? '' : ' – ' + showDate(data.to)) +
      ' · ' +
      data.timeZone
    : '';
  const cards =
    data?.kind === 'orders'
      ? [
          { name: 'Orders taken', value: data.total, detail: 'All statuses', Icon: ClipboardList },
          {
            name: 'Fulfilled',
            value: data.fulfilled,
            detail: 'Delivered or completed',
            Icon: PackageCheck,
          },
          {
            name: 'Cancelled or voided',
            value: data.cancelled,
            detail: 'Excluded from value',
            Icon: CircleX,
          },
          {
            name: 'Fulfilled value',
            value: data.values
              .map((v) =>
                new Intl.NumberFormat('en-NG', { style: 'currency', currency: v.currency }).format(
                  v.minor / 100,
                ),
              )
              .join(' · '),
            detail: 'Order totals, including charges',
            Icon: ReceiptText,
          },
        ]
      : data?.kind === 'service'
        ? [
            ...(kitchen
              ? [
                  {
                    name: 'Accepted',
                    value: data.actions.accepted ?? 0,
                    detail: 'Tickets accepted by you',
                    Icon: ClipboardList,
                  },
                  {
                    name: 'Ready',
                    value: data.actions.ready ?? 0,
                    detail: 'Marked ready by you',
                    Icon: Utensils,
                  },
                ]
              : []),
            ...(runner
              ? [
                  {
                    name: 'Dispatched',
                    value: data.actions.out_for_delivery ?? 0,
                    detail: 'Taken out by you',
                    Icon: Truck,
                  },
                  {
                    name: 'Delivered',
                    value: data.actions.delivered ?? 0,
                    detail: 'Handed over by you',
                    Icon: PackageCheck,
                  },
                ]
              : []),
          ]
        : [];
  return (
    <section className="pos-stats" aria-label="My activity">
      <div className="pos-stats-tools">
        <div>
          <h2>{orders ? 'My order activity' : 'My service activity'}</h2>
          <small>All assigned outlets · {orders ? 'By date placed' : 'By action date'}</small>
        </div>
        <div className="pos-stats-tabs">
          {Object.entries(periods).map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={period === id}
              onClick={() => {
                choose(id);
                go('');
              }}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="pos-stats-period">
        <button
          aria-label="Previous period"
          disabled={!data}
          onClick={() => data && go(data.previous)}
        >
          <ChevronLeft size={17} />
        </button>
        <b aria-live="polite">{range}</b>
        <button
          aria-label="Next period"
          disabled={!data?.next}
          onClick={() => data?.next && go(data.next)}
        >
          <ChevronRight size={17} />
        </button>
        {anchor && <button onClick={() => go('')}>Current {period}</button>}
      </div>
      {query.isError ? (
        <p role="alert">
          Your activity could not be loaded.{' '}
          <button onClick={() => void query.refetch()}>Retry</button>
        </p>
      ) : (
        <div className="pos-stat-cards" data-staff-widgets="" aria-busy={query.isPending}>
          {query.isPending
            ? Array.from({ length: 4 }, (_, i) => <article key={i} aria-hidden="true" />)
            : cards.map(({ name, value, detail, Icon }) => (
                <article key={name}>
                  <span>
                    {name}
                    <Icon aria-hidden size={18} />
                  </span>
                  <strong className={typeof value === 'string' ? 'stat-money' : ''}>{value}</strong>
                  <small>{detail}</small>
                </article>
              ))}
        </div>
      )}
    </section>
  );
}
