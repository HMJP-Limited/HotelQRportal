import { useState, useEffect } from 'react';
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
    queryFn: () => api<{ methods: string[]; mode: string; terminals: string[] }>(base),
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
  useEffect(() => {
    if (data?.state === 'paid') done();
  }, [data?.state]);
  if (!choices.length) return null;
  const selected = choice || choices[0],
    terminals = options.data?.terminals ?? [];
  const active = data?.state === 'active' && Date.parse(data.expires) > Date.now();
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
          <small>
            Valid until {new Date(data.expires).toLocaleString()} · Awaiting verified payment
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
            <select
              aria-label="Paystack terminal"
              value={terminal || terminals[0]}
              onChange={(e) => setTerminal(e.target.value)}
            >
              {terminals.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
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
                    terminal: selected === 'terminal' ? terminal || terminals[0] : undefined,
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
        <span>Check payment status before collecting again.</span>
      )}
      {error && <span role="alert">{error}</span>}
      <button className="ops-button" type="button" onClick={() => void status.refetch()}>
        Refresh payment status
      </button>
    </div>
  );
}
export function ScanCheck({ outlet }: { outlet: string }) {
  const [found, set] = useState<{
      number: string;
      record: string;
      total: number;
      due: number;
      status: string;
    }>(),
    [error, tell] = useState('');
  return (
    <details>
      <summary className="ops-button">
        <ScanBarcode size={16} /> Scan Guest Check
      </summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = e.currentTarget;
          const code = String(new FormData(f).get('code')).trim().toUpperCase();
          set(undefined);
          tell('');
          try {
            set(await api(url(outlet) + '/lookup?code=' + encodeURIComponent(code)));
          } catch {
            tell('Check not found. Confirm outlet or scan again.');
          }
          f.reset();
        }}
      >
        <input
          name="code"
          aria-label="Guest Check scanner"
          placeholder="Scan code and press Enter"
          required
        />
        <button className="ops-button">Find</button>
      </form>
      {error && <span role="alert">{error}</span>}
      {found && (
        <div>
          <b>
            {found.number} · {found.record}
          </b>{' '}
          · {found.status} · Total {money(found.total)} · Balance {money(found.due)}
          {found.due > 0 && <TillOrderDetailsButton outletId={outlet} number={found.number} />}
        </div>
      )}
    </details>
  );
}
