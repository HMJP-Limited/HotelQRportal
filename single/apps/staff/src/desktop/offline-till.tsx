import { ReasonField } from '@hotelqr/report-ui';
import { PaymentFilter } from '../features/payment-filter.js';
import { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Wallet, X } from 'lucide-react';
import { pos } from './bridge.js';
import { usePosConnection } from './connection.js';
import type { StaffIdentity } from '../lib/auth.js';
import {
  directory,
  shifts,
  event,
  snapshot,
  openShift,
  closeShift,
  upload,
  recordPayment,
  usesInternalReference,
  reconcile,
  candidates,
  money,
  labels,
  totals,
  minor,
  refreshFinance,
  dayAt,
} from './offline-ledger.js';
import { offlineDay } from './offline-day.js';
import './offline-till.css';

export function OfflineTill({
  user,
  local,
  independent,
}: {
  user: StaffIdentity;
  local?: boolean;
  independent?: boolean;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const connection = usePosConnection();
  const client = useQueryClient();
  const [view, setView] = useState(false),
    [outlet, select] = useState(''),
    [day, date] = useState(''),
    [target, choose] = useState(''),
    [input, enter] = useState(''),
    [busy, wait] = useState(false),
    [message, notify] = useState('');
  const [, rerender] = useState(0);
  const eligible =
    !!pos?.independentUnlock && !pos.practice && user.roles.some((r) => r.role === 'cashier');
  const online = !independent && connection?.state === 'online';
  const offline = independent
    ? local
    : connection?.state === 'offline' || connection?.state === 'unavailable';
  useEffect(() => {
    if (!eligible) return;
    const refresh = () => rerender((v) => v + 1);
    window.addEventListener(event, refresh);
    window.addEventListener('hotelqr:outbox', refresh);
    return () => {
      window.removeEventListener(event, refresh);
      window.removeEventListener('hotelqr:outbox', refresh);
    };
  }, [eligible]);
  if (!eligible) return null;
  let history, options;
  try {
    history = shifts(user.id);
    options = directory(user);
  } catch {
    return <span>Offline till storage unavailable</span>;
  }
  const pending = history.filter((s) => !s.result);
  const o =
    options.find((o) => o.id === outlet) ??
    options.find((o) => o.id === pending[0]?.outlet) ??
    options[0];
  const snap = o ? snapshot(user.id, o.id) : null;
  const current = pending.find((s) => s.outlet === o?.id);
  const zone = current?.zone ?? snap?.zone ?? 'Africa/Lagos';
  const selected = day || current?.date || dayAt(Date.now(), zone);
  const shift = current?.date === selected ? current : undefined;
  const sums = shift && totals(shift);
  const report = view && o ? offlineDay(user, o, selected, zone, history) : null;
  const [paymentMethod, pickMethod] = useState('');
  const bills = (
    view && o && shift && !shift.closed && offline ? candidates(user.id, o.id) : []
  ).filter((b) => !paymentMethod || b.method === paymentMethod);
  const bill = bills.find((b) => (b.request || b.order) === target);
  const cash = bill?.method === 'cash_on_delivery';
  let change: number | undefined;
  if (cash && bill && input) {
    try {
      change = minor(input) - bill.amount;
    } catch {
      /* Validate on submission. */
    }
  }
  function reset() {
    choose('');
    enter('');
    notify('');
  }
  async function run(action: () => Promise<string> | string) {
    if (busy) return;
    wait(true);
    notify('');
    try {
      notify(await action());
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Check the shift and try again.');
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="pos-open-history"
        onClick={() => {
          reset();
          date('');
          select('');
          setView(true);
          modal.current?.showModal();
        }}
      >
        <Wallet size={18} /> Offline till{pending.length ? ' (' + pending.length + ')' : ''}
      </button>
      {createPortal(
        <dialog
          ref={modal}
          className="offline-till"
          aria-label="Offline till"
          onClose={() => setView(false)}
        >
          <header>
            <h2>Offline till</h2>
            <span>
              {online
                ? 'Online · reconciliation'
                : offline
                  ? 'Offline · local records'
                  : 'Sign in online to sync'}
            </span>
            <select
              aria-label="Till outlet"
              disabled={busy}
              value={o?.id ?? ''}
              onChange={(e) => {
                select(e.target.value);
                date('');
                reset();
              }}
            >
              {options.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <input
              aria-label="Summary date"
              type="date"
              value={selected}
              disabled={busy}
              onChange={(e) => {
                date(e.target.value);
                reset();
              }}
            />
            <button aria-label="Close offline till" onClick={() => modal.current?.close()}>
              <X size={20} />
            </button>
          </header>
          {message && <strong role="status">{message}</strong>}
          {!o || !report ? (
            <p>Sign in online and sync a cashier outlet to use this till.</p>
          ) : (
            <main key={o.id + selected}>
              <section>
                <h3>
                  {shift ? (shift.closed ? 'Review closed shift' : 'Open shift') : 'Shift control'}
                </h3>
                {!shift ? (
                  current ? (
                    <button onClick={() => date(current.date)}>
                      Return to shift · {current.date}
                    </button>
                  ) : (
                    <>
                      <p>
                        {snap
                          ? 'Last sync · ' +
                            new Date(snap.at).toLocaleString('en-GB', { timeZone: zone })
                          : 'No till snapshot saved.'}
                      </p>
                      {online ? (
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await refreshFinance(user, o);
                              return 'Till synced. Open an offline shift during an outage.';
                            })
                          }
                        >
                          Sync till
                        </button>
                      ) : offline && selected === dayAt(Date.now(), zone) ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const data = new FormData(e.currentTarget);
                            void run(() => {
                              openShift(user.id, o.id, String(data.get('float')));
                              return 'Shift saved on this computer.';
                            });
                          }}
                        >
                          {snap?.shift ? (
                            <p>
                              Continue {snap.shift.name} with {money(snap.shift.baseline)} expected
                              cash. Posting closes that till.
                            </p>
                          ) : (
                            <label>
                              Opening float (NGN)
                              <input required name="float" inputMode="decimal" />
                            </label>
                          )}
                          <button disabled={busy}>Open offline shift</button>
                        </form>
                      ) : null}
                      <p>
                        Sync today’s open business day online before an outage. Only record a full
                        balance once. Never enter card numbers or PINs.
                      </p>
                    </>
                  )
                ) : (
                  sums && (
                    <>
                      <p>
                        Opening {money(shift.opening)} · Starting cash {money(shift.baseline)} ·
                        Expected <b>{money(sums.expected)}</b>
                      </p>
                      {!shift.closed ? (
                        <>
                          {offline ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (!bill) return;
                                void run(() => {
                                  const saved = recordPayment(user.id, shift.id, bill, input);
                                  reset();
                                  return saved.reference
                                    ? 'Saved for verification. Payment is still pending.'
                                    : 'Cash recorded locally · Change ' +
                                        money(saved.tendered! - saved.amount);
                                });
                              }}
                            >
                              <PaymentFilter
                                outstanding
                                value={paymentMethod}
                                change={(v) => {
                                  reset();
                                  pickMethod(v);
                                }}
                              />
                              <label>
                                Unpaid order
                                <select
                                  required
                                  value={target}
                                  onChange={(e) => {
                                    reset();
                                    choose(e.target.value);
                                  }}
                                >
                                  <option value="">Select bill ({bills.length})</option>
                                  {bills.map((b) => (
                                    <option
                                      key={b.order || b.request}
                                      value={b.order || b.request || ''}
                                    >
                                      {b.number} · {b.location} · {labels[b.method]} ·{' '}
                                      {money(b.amount)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              {bill && (
                                <>
                                  <b>
                                    {bill.number} · {bill.location} · {money(bill.amount)}
                                  </b>
                                  <label>
                                    {cash ? 'Cash tendered (NGN)' : 'Payment reference (optional)'}
                                    <input
                                      required={cash}
                                      autoComplete="off"
                                      maxLength={80}
                                      value={input}
                                      onChange={(e) => enter(e.target.value)}
                                    />
                                  </label>
                                  {cash ? (
                                    change != null && (
                                      <span>
                                        {change < 0 ? 'Short ' : 'Change '}
                                        {money(Math.abs(change))}
                                      </span>
                                    )
                                  ) : (
                                    <span>
                                      Blank references use an internal ID. Verify online before
                                      posting. Never enter card details.
                                    </span>
                                  )}
                                  <label>
                                    <input type="checkbox" required /> I checked the bill and{' '}
                                    {cash ? 'received cash' : 'checked the payment details'}
                                  </label>
                                  <button disabled={busy}>Record offline payment</button>
                                </>
                              )}
                            </form>
                          ) : (
                            <p>
                              Connection restored. Close this shift before taking online payments.
                            </p>
                          )}
                          {(!bill || !offline) && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                const data = new FormData(e.currentTarget);
                                void run(() => {
                                  closeShift(user.id, shift.id, String(data.get('count')));
                                  return 'Closed locally. Reconcile online as the same cashier.';
                                });
                              }}
                            >
                              <label>
                                Counted cash including float (NGN)
                                <input name="count" required inputMode="decimal" />
                              </label>
                              <label>
                                <input type="checkbox" required /> Finish this shift and freeze its
                                records
                              </label>
                              <button disabled={busy}>Close offline shift</button>
                            </form>
                          )}
                        </>
                      ) : (
                        <>
                          <p>
                            Counted {money(shift.counted!)} · Variance {money(sums.variance!)}
                            <br />
                            {shift.submitted
                              ? 'Uploaded · waiting for verification'
                              : 'Awaiting upload'}{' '}
                            · {shift.entries.length} entries
                          </p>
                          {online ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                const data = new FormData(e.currentTarget);
                                void run(async () => {
                                  const result = await reconcile(user.id, shift.id, data);
                                  if (result.resolved)
                                    return 'The owner reviewed this shift without posting. Check Finance before collecting.';
                                  void client.invalidateQueries();
                                  await refreshFinance(user, o).catch(() => {});
                                  return 'Reconciled. Rejected entries remain unpaid. Check Finance for final balances.';
                                });
                              }}
                            >
                              {
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    run(async () => {
                                      await upload(user.id, shift);
                                      return 'Review status refreshed. Check Finance before posting.';
                                    })
                                  }
                                >
                                  {shift.submitted ? 'Refresh review status' : 'Upload for review'}
                                </button>
                              }
                              <p>
                                Check the bank statement or approved POS slip. Re-enter any supplied
                                reference. For entries without one, verify the amount and order
                                individually. Reject unmatched payments with a reason.
                              </p>
                              {shift.entries
                                .filter((e) => e.reference)
                                .map((e) => (
                                  <fieldset key={e.id}>
                                    <legend>
                                      {labels[e.method]} · {money(e.amount)} · {e.number}
                                    </legend>
                                    {usesInternalReference(e) ? (
                                      <label>
                                        <input type="checkbox" name={'verified-' + e.id} /> I
                                        matched this amount and order to the bank credit or approved
                                        POS slip.
                                      </label>
                                    ) : (
                                      <input
                                        name={e.id}
                                        maxLength={80}
                                        autoComplete="off"
                                        aria-label={'Verify ' + labels[e.method]}
                                        placeholder="Confirmed reference"
                                      />
                                    )}
                                    <label>
                                      <input name={'reject-' + e.id} type="checkbox" /> Reject and
                                      leave unpaid
                                    </label>
                                    <ReasonField
                                      category="finance"
                                      name={'reason-' + e.id}
                                      maxLength={200}
                                      aria-label={'Reason ' + e.number}
                                      placeholder="Reason if rejected"
                                    />
                                  </fieldset>
                                ))}
                              {!!sums.variance && (
                                <label>
                                  Variance reason
                                  <ReasonField
                                    category="finance"
                                    name="variance"
                                    minLength={5}
                                    maxLength={200}
                                    required
                                  />
                                </label>
                              )}
                              <label>
                                <input type="checkbox" name="checked" required /> I verified the
                                cash count and all credited payments. Post and close the till.
                              </label>
                              <button disabled={busy}>Reconcile shift</button>
                            </form>
                          ) : (
                            <p>
                              Sign back in online as {user.name}. Open More → Offline till. Do not
                              collect these payments again.
                            </p>
                          )}
                        </>
                      )}
                    </>
                  )
                )}
              </section>
              <section>
                <h3>Daily summary · offline activity</h3>
                <p>
                  {user.name} · {o.name} · {selected} · {zone}
                </p>
                <div className="off-grid">
                  {[
                    ['Orders', report.totals.orders],
                    ['Sales', money(report.totals.sales)],
                    ['Cash', money(report.totals.cash)],
                    ['POS verified', money(report.totals.terminal)],
                    ['Transfer verified', money(report.totals.transfer)],
                    ['Unverified', money(report.offline!.pending)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      {label}
                      <b>{value}</b>
                    </div>
                  ))}
                </div>
                <p>
                  Only this cashier’s local records. Sales cover offline orders. Collections can
                  include earlier bills. Use Finance for final totals.
                </p>
                {(['full', 'main', 'orders', 'payments', 'pending'] as const).map((variant) => (
                  <button
                    key={variant}
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const { documentPdf } = await import('./summary-document.js');
                        const { storedTemplates } = await import('./template-cache.js');
                        const { templateFor } = await import('./print-template.js');
                        const t = storedTemplates(user.id, o.id);
                        const style = templateFor(t, o, 'summary');
                        const document = {
                          ...report,
                          style,
                          paper: style.paper,
                          design: t.design,
                          logo: t.logo,
                          property: t.name,
                        };
                        return (
                          (await pos!.print(
                            (await documentPdf(document, variant)) as ArrayBuffer,
                            'LOCAL-DAY-' + crypto.randomUUID() + '-' + style.paper,
                            o.id,
                            user.id,
                            undefined,
                            zone,
                            {
                              kind: variant === 'main' || variant === 'full' ? 'summary' : variant,
                              embedded: style.copies,
                              rules: t.rules ?? [],
                            },
                          )) ?? 'Check print queue.'
                        );
                      })
                    }
                  >
                    {
                      {
                        full: 'Print offline summary',
                        main: 'Without transactions',
                        orders: 'Orders only',
                        payments: 'Payments only',
                        pending: 'Not Paid',
                      }[variant]
                    }
                  </button>
                ))}
                {history
                  .filter((s) => s.outlet === o.id && s.date === selected)
                  .map((s) => (
                    <article key={s.id}>
                      <h4>
                        {s.result
                          ? s.result.resolved
                            ? 'Reviewed without posting'
                            : 'Reconciled'
                          : s.closed
                            ? 'Pending reconciliation'
                            : 'Recording'}{' '}
                        · {new Date(s.opened).toLocaleTimeString('en-GB', { timeZone: zone })}
                      </h4>
                      {s.result && (
                        <p>
                          Expected {money(s.result.expected)} · Counted {money(s.result.counted)} ·
                          Variance {money(s.result.variance)}
                        </p>
                      )}
                      {s.entries.map((e) => (
                        <div key={e.id}>
                          <b>
                            {e.location} · {e.number} · {money(e.amount)}
                          </b>
                          <br />
                          {labels[e.method]} ·{' '}
                          {s.result?.rejected.find((r) => r.id === e.id)?.reason ||
                            s.result?.posted.find((p) => p.id === e.id)?.number ||
                            (usesInternalReference(e)
                              ? 'Unverified · internal ID'
                              : e.reference
                                ? 'Unverified · …' + e.reference.slice(-3)
                                : 'Local cash')}
                          {e.tendered != null ? ' · Change ' + money(e.tendered - e.amount) : ''}
                        </div>
                      ))}
                    </article>
                  ))}
                <details>
                  <summary>Items and orders</summary>
                  {report.items.map((i) => (
                    <p key={i.name}>
                      {i.qty} × {i.name} · {money(i.amount)}
                    </p>
                  ))}
                  {report.bills.map((b) => (
                    <p key={b.number}>
                      {b.number} · {b.status} · {money(b.amount)}
                    </p>
                  ))}
                </details>
              </section>
            </main>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}
