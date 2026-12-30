import { OrderTimes } from '../order-times';
import { submitDocument, browserDocument } from '../assisted-orders/order-document.js';
import { fetchPrintPdf } from '../../lib/api.js';
import { pos } from '../../desktop/bridge.js';
import { PrintOrder, PrintLookup } from '../assisted-orders/print-order.js';
import { Armchair, ReceiptText, RefreshCw, Search, ArrowLeft, Printer } from 'lucide-react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
type Check = {
  id: string;
  tableId: string;
  hotel: string;
  outlet: string;
  openedAt: string;
  rounds: {
    placedAt: string;
    id: string;
    number: string;
    status: string;
    paymentMethod: string;
    totalMinor: number;
    vat: string;
    taxMinor: number;
    serviceChargeMinor: number;
    tipMinor: number | null;
    creditMinor: number;
    dueMinor: number;
    lines: {
      id: string;
      quantity: number;
      name: string;
      amountMinor: number;
      unitMinor: number;
      modifiers: string[];
    }[];
  }[];
};
export function TableChecks({
  canSettle,
  outletId,
  tables,
  currency,
  rooms,
  card,
  transfer,
}: {
  canSettle: boolean;
  outletId: string;
  tables: { id: string; label: string }[];
  currency: string;
  rooms: { id: string; number: string }[];
  card: boolean;
  transfer: boolean;
}) {
  const base = '/api/v1/staff/outlets/' + outletId + '/checks';
  const [table, select] = useState(''),
    [notice, say] = useState(''),
    [busy, working] = useState(false);
  const query = useQuery({
    queryKey: ['dining-checks', currentUser()?.id, outletId],
    queryFn: () => api<Check[]>(base),
    refetchInterval: 15000,
  });
  const current = query.data?.find((c) => c.tableId === table);
  const due = current?.rounds.reduce((sum, r) => sum + r.dueMinor, 0) ?? 0;
  const money = (n: number) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n / 100);
  const [find, setFind] = useState(''),
    [state, setState] = useState('all');
  const [inspect, setInspect] = useState(false);
  const tableName = (label: string) => 'Table ' + label.replace(/^table\s+/i, '');
  const roundCount = (c: Check) => c.rounds.length + (c.rounds.length === 1 ? ' round' : ' rounds');
  const seats = tables.map((t) => {
    const check = query.data?.find((c) => c.tableId === t.id);
    const balance = check?.rounds.reduce((total, r) => total + r.dueMinor, 0) ?? 0;
    return { ...t, check, balance };
  });
  const matches = seats.filter(
    (t) =>
      (state === 'all' ||
        (state === 'due' && t.balance > 0) ||
        (state === 'open' && !!t.check) ||
        (state === 'free' && !t.check)) &&
      [tableName(t.label), ...(t.check?.rounds.map((r) => r.number) ?? [])].some((value) =>
        value.toLowerCase().includes(find.trim().toLowerCase()),
      ),
  );
  const selected = seats.find((t) => t.id === table);
  const selectTable = (id: string) => {
    select(id);
    say('');
    setInspect(!!id);
    requestAnimationFrame(() => document.getElementById('check-details')?.focus());
  };
  const canWrite = !!selected && query.isSuccess && !busy;
  async function submit() {
    if (!canWrite || due > 0) return;
    working(true);
    say('');
    try {
      await api(base + (current ? '/' + current.id + '/close' : ''), {
        method: 'POST',
        body: JSON.stringify(current ? {} : { tableId: table, requestId: crypto.randomUUID() }),
      });
      say(current ? 'Check closed.' : 'Check opened. New table orders will appear as rounds.');
      await query.refetch();
    } catch (e) {
      say(e instanceof Error ? e.message : 'Unable to update check.');
    } finally {
      working(false);
    }
  }
  return (
    <section className={pos ? 'assisted-panel pos-tables' : 'check-space'} data-inspect={inspect}>
      {!pos && (
        <section className="desk-panel check-tables" aria-label="Table directory">
          <header>
            <h2>Tables</h2>
            <button
              className="ops-button"
              disabled={query.isFetching || busy}
              onClick={() => void query.refetch()}
            >
              <RefreshCw /> Refresh
            </button>
          </header>
          <div className="check-counts" role="group" aria-label="Check status">
            {[
              { key: 'all', label: 'All tables', count: seats.length },
              { key: 'open', label: 'Open', count: seats.filter((t) => t.check).length },
              {
                key: 'due',
                label: 'Balance due',
                count: seats.filter((t) => t.balance > 0).length,
              },
              { key: 'free', label: 'No check', count: seats.filter((t) => !t.check).length },
            ].map((stat) => (
              <button
                key={stat.key}
                aria-pressed={state === stat.key}
                onClick={() => setState(stat.key)}
              >
                <b>{query.isSuccess ? stat.count : '—'}</b>
                {stat.label}
              </button>
            ))}
          </div>
          <div className="check-search">
            <Search size={17} />
            <input
              type="search"
              placeholder="Find table or order number"
              aria-label="Find table or order number"
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
          </div>
          {query.isError ? (
            <p role="alert">Could not load open checks. Refresh to retry.</p>
          ) : !query.data ? (
            <p>Checking tables…</p>
          ) : (
            <>
              <div className="check-grid">
                {matches.map((t) => (
                  <button
                    key={t.id}
                    aria-pressed={t.id === table}
                    disabled={busy}
                    data-check={t.balance ? 'due' : t.check ? 'open' : 'free'}
                    onClick={() => selectTable(t.id)}
                  >
                    <span>
                      <Armchair size={17} />
                      {tableName(t.label)}
                    </span>
                    <small>
                      {!t.check
                        ? 'No open check'
                        : t.balance
                          ? 'Balance due'
                          : t.check.rounds.length
                            ? 'Settled'
                            : 'Awaiting order'}
                    </small>
                    <strong>
                      {t.balance
                        ? money(t.balance)
                        : t.check
                          ? roundCount(t.check)
                          : 'Open a check'}
                    </strong>
                  </button>
                ))}
              </div>
              {!matches.length && (
                <p>
                  {tables.length
                    ? 'No tables match these filters.'
                    : 'No tables assigned to this outlet.'}
                </p>
              )}
              <div className="check-total">
                <span>Outstanding across all tables</span>
                <strong>{money(seats.reduce((sum, t) => sum + t.balance, 0))}</strong>
              </div>
            </>
          )}
        </section>
      )}
      {pos && (
        <div className="pos-table-grid">
          {tables.map((t) => {
            const opened = query.data?.find((c) => c.tableId === t.id);
            const outstanding = opened?.rounds.reduce((sum, r) => sum + r.dueMinor, 0);
            return (
              <button
                className="ops-button"
                type="button"
                key={t.id}
                aria-pressed={t.id === table}
                data-open={!!opened}
                onClick={() => {
                  select(t.id);
                  say('');
                }}
              >
                <strong>Table {t.label}</strong>
                <small>
                  {query.isError
                    ? 'Unavailable'
                    : !query.data
                      ? 'Checking…'
                      : !opened
                        ? 'No open check'
                        : outstanding
                          ? money(outstanding)
                          : 'Open · no balance'}
                </small>
              </button>
            );
          })}
          {!tables.length && <p>No tables assigned to this outlet.</p>}
        </div>
      )}
      <div
        className={pos ? 'pos-check-panel' : 'check-details desk-panel'}
        id="check-details"
        tabIndex={-1}
      >
        {pos ? (
          <h2>Table checks</h2>
        ) : (
          <>
            <button
              className="ops-button check-back"
              disabled={busy}
              onClick={() => {
                setInspect(false);
                select('');
                say('');
                requestAnimationFrame(() =>
                  document.querySelector<HTMLButtonElement>('.check-grid button')?.focus(),
                );
              }}
            >
              <ArrowLeft />
              All tables
            </button>
            <header>
              <h2>{selected ? tableName(selected.label) : 'Guest check'}</h2>
              {current && <b>{roundCount(current)}</b>}
            </header>
            {!selected && (
              <div className="check-intro">
                <ReceiptText size={32} />
                <strong>Select a table</strong>
                <p>Open a check or review orders and payments.</p>
              </div>
            )}
            {selected && !current && query.isSuccess && (
              <p>Opening a check groups new table orders into rounds.</p>
            )}
          </>
        )}
        <details>
          <summary className="ops-button">
            <Printer /> Print order documents
          </summary>
          <PrintLookup key={outletId} outletId={outletId} />
        </details>
        {pos && (
          <label>
            Table
            <select
              value={table}
              onChange={(e) => {
                select(e.target.value);
                say('');
              }}
            >
              <option value="">Select a table</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                  {query.data?.some((c) => c.tableId === t.id) ? ' · open' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        {query.isError && (pos || inspect) && <p role="alert">Could not load open checks.</p>}
        {notice && <p role="status">{notice}</p>}
        {current && (
          <article className="dining-check-print">
            <h3>{current.hotel} · Guest check</h3>
            <strong>
              {current.outlet} (Table{' '}
              {tables.find((t) => t.id === table)?.label.replace(/^table\s+/i, '')})
            </strong>
            {current.rounds.length === 0 && <p>Awaiting the first round.</p>}
            {current.rounds.map((r) => (
              <div key={r.id}>
                <h4>{r.number}</h4>
                <OrderTimes order={r} />
                <ul>
                  {r.lines.map((l) => (
                    <li key={l.id}>
                      <span>
                        {l.quantity} × {l.name}
                        {l.quantity > 1 && l.unitMinor != null && (
                          <small> @ {money(l.unitMinor)}</small>
                        )}
                        {l.modifiers?.map((mod, i) => (
                          <small key={i} style={{ display: 'block' }}>
                            + {mod}
                          </small>
                        ))}
                      </span>
                      <span>{money(l.amountMinor)}</span>
                    </li>
                  ))}
                </ul>
                {r.creditMinor > 0 && <small>Adjustment −{money(r.creditMinor)}</small>}
                {r.serviceChargeMinor > 0 && (
                  <small>Service charge {money(r.serviceChargeMinor)}</small>
                )}
                {!!r.tipMinor && <small>Gratuity {money(r.tipMinor)}</small>}
                {r.taxMinor > 0 && (
                  <small>
                    {r.vat} {money(r.taxMinor)}
                  </small>
                )}
                {current.rounds.length > 1 && (
                  <p>
                    Round total {money(r.totalMinor)}
                    {r.dueMinor > 0 ? ' · Outstanding ' + money(r.dueMinor) : ''}
                  </p>
                )}
                <PrintOrder outletId={outletId} reference={r.id} />
              </div>
            ))}
            {current.rounds.length > 0 && (
              <>
                <strong>
                  TOTAL {money(current.rounds.reduce((sum, r) => sum + r.totalMinor, 0))}
                </strong>
                <strong>{due > 0 ? 'Balance outstanding ' + money(due) : 'Paid'}</strong>
                <small>Thank you for choosing us.</small>
              </>
            )}
          </article>
        )}
        {canSettle &&
          query.isSuccess &&
          current &&
          current.rounds.some((r) => r.dueMinor > 0 && r.paymentMethod === 'cash_on_delivery') &&
          (card || transfer || rooms.length > 0) && (
            <CheckPayment
              key={current.id}
              check={current}
              base={base}
              currency={currency}
              rooms={rooms}
              card={card}
              transfer={transfer}
              refresh={() => query.refetch()}
            />
          )}
        {(pos || selected) && (
          <div className="ops-actions">
            {current && (
              <button
                className="ops-button"
                disabled={busy || !current.rounds.length || !query.isSuccess}
                onClick={async () => {
                  working(true);
                  say('');
                  try {
                    const op = currentUser()!.id;
                    const { blob, name, copies, repeat } = await fetchPrintPdf(
                      base + '/' + current.id + '/print.pdf',
                    );
                    if (!pos) {
                      browserDocument(blob, 'combined.pdf', true);
                      return;
                    }
                    const ref = current.rounds[0]!.number;
                    say(
                      await submitDocument(
                        blob,
                        (name ?? 'combined') + '-' + ref + '-' + current.rounds.length,
                        outletId,
                        op,
                        ref,
                        'combined',
                        undefined,
                        repeat,
                        undefined,
                        copies,
                      ),
                    );
                  } catch {
                    say('Bill not confirmed. Check the receipt printer before retrying.');
                  } finally {
                    working(false);
                  }
                }}
              >
                Print guest check
              </button>
            )}{' '}
            <button
              className="ops-button is-primary"
              disabled={!canWrite || due > 0}
              onClick={() => void submit()}
            >
              {current ? 'Close settled check' : 'Open table check'}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function CheckPayment({
  check,
  base,
  currency,
  rooms,
  card,
  transfer,
  refresh,
}: {
  check: Check;
  base: string;
  currency: string;
  rooms: { id: string; number: string }[];
  card: boolean;
  transfer: boolean;
  refresh: () => Promise<unknown>;
}) {
  const [id, choose] = useState(''),
    [amount, apply] = useState(''),
    [method, payWith] = useState(card ? 'card' : transfer ? 'bank_transfer' : 'room'),
    [link, setLink] = useState(''),
    [notice, say] = useState(''),
    [busy, working] = useState(false);
  const rounds = check.rounds.filter(
    (r) => r.dueMinor > 0 && r.paymentMethod === 'cash_on_delivery',
  );
  const round = rounds.find((r) => r.id === id);
  return (
    <form
      className="assisted-editor"
      onChange={() => {
        setLink('');
        say('');
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!round || busy) return;
        const f = new FormData(e.currentTarget),
          value = Math.round(Number(amount) * 100);
        if (!Number.isSafeInteger(value) || value <= 0 || value > round.dueMinor) {
          say('Enter an amount within the outstanding balance.');
          return;
        }
        const key =
          'hotelqr.check.part.' +
          currentUser()?.id +
          '.' +
          round.id +
          '.' +
          method +
          '.' +
          round.dueMinor +
          '.' +
          value;
        working(true);
        say('');
        setLink('');
        try {
          const requestId = sessionStorage.getItem(key) ?? crypto.randomUUID();
          sessionStorage.setItem(key, requestId);
          const result = await api<{ checkoutUrl?: string; posted?: boolean }>(
            base + '/' + check.id + '/rounds/' + round.id + '/pay',
            {
              method: 'POST',
              body: JSON.stringify({
                method,
                requestId,
                amountMinor: value,
                ...(method === 'room'
                  ? { roomId: f.get('room'), guestName: f.get('guest') }
                  : { email: f.get('email') }),
              }),
            },
          );
          if (result.checkoutUrl) {
            if (new URL(result.checkoutUrl).protocol !== 'https:')
              throw Error('Invalid checkout link');
            setLink(result.checkoutUrl);
            say('Awaiting provider confirmation.');
          } else {
            sessionStorage.removeItem(key);
            say('Charge posted to the verified folio.');
          }
          await refresh();
        } catch (err) {
          say(err instanceof Error ? err.message : 'Could not settle payment.');
        } finally {
          working(false);
        }
      }}
    >
      <h3>Split payment</h3>
      {round && (
        <p>
          Available balance ·{' '}
          {new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(
            round.dueMinor / 100,
          )}
        </p>
      )}
      <label>
        Round
        <select
          required
          aria-label="Round"
          value={id}
          onChange={(e) => {
            choose(e.target.value);
            apply(((rounds.find((r) => r.id === e.target.value)?.dueMinor ?? 0) / 100).toFixed(2));
            setLink('');
          }}
        >
          <option value="">Select a round</option>
          {rounds.map((r) => (
            <option key={r.id} value={r.id}>
              {r.number} · {(r.dueMinor / 100).toFixed(2)} due
            </option>
          ))}
        </select>
      </label>
      {round && (
        <>
          <label>
            Apply an item amount
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value)
                  apply((Math.min(Number(e.target.value), round.dueMinor) / 100).toFixed(2));
              }}
            >
              <option value="">Custom amount</option>
              {round.lines.map((l) => (
                <option key={l.id} value={l.amountMinor}>
                  {l.quantity} × {l.name} · {(l.amountMinor / 100).toFixed(2)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Amount ({currency})
            <input
              type="number"
              step=".01"
              min=".01"
              max={round.dueMinor / 100}
              value={amount}
              onChange={(e) => apply(e.target.value)}
              required
            />
          </label>
          <label>
            Payment method
            <select
              aria-label="Payment method"
              value={method}
              onChange={(e) => {
                payWith(e.target.value);
                setLink('');
              }}
            >
              {card && <option value="card">Hosted card</option>}
              {transfer && <option value="bank_transfer">Verified bank transfer</option>}
              {rooms.length > 0 && <option value="room">Charge occupied room</option>}
            </select>
          </label>
          {method === 'room' ? (
            <>
              <label>
                Room
                <select name="room" required>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.number}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Registered guest name
                <input name="guest" minLength={2} maxLength={200} required autoComplete="off" />
              </label>
            </>
          ) : (
            <label>
              Guest email for payment provider
              <input type="email" name="email" required />
            </label>
          )}
          <button className="ops-button" disabled={busy}>
            {method === 'room' ? 'Verify and post charge' : 'Prepare secure payment'}
          </button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {link && (
        <a className="ops-button is-primary" href={link} target="_blank" rel="noopener noreferrer">
          Open secure payment
        </a>
      )}
    </form>
  );
}
