import { submitDocument, browserDocument } from '../assisted-orders/order-document.js';
import { fetchPrintPdf } from '../../lib/api.js';
import { pos } from '../../desktop/bridge.js';
import { PrintOrder, PrintLookup } from '../assisted-orders/print-order.js';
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
  async function submit() {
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
    <section className={pos ? 'assisted-panel pos-tables' : 'assisted-panel'}>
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
        className={pos ? 'pos-check-panel' : undefined}
        style={!pos ? { display: 'contents' } : undefined}
      >
        <h2>Table checks</h2>
        <details>
          <summary className="ops-button">Print order documents</summary>
          <PrintLookup key={outletId} outletId={outletId} />
        </details>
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
        {query.isError && <p role="alert">Could not load open checks.</p>}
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
          current &&
          current.rounds.some((r) => r.dueMinor > 0 && r.paymentMethod === 'cash_on_delivery') &&
          (card || rooms.length > 0) && (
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
        <div>
          {current && (
            <button
              className="ops-button"
              disabled={busy}
              onClick={async () => {
                working(true);
                say('');
                try {
                  const op = currentUser()!.id;
                  const { blob, name } = await fetchPrintPdf(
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
            className="ops-button"
            disabled={!table || !query.isSuccess || busy || due > 0}
            onClick={() => void submit()}
          >
            {current ? 'Close settled check' : 'Open table check'}
          </button>
        </div>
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
    [method, payWith] = useState(card ? 'card' : 'room'),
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
      onSubmit={async (e) => {
        e.preventDefault();
        if (!round) return;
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
      <label>
        Round
        <select
          required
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
