import { matchesOrderLabel } from './assisted-orders/order-label-search.js';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, X, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { automaticReceipt, PrintOrder } from './assisted-orders/print-order.js';
import './split-sales.css';

export type Sale = {
  id: string;
  order_id: string;
  section: string;
  number: string;
  code: string;
  version: number;
  location: string;
  name: string | null;
  outlet: string;
  destination: string;
  source: string;
  sourceName: string;
  currency: string;
  remaining: number;
  net: number;
  paid: number;
  due: number;
  total: number;
  revision: number;
  method: string;
  active: boolean;
  shared: boolean;
  status: string;
  service: number;
  claim: boolean;
  manage: boolean;
  collectors: string[];
  items: { name: string; qty: number; amount: number }[];
  collected: { name: string; amount: number }[];
};
type Ledger = {
  rows: Sale[];
  policy: { portions: boolean; partial: boolean } | null;
  operators: Record<string, { name: string; id: string }[]>;
};
export function SplitSales({
  property,
  order,
  site,
  initialDay = '',
  label = 'Split sales',
}: {
  property: string;
  order?: string;
  site?: string;
  initialDay?: string;
  label?: string;
}) {
  const [open, set] = useState(false);
  return (
    <>
      <button type="button" className="ops-button" onClick={() => set(true)}>
        <ArrowRightLeft size={16} /> {label}
      </button>
      {open &&
        createPortal(
          <SalesPanel
            property={property}
            order={order}
            site={site}
            initialDay={initialDay}
            close={() => set(false)}
          />,
          document.body,
        )}
    </>
  );
}
export function SalesPanel({
  inline,
  initialFilter = '',
  property,
  order,
  site,
  initialDay,
  close,
}: {
  property: string;
  order?: string;
  site?: string;
  inline?: string;
  initialFilter?: string;
  initialDay: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (inline) return;
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const [day, date] = useState(initialDay),
    [search, find] = useState(''),
    [filter, show] = useState(initialFilter),
    [selected, pick] = useState(''),
    [busy, wait] = useState(false),
    [notice, say] = useState('');
  const base = '/api/v1/staff/pos-operations/' + property + '/sales';
  const url =
    base +
    '?' +
    new URLSearchParams({ ...(order ? { order } : day ? { day } : {}), ...(site ? { site } : {}) });
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ['split-sales', currentUser()?.id, url],
    queryFn: () => api<Ledger>(url),
    gcTime: 0,
    retry: false,
    refetchInterval: selected || busy ? false : 15000,
  });
  const rows = (q.data?.rows ?? []).filter(
    (s) =>
      (!filter ||
        (filter === 'missing'
          ? !s.name
          : filter === 'paid'
            ? s.active && !s.due
            : s.active && s.due > 0)) &&
      (matchesOrderLabel(search, {
        paymentState: !s.active ? null : s.due > 0 ? 'pending' : 'paid',
        status: s.status,
        split: true,
      }) ??
        [
          s.number,
          s.location,
          s.code,
          s.outlet,
          s.sourceName,
          s.name,
          s.section,
          ...s.items.map((i) => i.name),
        ]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase())),
  );
  const send = async (s: Sale, fields: FormData) => {
    if (busy) return;
    wait(true);
    say('');
    try {
      const mode = fields.get('mode');
      if (mode) {
        const collector = String(fields.get('collector'));
        const amountMinor =
          mode === 'portion'
            ? s.due
            : mode === 'partial'
              ? Math.round(Number(fields.get('amount')) * 100)
              : s.remaining;
        const result = await api<{ paymentId: string }>(
          '/api/v1/staff/outlets/' +
            collector +
            '/manual-payments/' +
            s.order_id +
            '/split-confirm',
          {
            method: 'POST',
            body: JSON.stringify({
              amountMinor,
              expectedMethod: s.method,
              reference: String(fields.get('ref') || '').trim() || undefined,
              review: {
                sale: s.id,
                revision: s.revision,
                mode,
                due: s.due,
                remaining: s.remaining,
                verified: fields.has('verified'),
              },
            }),
          },
        );
        const settled = amountMinor === s.remaining;
        say(
          settled
            ? 'Full bill paid.' + (await automaticReceipt(collector, s.order_id, result.paymentId))
            : 'Payment recorded. Check the remaining balance.',
        );
      } else {
        await api(base + '/' + s.id, {
          method: 'POST',
          body: JSON.stringify({
            version: s.version,
            ...(fields.has('staff')
              ? { staffId: fields.get('staff'), reason: fields.get('reason') }
              : {}),
          }),
        });
        say('Sales assignment saved.');
      }
      pick('');
      await client.invalidateQueries();
    } catch (e) {
      say(e instanceof Error ? e.message : 'Action unconfirmed. Refresh before retrying.');
      await q.refetch();
    } finally {
      wait(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className={inline ? 'sales-dialog inline-sales' : 'sales-dialog'}
      open={inline ? true : undefined}
      aria-label="Split sales"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2>{inline || 'Split sales'}</h2>
        <button aria-label="Refresh split sales" disabled={busy} onClick={() => void q.refetch()}>
          <RefreshCw size={17} />
        </button>
        {!inline && (
          <button aria-label="Close split sales" disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        )}
      </header>
      <div className="sales-filter">
        <input
          type="search"
          placeholder="Room, ID, outlet, staff or item"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        {!order && (
          <>
            <input
              aria-label="Sales date"
              type="date"
              value={day}
              onChange={(e) => date(e.target.value)}
            />
            <button aria-pressed={!day} onClick={() => date('')}>
              Open bills
            </button>
          </>
        )}
        <select aria-label="Sales filter" value={filter} onChange={(e) => show(e.target.value)}>
          <option value="">All portions</option>
          <option value="missing">Unassigned</option>
          <option value="due">Not Paid</option>
          <option value="paid">Paid</option>
        </select>
      </div>
      <p role="status">
        {notice ||
          (q.isError
            ? 'Unable to load sales. Refresh before continuing.'
            : q.isFetching
              ? 'Loading…'
              : !rows.length
                ? 'No matching portions. Select a date to see settled bills.'
                : rows.length + (rows.length===1?' portion':' portions')+' · Sales credit follows the assigned staff. Collections stay with the cashier.')}
      </p>
      <section>
        {!q.isError &&
          rows.map((s) => {
            const money = (n: number) =>
              new Intl.NumberFormat('en-NG', { style: 'currency', currency: s.currency }).format(
                n / 100,
              );
            const key = [s.id, s.revision, s.version, s.method, s.remaining, s.due].join('-');
            return (
              <article key={key}>
                <div className="sale-line">
                  <div>
                    <strong>
                      {s.location} · {s.outlet}
                    </strong>{' '}
                    <b>{s.section}</b>
                    <small>
                      {s.number} · Record ID {s.code} · From {s.sourceName}
                    </small>
                  </div>
                  <div>
                    <strong>{money(s.net)}</strong>
                    <small>
                      {!s.active
                        ? s.method === 'owner_internal'
                          ? 'Internal'
                          : s.status
                        : s.due
                          ? (s.paid ? 'Partial · ' : 'Not Paid · ') + money(s.due)
                          : s.net
                            ? 'Paid'
                            : 'No charge'}
                    </small>
                  </div>
                </div>
                <p>
                  {s.items.map((i) => i.qty + ' × ' + i.name).join(' · ')}
                  {s.service ? ' · Service ' + money(s.service) : ''}
                </p>
                <small>
                  {s.collected
                    .map((c) => 'Settled via ' + c.name + ' ' + money(c.amount))
                    .join(' · ')}{' '}
                  {s.active &&
                    (s.collected.length ? ' · Bill balance ' : 'Bill balance ') +
                      money(s.remaining) +
                      ' of ' +
                      money(s.total)}
                </small>
                <div className="sale-line">
                  <strong>{s.name || 'Unassigned'}</strong>
                  {s.claim && s.active && (
                    <button disabled={busy} onClick={() => void send(s, new FormData())}>
                      Take sale
                    </button>
                  )}
                  {s.manage && s.active && (
                    <button
                      disabled={busy}
                      onClick={() => pick(selected === key + 'move' ? '' : key + 'move')}
                    >
                      Assign / move
                    </button>
                  )}
                  {!!s.collectors.length &&
                    s.active &&
                    !s.shared &&
                    s.remaining > 0 &&
                    ['manual_pos', 'manual_transfer'].includes(s.method) && (
                      <button disabled={busy} onClick={() => pick(selected === key ? '' : key)}>
                        Pay
                      </button>
                    )}
                  {s.collectors[0] && s.active && (
                    <PrintOrder
                      outletId={s.collectors[0]}
                      reference={s.order_id}
                      label="Guest bill / receipt"
                    />
                  )}
                </div>
                {selected === key + 'move' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send(s, new FormData(e.currentTarget));
                    }}
                  >
                    <select name="staff" aria-label="Assign staff" required defaultValue="">
                      <option value="" disabled>
                        Choose staff
                      </option>
                      {q.data?.operators[s.destination]?.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      name="reason"
                      minLength={5}
                      maxLength={200}
                      placeholder="Reason for assignment"
                    />
                    <button disabled={busy}>Save assignment</button>
                  </form>
                )}
                {selected === key && (
                  <Collection
                    s={s}
                    money={money}
                    policy={q.data!.policy!}
                    submit={(f) => void send(s, f)}
                    busy={busy}
                  />
                )}
              </article>
            );
          })}
      </section>
    </dialog>
  );
}
function Collection({
  s,
  money,
  policy,
  submit,
  busy,
}: {
  s: Sale;
  money: (n: number) => string;
  policy: NonNullable<Ledger['policy']>;
  submit: (f: FormData) => void;
  busy: boolean;
}) {
  const [mode, set] = useState('full'),
    [collector, choose] = useState(s.collectors[0]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
    >
      <label>
        Collect at
        <select name="collector" value={collector} onChange={(e) => choose(e.target.value)}>
          {s.collectors.map((o) => (
            <option value={o} key={o}>
              {o === s.source ? s.sourceName : s.outlet}
            </option>
          ))}
        </select>
      </label>
      <label>
        Apply to
        <select name="mode" value={mode} onChange={(e) => set(e.target.value)}>
          <option value="full">Full bill · {money(s.remaining)}</option>
          {policy.portions && s.due > 0 && s.due < s.remaining && (
            <option value="portion">This portion · {money(s.due)}</option>
          )}
          {policy.partial && s.remaining > 1 && (
            <option value="partial">Partial · proportional</option>
          )}
        </select>
      </label>
      {mode === 'partial' && (
        <label>
          Amount
          <input
            name="amount"
            type="number"
            required
            min={0.01}
            max={(s.remaining - 1) / 100}
            step="0.01"
          />
        </label>
      )}
      <label>
        Reference {mode === 'full' ? '(optional)' : ''}
        <input name="ref" required={mode !== 'full'} minLength={4} maxLength={80} />
      </label>
      <label key={mode + collector}>
        <input type="checkbox" name="verified" required /> I verified the{' '}
        {s.method === 'manual_pos' ? 'approved POS receipt' : 'bank credit'} for this amount
      </label>
      <button className="confirm-collection" disabled={busy}>
        {busy ? 'Saving…' : 'Confirm payment'}
      </button>
    </form>
  );
}
