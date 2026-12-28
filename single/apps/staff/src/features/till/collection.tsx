import { CameraReader } from '../assisted-orders/scan.js';
import { PaymentLab, remaining } from './payment-lab.js';
import { connectStaffRealtime } from '../../lib/realtime.js';
import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Landmark, ScanBarcode } from 'lucide-react';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { TillOrderDetailsButton } from './order-details.js';
type State = {
  mode: string;
  state: string;
  ref: string;
  expires: string;
  amount: number;
  details?: {
    ussd?: string;
    accountNumber?: string;
    accountName: string;
    bankName: string;
    invoice?: string;
  };
};
const url = (outlet: string) => '/api/v1/staff/outlets/' + outlet + '/collections';
const money = (n: number) => '₦' + (n / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 });
export function CollectionTools({
  outlet,
  id,
  done,
}: {
  outlet: string;
  id: string;
  done: () => void;
}) {
  const base = url(outlet),
    path = base + '/' + id;
  const options = useQuery({
    queryKey: ['collection-options', outlet, currentUser()?.id],
    queryFn: () =>
      api<{ methods: string[]; mode: string; preferred?: string; terminals: string[] }>(base),
    retry: false,
  });
  const choices =
    options.data?.methods.filter((m) => ['transfer', 'ussd', 'terminal'].includes(m)) ?? [];
  const [replace, setReplace] = useState('');
  const [choice, choose] = useState(''),
    [email, setEmail] = useState(''),
    [terminal, setTerminal] = useState(''),
    [busy, wait] = useState(false),
    [error, tell] = useState('');
  const status = useQuery({
    queryKey: ['collection-status', id, outlet, currentUser()?.id],
    queryFn: () => api<State>(path),
    refetchInterval: 8000,
    enabled: !!choices.length,
    retry: false,
  });
  const data = status.data;
  const preference = 'paystack.terminal.' + outlet;
  const [device, setDevice] = useState(() => localStorage.getItem(preference) || '');
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (data?.state !== 'active') return;
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [data?.state]);

  useEffect(() => {
    if (data?.state === 'paid') done();
  }, [data?.state]);
  if (!choices.length) return null;
  const selected = choice || choices[0],
    terminals = options.data?.terminals ?? [];
  const favorite =
    [terminal, device, options.data?.preferred].find((id) => id && terminals.includes(id)) ||
    terminals[0];
  const seconds = data ? Math.ceil((Date.parse(data.expires) - now) / 1000) : 0;
  const active = data?.state === 'active' && seconds > 0;
  const replacing = !!replace && active && data?.mode === 'pool' && data.ref === replace;
  const info = data?.details;
  const label = (m: string) =>
    m === 'ussd' ? 'GTBank USSD' : m === 'terminal' ? 'Paystack POS' : 'Bank transfer';
  return (
    <div className="ops-card" style={{ padding: 12, display: 'grid', gap: 8 }}>
      <strong>
        <Landmark size={16} /> Paystack · {data?.state ?? 'Checking'}
      </strong>
      {status.isError ? (
        <span role="alert">Unable to check payments. Reconcile before collecting.</span>
      ) : active && info && !replacing ? (
        <>
          <strong>{money(data.amount)}</strong>
          {info.accountNumber && (
            <>
              <b>
                {info.accountName} · {info.bankName} · {info.accountNumber}
              </b>
              <span>Narration {data.ref}</span>
            </>
          )}
          {data.mode === 'pool' && choices.some((m) => m !== 'transfer') && (
            <button
              type="button"
              className="ops-button"
              onClick={() => {
                choose(choices.find((m) => m !== 'transfer')!);
                setReplace(data.ref);
              }}
            >
              Use another method
            </button>
          )}
          {info.ussd && <b>{info.ussd}</b>}
          {info.invoice && <span>Terminal invoice {info.invoice}</span>}
          {data.mode === 'pool' && choices.includes('transfer') && (
            <button
              className="ops-button"
              type="button"
              disabled={busy}
              onClick={async () => {
                if (
                  !confirm(
                    'Confirm the guest has not transferred. The previous account will expire. Print a new check after renewal.',
                  )
                )
                  return;
                wait(true);
                tell('');
                try {
                  await api(path, {
                    method: 'POST',
                    body: JSON.stringify({ channel: 'transfer', renewRef: data.ref }),
                  });
                  tell('Account renewed. Replace the old Guest Check.');
                } catch (e) {
                  tell(e instanceof Error ? e.message : 'Unable to renew. Check account status.');
                } finally {
                  await status.refetch();
                  wait(false);
                }
              }}
            >
              Renew payment instructions
            </button>
          )}
          <small>
            {Math.floor(seconds / 60)}m {seconds % 60}s remaining · Valid until{' '}
            {new Date(data.expires).toLocaleString()} · Awaiting verified payment
          </small>
        </>
      ) : replacing ||
        (data && ['none', 'expired', 'superseded', 'changed'].includes(data.state)) ? (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {replacing && (
              <button type="button" className="ops-button" onClick={() => setReplace('')}>
                Keep transfer account
              </button>
            )}
            {choices
              .filter((m) => !replacing || m !== 'transfer')
              .map((m) => (
                <button
                  type="button"
                  className="ops-button"
                  key={m}
                  onClick={() => choose(m)}
                  aria-pressed={selected === m}
                >
                  {selected === m ? '✓ ' : ''}
                  {label(m)}
                </button>
              ))}
          </div>
          {selected === 'terminal' && (
            <>
              <select
                aria-label="Paystack terminal"
                value={favorite}
                onChange={(e) => setTerminal(e.target.value)}
              >
                {terminals.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <button
                type="button"
                className="ops-button"
                disabled={!favorite}
                onClick={() => {
                  if (device === favorite) {
                    localStorage.removeItem(preference);
                    setDevice('');
                  } else if (favorite) {
                    localStorage.setItem(preference, favorite);
                    setDevice(favorite);
                  }
                }}
              >
                {device === favorite ? 'Clear device preference' : 'Use on this device'}
              </button>
            </>
          )}
          {(selected !== 'transfer' || options.data?.mode !== 'pool') && (
            <input
              type="email"
              value={email}
              placeholder="Customer email"
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
          <button
            type="button"
            className="ops-button"
            disabled={busy}
            onClick={async () => {
              if (
                replacing &&
                !confirm(
                  'Confirm no transfer was sent. The printed account will expire and later credits will require review.',
                )
              )
                return;
              wait(true);
              tell('');
              try {
                await api(path, {
                  method: 'POST',
                  body: JSON.stringify({
                    channel: selected,
                    replacePoolRef: replacing ? replace : undefined,
                    email: email || undefined,
                    terminal: selected === 'terminal' ? favorite : undefined,
                  }),
                });
              } catch (e) {
                tell(e instanceof Error ? e.message : 'Check the payment before retrying');
              } finally {
                await status.refetch();
                wait(false);
              }
            }}
          >
            Start {label(selected)}
          </button>
        </>
      ) : (
        <span role="alert">
          {data?.state === 'review'
            ? 'Payment under review. Contact Finance before collecting again.'
            : data?.state === 'active'
              ? 'Instruction expired. Refresh before taking payment.'
              : 'Check payment status before collecting again.'}
        </span>
      )}
      {error && <span role="alert">{error}</span>}
      <button className="ops-button" type="button" onClick={() => void status.refetch()}>
        Refresh payment status
      </button>
    </div>
  );
}
type ScannedBill = {
  number: string;
  record: string;
  total: number;
  due: number;
  status: string;
  method: string;
};

export function ScanCheck({
  outlet,
  review,
}: {
  outlet: string;
  review: (number: string) => void;
}) {
  const [found, set] = useState<ScannedBill>(),
    [error, tell] = useState(''),
    [busy, wait] = useState(false),
    [camera, showCamera] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const counter =
    found && ['cash_on_delivery', 'manual_pos', 'manual_transfer'].includes(found.method);
  function clear() {
    request.current++;
    wait(false);
    tell('');
    set(undefined);
  }
  async function lookup(raw: string) {
    clear();
    showCamera(false);
    const id = request.current;
    if (input.current) input.current.value = '';
    wait(true);
    try {
      const result = await api<ScannedBill>(
        url(outlet) + '/lookup?code=' + encodeURIComponent(raw.trim()),
      );
      if (id === request.current) set(result);
    } catch {
      if (id === request.current)
        tell('Unable to find this slip. Check the outlet and connection, then scan again.');
    } finally {
      if (id === request.current) wait(false);
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) input.current?.focus();
        else {
          clear();
          showCamera(false);
        }
      }}
    >
      <summary className="ops-button">
        <ScanBarcode size={16} /> Scan Guest Check or Sales Receipt
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void lookup(input.current!.value);
        }}
      >
        <input
          ref={input}
          onChange={clear}
          autoComplete="off"
          aria-label="Slip barcode or QR code"
          placeholder="Scan or type code and press Enter"
          required
        />
        <button className="ops-button" disabled={busy}>
          {busy ? 'Checking…' : 'Find'}
        </button>
        <button
          type="button"
          className="ops-button"
          onClick={() => {
            clear();
            showCamera(!camera);
          }}
        >
          {camera ? 'Close camera' : 'Scan with camera'}
        </button>
      </form>
      {camera && <CameraReader slip read={lookup} />}
      {error && <span role="alert">{error}</span>}
      {found && (
        <div aria-live="polite">
          <b>
            {found.number} · {found.record}
          </b>{' '}
          · {found.status} · Total {money(found.total)} · Balance {money(found.due)}
          {counter && (
            <TillOrderDetailsButton key={found.number} outletId={outlet} number={found.number} />
          )}
          {!found.due ? (
            <strong> · No balance due</strong>
          ) : counter &&
            !['cart_pending', 'cancelled', 'expired', 'voided', 'refunded'].includes(
              found.status,
            ) ? (
            <button type="button" className="ops-button" onClick={() => review(found.number)}>
              Review payment
            </button>
          ) : (
            <span> · No till payment available</span>
          )}
        </div>
      )}
    </details>
  );
}

