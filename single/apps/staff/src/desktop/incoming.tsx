import { OwnerRequest } from '@hotelqr/report-ui';
import { TonePicker } from './tone-picker.js';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { ASSISTED_ORDER_ROLES, checkoutLabels, type PaymentMethod } from '@hotelqr/contracts';
import {
  BellRing,
  Printer,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
  Check,
  CheckCheck,
  Utensils,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.js';
import { currentUser, type StaffIdentity } from '../lib/auth.js';
import type { useStaffOrderSound } from '../lib/use-staff-order-sound.js';
import { staffOutletName, type AlertOutlet } from '../lib/staff-alerts.js';
import { printPosOrder } from '../features/assisted-orders/order-document.js';
import { pos } from './bridge.js';
import './incoming.css';

type Ticket = {
  id: string;
  outletId: string;
  number: string;
  table: string | null;
  room: string | null;
  arrivedAt: string;
  placedAt: string;
  seen: boolean;
  items: { quantity: number; name: string }[];
};
const destination = (t: Ticket) => {
  if (t.table) return /^table\b/i.test(t.table) ? t.table : 'Table ' + t.table;
  if (t.room) return /^room\b/i.test(t.room) ? t.room : 'Room ' + t.room;
  return 'Pickup';
};

export function useIncoming(
  user: StaffIdentity,
  propertyId: string,
  outlets: AlertOutlet[],
  playOnce: (id: string) => void,
) {
  const enabled =
    !pos?.practice &&
    !!propertyId &&
    user.roles.some(
      (r) =>
        r.propertyId === propertyId &&
        (ASSISTED_ORDER_ROLES.some((role) => role === r.role) ||
          (r.role === 'group_admin' && !r.outletId)),
    );
  const client = useQueryClient();
  const key = ['pos-incoming', user.id, propertyId];
  const path = '/api/v1/staff/mobile/inbox/incoming/' + encodeURIComponent(propertyId);
  const feed = useQuery({
    queryKey: key,
    enabled,
    queryFn: () => api<Ticket[]>(path, { signal: AbortSignal.timeout(9000) }),
    refetchInterval: 8000,
    refetchIntervalInBackground: true,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
    gcTime: 0,
  });
  const denied = feed.error instanceof ApiError && [401, 403].includes(feed.error.status);
  const names = new Map(outlets.map((o) => [o.id, staffOutletName(o)]));
  const tickets =
    enabled && !denied
      ? (feed.data ?? []).map((t) => ({
          ...t,
          outlet: names.get(t.outletId) ?? 'Outlet',
          destination: destination(t),
        }))
      : [];
  const unread = tickets.filter((t) => !t.seen);
  // Baseline the first successful load, including after a staff change. A missed
  // socket hint and the regular poll must not ring twice for the same order.
  const baseline = useRef<{ scope: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    if (!enabled || !feed.data || denied) return;
    const scope = user.id + ':' + propertyId;
    const previous = baseline.current;
    baseline.current = { scope, ids: new Set(feed.data.map((t) => t.id)) };
    if (previous?.scope !== scope) return;
    const added = feed.data.filter((t) => !t.seen && !previous.ids.has(t.id));
    if (added.length) {
      void pos?.attention();
      for (const ticket of added) playOnce(ticket.id);
    }
  }, [enabled, feed.data, denied, propertyId, user.id, playOnce]);

  const reminded = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled || denied || feed.isError || !feed.data) return;
    const reminders = reminded.current;
    const check = () => {
      for (const row of feed.data ?? []) {
        const key = user.id + ':' + row.id;
        if (row.seen || reminders.has(key) || Date.now() - Date.parse(row.arrivedAt) < 300000)
          continue;
        if (
          !user.roles.some(
            (r) =>
              r.propertyId === propertyId &&
              (!r.outletId || r.outletId === row.outletId) &&
              ['manager', 'property_admin', 'group_admin'].includes(r.role),
          )
        )
          continue;
        reminders.add(key);
        playOnce('review:' + row.id);
        void pos?.attention();
      }
    };
    const timer = setInterval(check, 30000);
    return () => clearInterval(timer);
  }, [enabled, denied, feed.data, feed.isError, user, propertyId, playOnce]);
  const seen = useMutation({
    mutationFn: (id: string) =>
      api(path + '/' + encodeURIComponent(id) + '/seen', { method: 'POST', body: '{}' }),
    onSuccess: (_, id) =>
      client.setQueryData<Ticket[]>(key, (old) =>
        old?.map((t) => (t.id === id ? { ...t, seen: true } : t)),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  return { path, enabled, tickets, unread, seen, feed, operator: user.id };
}

export function IncomingOrders({
  incoming,
  sound,
}: {
  incoming: ReturnType<typeof useIncoming>;
  sound: ReturnType<typeof useStaffOrderSound>;
}) {
  const { tickets, unread, feed, seen } = incoming;
  const print = useMutation({
    mutationFn: (ticket: Ticket) => printPosOrder(ticket.outletId, ticket.id),
    retry: false,
    onSuccess: (result, ticket) => {
      // Saving a PDF or cancelling a reprint does not confirm spooler submission.
      if (
        !ticket.seen &&
        result.startsWith('Submitted to Windows') &&
        currentUser()?.id === incoming.operator
      ) {
        seen.mutate(ticket.id);
      }
    },
  });
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState('');
  const [detail, showDetails] = useState('');
  const [showSeen, setShowSeen] = useState(false);
  const latest = unread[0];
  const open = () => dialog.current?.showModal();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'F9' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const acknowledged = tickets.filter((t) => t.seen);
  const rows = showSeen ? acknowledged : unread;
  const visible = rows.filter((t) =>
    [t.outlet, t.destination, t.number]
      .join(' ')
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const label = latest
    ? latest.destination + ' · ' + latest.outlet
    : feed.isError
      ? 'Check connection'
      : feed.isPending
        ? 'Connecting…'
        : 'All clear';
  const AudioIcon = sound.enabled ? Volume2 : VolumeX;
  return (
    <>
      <button
        className="pos-incoming"
        type="button"
        onClick={open}
        aria-haspopup="dialog"
        aria-keyshortcuts="F9"
        aria-label={'Incoming orders · ' + label}
        title={'Incoming orders (F9) · ' + label}
        data-unread={!!latest}
        data-error={feed.isError}
      >
        <BellRing key={latest?.id ?? 'empty'} size={18} />
        <span role="status">
          <b>
            {latest
              ? unread.length + ' new ' + (unread.length === 1 ? 'order' : 'orders')
              : 'Incoming orders'}
          </b>
          <small>{label}</small>
        </span>
        <AudioIcon aria-label={sound.enabled ? 'Sound on' : 'Sound off'} size={15} />
      </button>
      <dialog
        ref={dialog}
        className="pos-arrivals"
        aria-label="Incoming guest orders"
        onClose={() => {
          setFilter('');
          setShowSeen(false);
          showDetails('');
          if (!seen.isPending) seen.reset();
          if (!print.isPending) print.reset();
        }}
      >
        <header>
          <div>
            <h2>
              Incoming guest orders <kbd>F9</kbd>
            </h2>
            <p>
              {unread.length} new · {acknowledged.length} seen
            </p>
          </div>
          <button aria-label="Close incoming orders" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </header>
        <section>
          <input
            aria-label="Find incoming order"
            placeholder="Table, room, outlet or order number"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <button
            aria-pressed={showSeen}
            onClick={() => {
              setShowSeen(!showSeen);
              setFilter('');
            }}
          >
            {showSeen ? 'New orders' : 'View seen'}
          </button>
          <button
            onClick={() => void feed.refetch()}
            disabled={feed.isFetching}
            aria-label="Refresh incoming orders"
          >
            <RefreshCw size={17} />
          </button>
        </section>
        {feed.isError && (
          <p role="alert">Order updates unavailable. Check your connection and refresh.</p>
        )}
        {seen.isError && (
          <p role="alert">
            Could not mark this order seen. Refresh and retry Mark seen without printing again.
          </p>
        )}
        {print.variables && (print.isError || print.isSuccess) && (
          <p role={print.isError ? 'alert' : 'status'} className="pos-print-status">
            <strong>#{print.variables.number}</strong> · {print.error?.message ?? print.data}
          </p>
        )}
        <div className="pos-arrivals-list">
          {visible.map((t) => (
            <article data-expanded={detail === t.id} key={t.id} data-new={!t.seen}>
              <div>
                <strong>{t.destination}</strong>
                <span> · {t.outlet}</span>
                <small>
                  #{t.number} ·{' '}
                  {new Date(t.placedAt).toLocaleString([], {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </small>
                <p>{t.items.map((item) => item.quantity + ' × ' + item.name).join(' · ')}</p>
              </div>
              <div className="pos-arrival-actions">
                <button
                  type="button"
                  aria-expanded={detail === t.id}
                  onClick={() => showDetails(detail === t.id ? '' : t.id)}
                >
                  {detail === t.id ? 'Hide details' : 'Details'}
                </button>
                <button
                  type="button"
                  aria-label={'Print ' + t.destination + ' order ' + t.number}
                  title="Print guest bill or payment receipt"
                  disabled={print.isPending || seen.isPending || feed.isError}
                  onClick={() => print.mutate(t)}
                >
                  <Printer size={16} aria-hidden />
                  {print.isPending && print.variables.id === t.id ? 'Printing…' : 'Print'}
                </button>
                {t.seen ? (
                  <small>
                    <CheckCheck size={16} /> Seen
                  </small>
                ) : (
                  <button
                    className="pos-arrival-seen"
                    aria-label={'Mark ' + t.destination + ' order ' + t.number + ' seen'}
                    disabled={print.isPending || seen.isPending || feed.isError}
                    onClick={() => seen.mutate(t.id)}
                  >
                    <Check size={16} /> Mark seen
                  </button>
                )}
              </div>
              {detail === t.id && (
                <GuestDetails path={incoming.path + '/' + t.id} operator={incoming.operator} />
              )}
            </article>
          ))}
          {!visible.length && !feed.isError && (
            <div className="pos-arrivals-empty">
              <Utensils size={26} />
              <p>
                {feed.isPending
                  ? 'Checking for orders…'
                  : rows.length
                    ? 'No matching orders'
                    : showSeen
                      ? 'No seen orders awaiting acceptance'
                      : 'No new guest orders'}
              </p>
            </div>
          )}
        </div>
        <footer>
          <button onClick={sound.toggle} aria-pressed={sound.preferred}>
            <AudioIcon size={16} />
            {sound.preferred ? 'Mute alerts' : 'Enable sound'}
          </button>
          {sound.preferred && <TonePicker sound={sound} />}
          <small>
            {sound.failed
              ? 'Tone unavailable. Check your audio settings.'
              : sound.preferred && !sound.enabled
                ? 'Tap Test sound to activate audio.'
                : 'Print or Mark seen clears your alert only.'}
          </small>
        </footer>
      </dialog>
    </>
  );
}

type GuestBill = {
  notes?: string;
  currency: string;
  paymentMethod: PaymentMethod;
  subtotalMinor: number;
  totalMinor: number;
  dueMinor: number;
  tipMinor: number | null;
  serviceChargeMinor: number;
  taxMinor: number;
  items: {
    name: string;
    quantity: number;
    modifiers: string[];
    unitPriceMinor: number;
    linePriceMinor: number;
  }[];
};
function GuestDetails({ path, operator }: { path: string; operator: string }) {
  const query = useQuery({
    queryKey: ['guest-details', operator, path],
    queryFn: ({ signal }) => api<GuestBill>(path, { signal }),
    gcTime: 0,
    refetchInterval: 8000,
    retry: false,
  });
  if (query.isError) return <div role="alert">Cannot load order. Refresh incoming orders.</div>;
  const b = query.data;
  if (!b) return <div role="status">Loading details…</div>;
  const money = (minor: number) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: b.currency }).format(minor / 100);
  return (
    <div className="guest-lines">
      {b.items.map((item, i) => (
        <div key={i}>
          <span>
            {item.quantity} × {item.name}
            {item.quantity > 1 && ' @ ' + money(item.unitPriceMinor)}
            {item.modifiers.map((m, j) => (
              <small key={j}>{m}</small>
            ))}
          </span>
          <b>{money(item.linePriceMinor)}</b>
        </div>
      ))}
      {b.notes && <p>Guest notes · {b.notes}</p>}
      {(
        [
          ['Subtotal', b.subtotalMinor],
          ['VAT included', b.taxMinor],
          ['Service charge', b.serviceChargeMinor],
          ['Tip', b.tipMinor],
          ['Total', b.totalMinor],
          ['Balance due', b.dueMinor],
        ] as const
      ).map(([label, v]) =>
        v || label === 'Total' || label === 'Balance due' ? (
          <div key={label}>
            {label}
            <b>{money(v ?? 0)}</b>
          </div>
        ) : null,
      )}
      <small>{checkoutLabels[b.paymentMethod] ?? 'Internal order'}</small>
      {b.totalMinor > 0 &&
        b.dueMinor === b.totalMinor &&
        ['manual_transfer', 'cash_on_delivery', 'manual_pos'].includes(b.paymentMethod) &&
        currentUser()?.roles.some(
          (r) =>
            r.propertyId === path.split('/').slice(-2)[0] &&
            ['manager', 'property_admin', 'group_admin'].includes(r.role),
        ) && (
          <OwnerRequest
            operator={operator}
            propertyId={path.split('/').slice(-2)[0]!}
            request={api}
            guestOrder={path.split('/').pop()}
            expected={b.totalMinor}
            done={() => void query.refetch()}
          />
        )}
    </div>
  );
}
