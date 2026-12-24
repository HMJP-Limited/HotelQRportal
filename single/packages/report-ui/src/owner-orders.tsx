import { reportPrintDates } from '../../../apps/api/src/reports/print-dates.js';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookUser, X } from 'lucide-react';
import './owner-orders.css';
type Props = {
  propertyId: string;
  operator: string;
  admin?: boolean;
  request: <T>(url: string, options?: RequestInit) => Promise<T>;
  save?: (lines: string[]) => Promise<string>;
};
type Person = { id: string; name: string; employeeNumber?: string };
type Entry = {
  beneficiaryId: string;
  name: string;
  creatorName: string;
  outlet: string;
  destination: string;
  purpose: string;
  occasion: string;
  guests: number;
  lines: { name: string; options?: string[]; qty: number; amount: number }[];
  charges: { service: number; vat: number };
  id: string;
  number?: string;
  dailyNumber?: string;
  status?: string;
  state: string;
  revision: number;
  created: string;
  amount: number;
  actions: string[];
  reassignTo?: string[];
  mine: boolean;
  own: boolean;
  history: { at: string; name: string; action: string; authority?: string; reason?: string }[];
  reminder: string;
  attention: boolean;
  opening?: boolean;
  closing?: boolean;
  addition?: boolean;
};
type Data = {
  today: string;
  zone: string;
  hotel: string;
  actor: string;
  methods: string[];
  canConvert?: boolean;
  people: Person[];
  admin: boolean;
  entries: Entry[];
  config?: { perOrder: number; daily: number; revision: number; directors: string[] };
  accounts?: Person[];
};
const pay: Record<string, string> = {
  manual_pos: 'POS',
  manual_transfer: 'Bank transfer',
  cash_on_delivery: 'Cash',
};
const labels: Record<string, string> = {
  confirm: 'Confirm hotel coverage',
  personal: 'Pay personally',
  release: 'Urgent release',
  correct: 'Request correction',
  reject: 'Reject',
  reassign: 'Reassign',
  cover: 'Approve coverage',
  waste: 'Record waste',
  stop: 'Confirm kitchen stopped',
};
const money = (v: number) => '₦' + (v / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 });
const person = (p: Person) => p.name + ' · ' + (p.employeeNumber || p.id.slice(-6));
const url = (p: Props) =>
  '/api/v1/' + (p.admin ? 'superadmin' : 'staff') + '/owner-orders/' + p.propertyId;
const ref = (r: Entry) => r.number || 'Request ' + r.id.slice(-8);
const note = (e: unknown) =>
  e instanceof Error ? e.message : 'Could not save. Refresh and check the request.';