type MonitorRow = {
  exception?: string;
  reason?: string;
  received?: number;
  ref: string;
  number: string;
  amount: number;
  mode: string;
  state: string;
  terminal?: string;
  cashier?: string;
  delivery?: string;
  expires: string;
};
export function PaymentMonitor({ outlet }: { outlet: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, set] = useState('');
  const q = useQuery({
    queryKey: ['paystack-monitor', currentUser()?.id, outlet],
    refetchInterval: (query) => (query.state.data?.enabled ? 5000 : 60000),
    queryFn: () =>
      api<{ enabled: boolean; rows?: MonitorRow[]; ok: boolean }>(url(outlet) + '/monitor'),
    retry: false,
  });
  const [now, tick] = useState(Date.now);
  const [notice, notify] = useState('');
  const previous = useRef<Map<string, string> | undefined>(undefined);
  const enabled = q.data?.enabled;
  const refresh = q.refetch;
  useEffect(() => {
    if (!enabled) return;
    const socket = connectStaffRealtime();
    socket.on('collections.changed', () => void refresh());
    return () => {
      socket.disconnect();
    };
  }, [enabled, refresh, outlet]);
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [enabled]);
  const rows = (q.data?.rows ?? []).map((r) => ({
    ...r,
    state: r.exception
      ? 'review'
      : r.state === 'active' && Date.parse(r.expires) <= now
        ? 'expired'
        : r.state,
  }));
  const alerts = rows.filter((r) => r.state === 'review');
  useEffect(() => {
    if (!enabled || q.isError) {
      previous.current = undefined;
      notify('');
      return;
    }
    const changed = rows.filter(
      (r) =>
        previous.current &&
        previous.current.get(r.ref) !== r.state &&
        ['paid', 'expired', 'review'].includes(r.state),
    );
    if (changed.length)
      notify(
        changed
          .map(
            (r) =>
              r.number +
              ' · ' +
              (r.state === 'paid'
                ? 'Payment confirmed ' + money(r.amount)
                : r.state === 'review'
                  ? 'Check transfer with Finance'
                  : 'Transfer expired'),
          )
          .join(' / '),
      );
    previous.current = new Map(rows.map((r) => [r.ref, r.state]));
  }, [now, q.data, enabled, q.isError]);
  return (
    <>
      <PaymentLab outlet={outlet} />
      <button
        type="button"
        className="ops-button"
        onClick={() => {
          void q.refetch();
          dialog.current?.showModal();
        }}
      >
        <Landmark size={16} />
        Paystack activity
        {alerts.length > 0 && !q.isError ? ' · ' + alerts.length + ' for review' : ''}
      </button>
      {notice && (
        <button className="ops-button" type="button" onClick={() => notify('')}>
          <span role="status">{notice}</span> ×
        </button>
      )}
      <dialog className="pay-monitor" ref={dialog} aria-label="Paystack activity">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <h2 style={{ flex: 1 }}>Paystack activity</h2>
          <button className="ops-button" type="button" onClick={() => void q.refetch()}>
            Refresh
          </button>
          <button type="button" className="ops-button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        {q.isError ? (
          <p role="alert">
            Unable to confirm payments. Check with Finance before collecting again.
          </p>
        ) : !q.data ? (
          <p>Loading…</p>
        ) : !q.data.enabled ? (
          <p>
            Direct collections are off for this hotel. Use the authorised manual payment methods.
          </p>
        ) : (
          <>
            {!q.data.ok && (
              <p role="alert">Reconciliation pending. Verify receipts before retrying.</p>
            )}
            <p>Current outlet · Last 48 hours · Latest 150 requests</p>
            <div className="pay-counters">
              {['active', 'paid', 'review', 'expired'].map((state) => (
                <button
                  type="button"
                  className="ops-button"
                  key={state}
                  onClick={() => set(filter === state ? '' : state)}
                >
                  {state.toUpperCase()} · {rows.filter((r) => r.state === state).length}
                </button>
              ))}
            </div>
            <input
              style={{ width: '100%' }}
              value={filter}
              onChange={(e) => set(e.target.value)}
              aria-label="Search payment requests"
              placeholder="Order, cashier, reference, terminal or status"
            />
            {rows
              .filter((r) =>
                Object.values(r).join(' ').toLowerCase().includes(filter.trim().toLowerCase()),
              )
              .map((r) => (
                <article key={r.ref}>
                  <strong>
                    {r.number} · {money(r.amount)}
                  </strong>
                  <b>
                    {r.state === 'active'
                      ? 'Expires in ' + remaining(r.expires, now)
                      : r.state.toUpperCase()}
                  </b>
                  <small>
                    {r.ref} · {r.mode} {r.terminal} {r.delivery} {r.cashier}
                    {r.exception && (
                      <>
                        <br />
                        Received {money(r.received!)} · {r.exception} · {r.reason}. Contact Finance
                        before retrying.
                      </>
                    )}
                  </small>
                  <TillOrderDetailsButton outletId={outlet} number={r.number} />
                </article>
              ))}
            {!rows.length && <p>No recent requests for this outlet.</p>}
          </>
        )}
      </dialog>
    </>
  );
}