function WindowBox({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return createPortal(
    <dialog
      className="oo-panel"
      ref={box}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <strong>{title}</strong>
        <button type="button" onClick={close} aria-label="Close Executive Orders">
          <X size={18} />
        </button>
      </header>
      <section>{children}</section>
    </dialog>,
    document.body,
  );
}
function usePost(p: Props, success: () => void) {
  const client = useQueryClient(),
    [error, set] = useState(''),
    [busy, wait] = useState(false);
  return {
    busy,
    error,
    post: async (data: object) => {
      if (busy) return;
      wait(true);
      set('');
      try {
        await p.request(url(p), { method: 'POST', body: JSON.stringify(data) });
        await client.invalidateQueries({ queryKey: ['owner-orders', p.propertyId] });
        success();
      } catch (e) {
        set(note(e));
      } finally {
        wait(false);
      }
    },
  };
}
export function OwnerRequest(
  p: Props & {
    expected: number;
    guestOrder?: string;
    financialRevision?: number;
    orderLabel?: string;
    draft?: unknown;
    done: () => void;
  },
) {
  const client = useQueryClient();
  const [id, open] = useState(''),
    [who, choose] = useState(''),
    [purpose, set] = useState('Personal meal');
  const { busy, error, post } = usePost(p, () => {
    open('');
    if (p.guestOrder) {
      for (const name of [
        'manual-bills',
        'cashier-till',
        'personal-orders',
        'balance-manual',
        'balance-cash',
        'payment-method',
        'pos-summary',
      ])
        void client.invalidateQueries({ queryKey: [name] });
    }
    p.done();
  });
  const data = useQuery({
    queryKey: ['owner-orders', p.propertyId, p.operator, 'request'],
    queryFn: () => p.request<Data>(url(p) + '?view=inbox'),
    enabled: !!id,
    gcTime: 0,
    retry: false,
  });
  const converting = !!p.guestOrder,
    corrections = data.data?.entries.filter(
      (r) => r.own && r.state === 'correction' && r.beneficiaryId === who,
    );
  return (
    <>
      <button
        type="button"
        className="oo-start"
        onClick={() => {
          choose('');
          open(crypto.randomUUID());
        }}
      >
        {converting ? 'Convert to Executive order' : 'Executive order'}
      </button>
      {id && (
        <WindowBox title={'Executive order · ' + money(p.expected)} close={() => !busy && open('')}>
          {data.isError ? (
            <p role="alert">Connect to the hotel to load eligible accounts.</p>
          ) : !data.data ? (
            'Loading accounts…'
          ) : !data.data.people.length ? (
            'No eligible account is available. Check active owners and director assignments under Finance.'
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void post({
                  id,
                  beneficiary: who,
                  purpose,
                  occasion: f.get('occasion') || '',
                  guests: Number(f.get('guests') || 1),
                  expected: p.expected,
                  ...(converting
                    ? {
                        action: 'convert',
                        guestOrder: p.guestOrder,
                        financialRevision: p.financialRevision,
                        reason: f.get('reason'),
                      }
                    : {
                        action: 'request',
                        draft: p.draft,
                        replaces: f.get('replaces') || undefined,
                      }),
                });
              }}
            >
              {p.orderLabel && <strong>{p.orderLabel}</strong>}
              <p>
                Hotel-covered orders carry no customer VAT. Personal payments use the original VAT.
              </p>
              <p>
                {converting
                  ? data.data.admin
                    ? 'You are authorizing this conversion as super admin. The order stays in service and guest collection pauses. Confirm coverage under To review. No payment will be recorded.'
                    : 'The same order stays in service. This uses the hotel’s exception allowance and pauses guest collection until the named person reviews it. No payment will be recorded.'
                  : 'The kitchen will wait for confirmation. This request does not collect payment.'}
              </p>
              <label>
                Owner or director
                <select value={who} onChange={(e) => choose(e.target.value)} required>
                  <option value="">Select a named account</option>
                  {data.data.people.map((u) => (
                    <option key={u.id} value={u.id}>
                      {person(u)}
                      {u.id === data.data?.actor ? ' (you)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Purpose
                <select value={purpose} onChange={(e) => set(e.target.value)}>
                  <option>Personal meal</option>
                  <option>Business hospitality</option>
                </select>
              </label>
              {purpose === 'Business hospitality' && (
                <>
                  <label>
                    Occasion
                    <input name="occasion" required minLength={3} maxLength={160} />
                  </label>
                  <label>
                    Guests
                    <input
                      type="number"
                      name="guests"
                      min={1}
                      max={500}
                      defaultValue="1"
                      required
                    />
                  </label>
                </>
              )}
              {!converting && !!corrections?.length && (
                <label>
                  Replace a returned request
                  <select name="replaces">
                    <option value="">New request</option>
                    {corrections.map((r) => (
                      <option key={r.id} value={r.id}>
                        {ref(r)} · {r.destination} · {money(r.amount)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {converting && (
                <label>
                  Reason for conversion
                  <input name="reason" required minLength={3} maxLength={400} />
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <button className="oo-green" disabled={busy}>
                {converting ? 'Confirm conversion' : 'Send for confirmation'}
              </button>
            </form>
          )}
        </WindowBox>
      )}
    </>
  );
}
function ConversionLookup({ p, done, initial }: { p: Props; done: () => void; initial?: string }) {
  const [number, setNumber] = useState(initial ?? '');
  const [query, setQuery] = useState(initial ?? '');
  const lookup = useQuery({
    queryKey: ['convertible-order', p.propertyId, p.operator, query],
    enabled: !!query,
    retry: false,
    gcTime: 0,
    queryFn: () =>
      p.request<{
        id: string;
        number: string;
        dailyNumber?: string;
        financialRevision: number;
        location: string;
        outlet: string;
        totalMinor: number;
        items: string[];
      }>(url(p) + '/convertible?number=' + encodeURIComponent(query)),
  });
  const order = lookup.data;
  return (
    <details open={initial ? true : undefined}>
      <summary>Convert a placed order</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (query === number.trim()) void lookup.refetch();
          else setQuery(number.trim());
        }}
      >
        <label>
          Full order ID
          <input
            required
            maxLength={80}
            value={number}
            placeholder="Enter the full ID printed above the Record ID"
            onChange={(e) => {
              setNumber(e.target.value);
              setQuery('');
            }}
          />
        </label>
        <button disabled={!number.trim() || lookup.isFetching}>Find order</button>
      </form>
      {lookup.isError ? (
        <p role="alert">{note(lookup.error)}</p>
      ) : (
        order &&
        query &&
        !lookup.isFetching && (
          <div>
            <strong>
              {order.number} · {order.location} · {order.outlet} · {money(order.totalMinor)}
            </strong>
            {order.dailyNumber && <div>Record ID: {order.dailyNumber}</div>}
            <p>{order.items.join(' · ')}</p>
            <OwnerRequest
              {...p}
              key={order.id}
              guestOrder={order.id}
              financialRevision={order.financialRevision}
              orderLabel={order.number + ' · ' + order.location + ' · ' + order.outlet}
              expected={order.totalMinor}
              done={() => {
                setQuery('');
                setNumber('');
                done();
              }}
            />
          </div>
        )
      )}
    </details>
  );
}
function Settings({ data, p, done }: { data: Data; p: Props; done: () => void }) {
  const c = data.config!,
    { post, busy, error } = usePost(p, done);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void post({
          action: 'policy',
          revision: c.revision,
          perOrder: Math.round(Number(f.get('perOrder')) * 100),
          daily: Math.round(Number(f.get('daily')) * 100),
          directors: f.getAll('director'),
        });
      }}
    >
      <h3>Urgent verbal instructions</h3>
      <p>
        These limits cover urgent releases and supervisor conversions across all outlets. Set both
        to zero to disable those exceptions. Super admins can authorize conversions directly. Each
        decision records who made it.
      </p>
      <div className="oo-row">
        {(['perOrder', 'daily'] as const).map((k) => (
          <label key={k}>
            {k === 'daily' ? 'Daily limit' : 'Per order'} (NGN)
            <input
              name={k}
              type="number"
              step=".01"
              min={0}
              max={21474836.47}
              defaultValue={c[k] / 100}
              required
            />
          </label>
        ))}
      </div>
      <h3>Director accounts</h3>
      <p>
        Owners already qualify. Selected staff can review their own requests without additional
        administration rights.
      </p>
      {data.accounts?.map((u) => (
        <label className="oo-choice" key={u.id}>
          <input
            type="checkbox"
            name="director"
            value={u.id}
            defaultChecked={c.directors.includes(u.id)}
          />
          {person(u)}
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="oo-green">
        Save owner settings
      </button>
    </form>
  );
}
function Decision({ data, p, r, done }: { data: Data; p: Props; r: Entry; done: () => void }) {
  const { post, busy, error } = usePost(p, done),
    [decision, select] = useState('');
  return (
    <>
      <div className="oo-row">
        {r.actions.map((a) => (
          <button key={a} type="button" aria-pressed={decision === a} onClick={() => select(a)}>
            {a === 'personal' && !r.mine ? 'Return to till' : labels[a]}
          </button>
        ))}
      </div>
      {decision && r.actions.includes(decision) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void post({
              action: 'decide',
              id: r.id,
              revision: r.revision,
              decision,
              ...Object.fromEntries(f.entries()),
            });
          }}
          key={decision}
        >
          {data.admin && !r.mine && (
            <p>Acting as super admin for {r.name}. Your name will appear in the history.</p>
          )}
          {decision === 'personal' ? (
            <label>
              Return to the till for collection
              <select name="method" required>
                <option value="">Select payment</option>
                {data.methods.map((m) => (
                  <option value={m} key={m}>
                    {pay[m]}
                  </option>
                ))}
              </select>
            </label>
          ) : decision === 'confirm' ? (
            <p>Release for preparation if waiting. The hotel covers fulfilled items.</p>
          ) : (
            <>
              {decision === 'reassign' && (
                <label>
                  New recipient
                  <select name="beneficiary" required>
                    <option value="">Select recipient</option>
                    {data.people
                      .filter(
                        (u) =>
                          u.id !== r.beneficiaryId &&
                          (!r.reassignTo || r.reassignTo.includes(u.id)),
                      )
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {person(u)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {decision === 'stop' && (
                <label className="oo-choice">
                  <input type="checkbox" required />
                  Kitchen confirmed preparation has not started
                </label>
              )}
              <label>
                Reason
                <input name="reason" minLength={3} maxLength={400} required />
              </label>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button disabled={busy} className="oo-green">
            Apply · {decision === 'personal' && !r.mine ? 'Return to till' : labels[decision]}
          </button>
        </form>
      )}
    </>
  );
}
function period(today: string, n: string) {
  const start = new Date(today + 'T00:00:00Z'),
    end = new Date(+start);
  if (n === 'Week') {
    start.setUTCDate(start.getUTCDate() - start.getUTCDay());
    end.setTime(+start + 6 * 86400000);
  }
  if (n === 'Month') {
    start.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  }
  if (n === 'Year') {
    start.setUTCMonth(0, 1);
    end.setUTCMonth(11, 31);
  }
  return [start, end].map((d) => d.toISOString().slice(0, 10)) as [string, string];
}
export function OwnerOrders(p: Props) {
  const [open, toggle] = useState(false),
    [view, change] = useState('inbox'),
    [range, set] = useState(['', '']),
    [filters, filter] = useState<string[]>([]),
    [msg, say] = useState('');
  const [conversionNumber, setConversionNumber] = useState('');
  const key = ['owner-orders', p.propertyId, p.operator, p.admin ? 'admin' : 'staff'];
  const inbox = useQuery({
    queryKey: [...key, 'inbox'],
    queryFn: () => p.request<Data>(url(p) + '?view=inbox'),
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if (p.admin) return;
    const review = (event: Event) => {
      const detail = (event as CustomEvent<{ property: string; number: string }>).detail;
      if (detail.property !== p.propertyId) return;
      setConversionNumber(detail.number);
      change('inbox');
      say('');
      toggle(true);
    };
    window.addEventListener('executive-order:review', review);
    return () => window.removeEventListener('executive-order:review', review);
  }, [p.propertyId, p.admin]);
  const report = useQuery({
    queryKey: [...key, view, ...range],
    enabled: open && view !== 'inbox',
    queryFn: () =>
      p.request<Data>(url(p) + '?view=' + view + '&from=' + range[0] + '&to=' + range[1]),
    retry: false,
    gcTime: 0,
  });
  const current = view === 'inbox' ? inbox : report,
    d = current.data,
    count = Array.isArray(inbox.data?.entries)
      ? inbox.data.entries.filter((r) => r.attention).length
      : 0;
  const keys = ['beneficiaryId', 'outlet', 'purpose', 'state'] as const;
  const pool = d?.entries?.filter((r) => view !== 'mine' || r.mine) ?? [],
    rows = pool.filter((r) => keys.every((k, i) => !filters[i] || filters[i] === r[k]));
  const stamp = (s: string) =>
    new Date(s).toLocaleString('en-GB', {
      timeZone: d?.zone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const done = () => {
    say('Saved.');
    void current.refetch();
  };
  const amounts = (test: (r: Entry) => boolean) =>
    money(rows.filter(test).reduce((n, r) => n + r.amount, 0));
  const totals = [
    'Opening exceptions ' + amounts((r) => !!r.opening),
    'Added ' + amounts((r) => !!r.addition),
    'Resolved ' + amounts((r) => !!(r.opening || r.addition) && !r.closing),
    'Closing exceptions ' + amounts((r) => !!r.closing),
    'Covered ' + amounts((r) => r.state === 'covered' && !!r.addition),
    'Disputed ' + amounts((r) => r.state === 'disputed' && !!r.closing),
  ];
  const age = (r: Entry) =>
    Math.max(0, Math.floor((Date.now() - Date.parse(r.created)) / 60000)) + ' min';
  const statementLines = () => [
    d?.hotel || '',
    'Executive order statement · ' +
      (range[0] || d?.today) +
      ' – ' +
      (range[1] || d?.today) +
      ' · ' +
      d?.zone,
    ...reportPrintDates({
      zone: d?.zone ?? 'UTC',
      day: range[0] || d!.today,
      through: range[1] || d!.today,
    }).map(([label, value]) => label + ': ' + value),
    ...totals,
    ...rows.flatMap((r) => [
      stamp(r.created) +
        ' · ' +
        ref(r) +
        ' · ' +
        r.outlet +
        ' · ' +
        r.name +
        ' · ' +
        r.purpose +
        ' · ' +
        r.state +
        ' · ' +
        money(r.amount),
      ...(r.dailyNumber ? ['Record ID: ' + r.dailyNumber] : []),
      (r.closing ? 'Open · ' + age(r) + ' · ' : '') +
        r.destination +
        ' · ' +
        r.creatorName +
        ' · ' +
        r.guests +
        ' guests ' +
        r.occasion,
      ...r.lines.map(
        (l) => l.qty + ' x ' + l.name + ' ' + (l.options || []).join(', ') + ' ' + money(l.amount),
      ),
      'VAT ' + money(r.charges.vat) + ' · Service ' + money(r.charges.service),
      ...r.history.map(
        (h) =>
          stamp(h.at) +
          ' · ' +
          h.name +
          (h.authority === 'group_admin' ? ' (super admin)' : '') +
          ' · ' +
          h.action +
          ' ' +
          (h.reason || ''),
      ),
    ]),
  ];
  return (
    <>
      <button
        type="button"
        className={'oo-launch ' + (p.admin ? 'oo-admin' : '')}
        aria-label="Executive orders"
        title="Executive orders"
        onClick={() => {
          setConversionNumber('');
          toggle(true);
          change('inbox');
          say('');
          filter([]);
          void inbox.refetch();
        }}
      >
        <BookUser size={19} />
        {p.admin && 'Executive orders'}
        {!!count && <b>{count}</b>}
      </button>
      {open && (
        <WindowBox title="Executive orders" close={() => toggle(false)}>
          <div className="oo-row">
            {Object.entries({
              inbox: 'To review',
              mine: 'My statement',
              all: 'Register',
              ...(p.admin && inbox.data?.admin ? { policy: 'Settings' } : {}),
            }).map(([v, n]) => (
              <button
                key={v}
                aria-pressed={view === v}
                onClick={() => {
                  change(v);
                  filter([]);
                  say('');
                }}
              >
                {n}
              </button>
            ))}
            <button onClick={() => void current.refetch()}>Refresh</button>
          </div>
          {view === 'inbox' && inbox.data?.canConvert && (
            <ConversionLookup
              key={conversionNumber}
              p={p}
              initial={conversionNumber || undefined}
              done={() => {
                say('Converted. Awaiting owner or director review.');
                void current.refetch();
              }}
            />
          )}
          {msg && <div role="status">{msg}</div>}
          {view !== 'inbox' && view !== 'policy' && (
            <div className="oo-row">
              {['Today', 'Week', 'Month', 'Year'].map((n) => (
                <button key={n} onClick={() => inbox.data && set(period(inbox.data.today, n))}>
                  {n}
                </button>
              ))}
              {[0, 1].map((i) => (
                <input
                  key={i}
                  aria-label={i ? 'To' : 'From'}
                  type="date"
                  value={range[i] || inbox.data?.today || ''}
                  onChange={(e) => set(range.map((v, j) => (j === i ? e.target.value : v)))}
                />
              ))}
            </div>
          )}
          {current.isError ? (
            <p role="alert">Unable to load orders. Check dates and connection, then refresh.</p>
          ) : !d ? (
            'Loading…'
          ) : view === 'policy' ? (
            d.config && <Settings data={d} p={p} done={done} key={d.config.revision} />
          ) : (
            <>
              <div className="oo-row">
                {keys.map((k, i) => (
                  <select
                    aria-label={k}
                    key={k}
                    value={filters[i] || ''}
                    onChange={(e) =>
                      filter(keys.map((_, j) => (j === i ? e.target.value : filters[j] || '')))
                    }
                  >
                    <option value="">
                      {['All people', 'All outlets', 'All purposes', 'All decisions'][i]}
                    </option>
                    {Array.from(new Set(pool.map((r) => r[k]))).map((n) => (
                      <option key={n} value={n}>
                        {i === 0
                          ? pool.find((x) => x.beneficiaryId === n)?.name + ' · ' + n.slice(-6)
                          : n}
                      </option>
                    ))}
                  </select>
                ))}
              </div>
              {view !== 'inbox' && (
                <>
                  <div className="oo-row">
                    {totals.map((t) => (
                      <strong key={t}>{t}</strong>
                    ))}
                  </div>
                  <button
                    onClick={async () => {
                      try {
                        const lines = statementLines();
                        if (p.save) say(await p.save(lines));
                        else {
                          const a = document.createElement('a');
                          a.href = URL.createObjectURL(
                            new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }),
                          );
                          a.download = 'Owner-statement-' + d.today + '.txt';
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                        }
                      } catch (e) {
                        say(note(e));
                      }
                    }}
                  >
                    Download statement
                  </button>
                </>
              )}
              {!rows.length && <p>No matching requests.</p>}
              {rows.map((r) => (
                <details key={r.id}>
                  <summary>
                    {r.name} · {r.outlet} · {ref(r)} · {money(r.amount)} <b>{r.state}</b>{' '}
                    {r.reminder}
                  </summary>
                  <p>
                    {stamp(r.created)} · {r.destination} · Entered by {r.creatorName}{' '}
                    {r.closing && ' · Open ' + age(r)} · {r.status || 'Not sent to kitchen'}
                  </p>
                  <strong>
                    {r.purpose} {r.occasion} · {r.guests} {r.guests === 1 ? 'guest' : 'guests'}
                  </strong>
                  {r.lines.map((l, i) => (
                    <div key={i} className="oo-item">
                      <span>
                        {l.qty} × {l.name} {l.options?.join(', ')}
                      </span>
                      <b>{money(l.amount)}</b>
                    </div>
                  ))}
                  <p>
                    VAT {money(r.charges.vat)} · Service {money(r.charges.service)} · Total{' '}
                    {money(r.amount)}
                  </p>
                  {r.history.map((h, i) => (
                    <small key={i}>
                      {stamp(h.at)} · {h.name}
                      {h.authority === 'group_admin' && ' (super admin)'} · {h.action} {h.reason}
                    </small>
                  ))}
                  {r.state === 'correction' && r.own && (
                    <p>
                      Review the corrected basket and choose this request under Replace a returned
                      request.
                    </p>
                  )}
                  <Decision p={p} r={r} data={d} done={done} key={r.revision} />
                </details>
              ))}
            </>
          )}
        </WindowBox>
      )}
    </>
  );
}
