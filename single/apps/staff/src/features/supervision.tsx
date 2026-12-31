import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { currentUser } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { requireSync } from './terminal-health.js';
import './supervision.css';
type Part = {
  outlet: string;
  staff: string | null;
  amount: number;
  due: number;
  section: string;
  items: { qty: number; name: string }[];
  stage?: string;
  accepted?: string;
  ready?: string;
  print?: string;
};
type Order = {
  number: string;
  origin: string;
  orderedBy: string;
  placed: string;
  paid: string;
  delivered: string;
  status: string;
  currency: string;
  total: number;
  due: number;
  parts: Part[];
};
const root = (p: string) => '/api/v1/staff/hotel-operations/' + p;
export function supervisorOnly(p: string) {
  const roles = currentUser()?.roles.filter((r) => r.propertyId === p) ?? [];
  return (
    roles.some((r) => r.role === 'supervisor') &&
    !roles.some((r) =>
      [
        'hotel_manager',
        'manager',
        'property_admin',
        'group_admin',
        'cashier',
        'kitchen',
        'bar',
      ].includes(r.role),
    )
  );
}
export function SplitReview({
  property,
  initial = '',
  direction = '',
  report,
}: {
  property: string;
  initial?: string;
  direction?: string;
  report?: (n: string) => void;
}) {
  const [search, set] = useState(initial),
    [day, date] = useState(''),
    [site, filter] = useState('');
  const q = useQuery({
    queryKey: ['split-review', property, currentUser()?.id, search, day],
    queryFn: () =>
      api<{ orders: Order[]; more: boolean }>(
        root(property) + '/split-review?' + new URLSearchParams({ search, day }),
      ),
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  const stamp = (s?: string) =>
    s
      ? new Date(s).toLocaleString('en-GB', {
          timeZone: 'Africa/Lagos',
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : '—';
  const incoming = direction === '/split-incoming',
    outgoing = direction === '/split-outgoing';
  const sites = (o: Order) =>
    incoming
      ? o.parts.filter((r) => r.outlet !== o.origin).map((r) => r.outlet)
      : outgoing
        ? [o.origin]
        : [o.origin, ...o.parts.map((r) => r.outlet)];
  const list = q.data?.orders ?? [];
  return (
    <section className="sv">
      <h2>{incoming ? 'Incoming orders' : outgoing ? 'Outgoing orders' : 'Split review'}</h2>
      <p>
        Read only · Africa/Lagos · Each total includes every outlet once. Payment does not confirm
        delivery.
      </p>
      <form
        className="sv-row"
        onSubmit={(e) => {
          e.preventDefault();
          set(String(new FormData(e.currentTarget).get('order')).trim());
          filter('');
        }}
      >
        <label>
          Order number
          <input name="order" defaultValue={initial} type="search" />
        </label>
        <label>
          Order date
          <input
            type="date"
            value={day}
            onChange={(e) => {
              date(e.target.value);
              filter('');
            }}
          />
        </label>
        <label>
          {incoming ? 'Receiving outlet' : outgoing ? 'Origin' : 'Outlet'}
          <select value={site} onChange={(e) => filter(e.target.value)}>
            <option value="">All visible outlets</option>
            {[...new Set(list.flatMap(sites))].sort().map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <button className="primary">Find order</button>
      </form>
      {q.isError ? (
        <button onClick={() => void q.refetch()}>Review unavailable · Retry</button>
      ) : !q.data ? (
        'Opening split orders…'
      ) : (
        <>
          {q.data.more && (
            <p>Latest 100 matches. Narrow by order or date before filtering by outlet.</p>
          )}
          {!list.length && <p>No matching split in your scope. Check the date and order number.</p>}
          {list
            .filter((o) => !site || sites(o).includes(site))
            .map((o) => {
              const money = (v: number) =>
                new Intl.NumberFormat('en-NG', { style: 'currency', currency: o.currency }).format(
                  v / 100,
                );
              return (
                <details key={o.number} open={!!search && list.length === 1}>
                  <summary>
                    <b>
                      {o.number} · {o.origin} · {money(o.total)}
                    </b>{' '}
                    · {o.status} · {o.due ? money(o.due) + ' due' : o.paid ? 'Paid' : 'No balance'}
                    <div className="sv-row">
                      {[...new Set(o.parts.map((r) => r.outlet))].map((x) => (
                        <span key={x}>
                          {x} ·{' '}
                          {money(o.parts.reduce((v, r) => v + (r.outlet === x ? r.amount : 0), 0))}
                        </span>
                      ))}
                    </div>
                  </summary>
                  <p>
                    Ordered by {o.orderedBy || 'Unassigned'} · {stamp(o.placed)} &nbsp; Paid{' '}
                    {stamp(o.paid)} &nbsp; Delivered {stamp(o.delivered)}
                  </p>
                  <div className="sv-scroll">
                    <table>
                      <thead>
                        <tr>
                          {['Outlet / staff', 'Items', 'Preparation', 'Print', 'Sales', 'Due'].map(
                            (x) => (
                              <th key={x}>{x}</th>
                            ),
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {o.parts.map((r, i) => (
                          <tr key={i}>
                            <td data-label="Outlet / staff">
                              {r.outlet} · {r.section}
                              <br />
                              {r.staff || 'Unassigned'}
                            </td>
                            <td data-label="Items">
                              {r.items.map((l) => l.qty + ' × ' + l.name).join(', ')}
                            </td>
                            <td data-label="Preparation">
                              {r.stage || 'No active ticket'}
                              <br />
                              Accepted {stamp(r.accepted)} · Ready {stamp(r.ready)}
                            </td>
                            <td data-label="Print">{r.print || '—'}</td>
                            <td data-label="Sales">{money(r.amount)}</td>
                            <td data-label="Due">{money(r.due)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {report && <button onClick={() => report(o.number)}>Report issue</button>}
                </details>
              );
            })}
        </>
      )}
    </section>
  );
}
type Count = {
  shift: string;
  outlet: string;
  site: string;
  counter: string;
  staff: string;
  phase: string;
  recorded: string;
  version: string;
  lines: { name: string; sku: string; quantity: number; expected: number; unit: string }[];
};
type Log = {
  history?: { at: string; action: string; note: string; by: string }[];
  kind: string;
  reference: string;
  details: {
    input: { note: string; result?: string; observed?: (number | null)[] };
    failed: boolean;
  };
  recorded: string;
  actor: string;
  subject: string;
  state: string;
  due: string;
  handler: string;
  issue: string;
};
type Review = {
  responders: { id: string; name: string; senior: boolean }[];
  shifts: { id: string; startsAt: string; endsAt: string }[];
  stock: Count[];
  log: Log[];
  checks: string[];
};
function Trail({ l, time }: { l: Log; time: (s: string) => string }) {
  return (
    <details>
      <summary>
        {l.subject} · {l.state} · {l.handler} · Due {time(l.due)}
      </summary>
      {l.actor} · {time(l.recorded)} · {l.details.input.note} · {l.issue}
      {l.history?.slice(1).map((x, i) => (
        <p key={i}>
          {time(x.at)} · {x.by} · {x.action} · {x.note}
        </p>
      ))}
    </details>
  );
}
export function Carry({ property }: { property: string }) {
  const q = useQuery({
    queryKey: ['rounds', property, currentUser()?.id],
    queryFn: () => api<Review>(root(property) + '/rounds'),
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  const open = q.data?.log.filter((x) => x.issue && !['Verified', 'Rejected'].includes(x.state));
  return (
    <section className="sv">
      <h3>
        Supervisor follow-ups ·{' '}
        {q.isError || !open ? 'Refresh required' : open.length + ' carried forward'}
      </h3>
      {open?.map((l) => (
        <Trail key={l.issue} l={l} time={(s) => new Date(s).toLocaleString()} />
      ))}
      <a href={'/hotel-operations?propertyId=' + property}>Open duty dashboard</a>
    </section>
  );
}
export function Review({
  property,
  tab,
  initial,
  reload,
  time,
}: {
  property: string;
  tab: string;
  initial: string;
  reload: () => void;
  time: (s: string) => string;
}) {
  const user = currentUser()!.id,
    url = root(property) + '/rounds';
  const q = useQuery({
    queryKey: ['rounds', property, user],
    queryFn: () => api<Review>(url),
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  const [key, choose] = useState(''),
    [phase, set] = useState('Start'),
    [busy, wait] = useState(false),
    [msg, say] = useState(''),
    [reason, why] = useState('Payment dispute'),
    [result, decide] = useState(''),
    [values, write] = useState<Record<number, string>>({});
  const [number, type] = useState(initial),
    [lookup, look] = useState(initial),
    [pair, link] = useState('');
  const related = useQuery({
    queryKey: ['similar', property, user, lookup],
    enabled: !!lookup && tab === 'Order issues',
    queryFn: () =>
      api<{
        items: string[];
        matches: { number: string; kind: string; items: string; placedAt: string }[];
      } | null>(root(property) + '/review-matches?order=' + encodeURIComponent(lookup)),
    retry: false,
    gcTime: 0,
  });
  const d = q.data;
  if (!d || q.isError)
    return (
      <button onClick={() => void q.refetch()}>
        {q.isError ? 'Review unavailable · Retry' : 'Loading checks…'}
      </button>
    );
  const stock = tab === 'Stock witness',
    round = tab === 'Shift checks';
  const shift = key || d.shifts[0]?.id;
  const c = stock ? d.stock.find((x) => x.version === key) : undefined;
  const record = d.log.find((x) => x.kind === 'witness' && x.reference === key);
  const observed = c?.lines.map((_, i) =>
    values[i] === 'missing' ? null : values[i] ? Number(values[i]) : undefined,
  );
  const failed = c
    ? c.lines.some((l, i) => observed?.[i] !== l.quantity || l.quantity !== l.expected)
    : !round || result === 'Fail';
  const checks = d.checks.map((check) => ({
    check,
    entry: d.log.find(
      (x) => x.kind === 'round' && x.reference === shift + '/' + phase + '/' + check,
    ),
  }));
  const pending = checks.filter((x) => !x.entry);
  const role = d.responders.filter(
    (x) => stock || round || reason === 'Delivery delay' || x.senior,
  );
  const canWrite = stock
    ? c && !record && c.counter !== user && c.lines.length > 0
    : !round || (shift && pending.length > 0);
  async function save(form: HTMLFormElement) {
    if (busy) return;
    const data = new FormData(form),
      get = (k: string) => String(data.get(k) || '').trim();
    wait(true);
    say('');
    try {
      if (!navigator.onLine || Date.now() - q.dataUpdatedAt > 90000)
        throw Error('Reconnect and refresh before submitting.');
      if (round && phase === 'Close') await requireSync(user);
      const fields = round
        ? { kind: 'round', shift, phase, check: get('check'), result }
        : c
          ? {
              kind: 'witness',
              version: c.version,
              shift: c.shift,
              outlet: c.outlet,
              phase: c.phase,
              observed,
            }
          : { kind: 'exception', reason, order: get('order'), related: get('related') };
      if (c && observed?.some((v) => v === undefined))
        throw Error('Enter each count or mark it missing.');
      await api(url, {
        method: 'POST',
        body: JSON.stringify({
          ...fields,
          id: crypto.randomUUID(),
          note: get('note'),
          ...(failed ? { owner: get('owner'), due: new Date(get('due')).toISOString() } : {}),
        }),
      });
      form.reset();
      decide('');
      say(failed ? 'Case opened · Track in Follow-ups' : 'Evidence recorded');
      await q.refetch();
      reload();
    } catch (e) {
      say(e instanceof Error ? e.message : 'Check the latest records before retrying.');
    } finally {
      wait(false);
    }
  }
  return (
    <section className="sv">
      <h2>{tab}</h2>
      <p className="sv-hint">
        {round
          ? 'Select your shift and record opening or closing checks. Assign a person and deadline for failed checks.'
          : stock
            ? 'Compare the submitted count with stock on hand. A second person must verify the count.'
            : 'Find the order and document the issue. For suspected duplicates, include both order numbers.'}
      </p>
      {round && (
        <>
          <div className="sv-row">
            <label>
              My current or recent shift
              <select disabled={busy} value={shift || ''} onChange={(e) => choose(e.target.value)}>
                {d.shifts.map((x) => (
                  <option key={x.id} value={x.id}>
                    {time(x.startsAt)} – {time(x.endsAt)}
                  </option>
                ))}
              </select>
            </label>
            {['Start', 'Close'].map((x) => (
              <button disabled={busy} key={x} aria-pressed={phase === x} onClick={() => set(x)}>
                {x}
              </button>
            ))}
          </div>
          {!shift ? (
            <p>No eligible shift. Reviews remain available until 24 hours after the end.</p>
          ) : (
            <>
              <h3>
                {checks.length - pending.length} of {checks.length} recorded
              </h3>
              <div className="sv-grid">
                {checks.map(({ check, entry }) => (
                  <div key={check}>
                    <b>{check}</b>
                    <br />
                    {entry
                      ? entry.details.input.result + ' · ' + entry.details.input.note
                      : 'Awaiting check'}
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {stock && (
        <>
          <label>
            Count to witness · Latest 75 submissions
            <select
              disabled={busy}
              value={key}
              onChange={(e) => {
                choose(e.target.value);
                write({});
                say('');
              }}
            >
              <option value="">Choose a count</option>
              {d.stock.map((x) => (
                <option key={x.version} value={x.version}>
                  {x.site} · {x.staff} · {x.phase} · {time(x.recorded)} ·{' '}
                  {d.log.some((l) => l.reference === x.version) ? 'Reviewed' : 'Open'}
                </option>
              ))}
            </select>
          </label>
          {c && (
            <article className={record ? 'sv-proof' : ''}>
              <h3>
                {c.site} · {c.phase} stock · {c.staff}
              </h3>
              <p>
                Shift {c.shift} · Counted {time(c.recorded)} · Version {c.version}
              </p>
              {record ? (
                <>
                  <strong>
                    {record.details.failed
                      ? 'Variance or missing stock · Referred'
                      : 'Independently verified against physical stock'}{' '}
                    · {record.actor} · {time(record.recorded)}
                  </strong>
                  <p>
                    {record.details.input.note}{' '}
                    {record.issue && ' · ' + record.issue + ' · ' + record.state}
                  </p>
                  <button onClick={() => window.print()}>Print witness record</button>
                </>
              ) : c.counter === user ? (
                <p>A different person must witness this count.</p>
              ) : (
                <p>
                  Enter physical quantities separately. Missing or disputed items require a case.
                  This does not adjust stock.
                </p>
              )}
              <div className="sv-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Expected</th>
                      <th>Submitted</th>
                      <th>Observed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.lines.map((l, i) => (
                      <tr key={i}>
                        <td data-label="Product">
                          {l.name} · {l.sku} {l.unit}
                        </td>
                        <td data-label="Expected">{l.expected}</td>
                        <td data-label="Submitted">{l.quantity}</td>
                        <td data-label="Observed">
                          {record
                            ? (record.details.input.observed?.[i] ?? 'Missing')
                            : c.counter !== user && (
                                <div className="sv-row">
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    disabled={busy || values[i] === 'missing'}
                                    aria-label={'Observed ' + l.name}
                                    value={values[i] === 'missing' ? '' : (values[i] ?? '')}
                                    onChange={(e) => write({ ...values, [i]: e.target.value })}
                                  />
                                  <button
                                    disabled={busy}
                                    aria-pressed={values[i] === 'missing'}
                                    onClick={() =>
                                      write({
                                        ...values,
                                        [i]: values[i] === 'missing' ? '' : 'missing',
                                      })
                                    }
                                  >
                                    Missing
                                  </button>
                                </div>
                              )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {record && <p>Supervisor signature _____________________ &nbsp; Date __________</p>}
            </article>
          )}
        </>
      )}
      {canWrite && (
        <form
          key={(key || shift || '') + phase}
          onSubmit={(e) => {
            e.preventDefault();
            void save(e.currentTarget);
          }}
        >
          <fieldset disabled={busy}>
            <div className="sv-row">
              {round ? (
                <>
                  <label>
                    Check
                    <select name="check" required>
                      <option value="">Select check</option>
                      {pending.map((x) => (
                        <option key={x.check}>{x.check}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Outcome
                    <select required value={result} onChange={(e) => decide(e.target.value)}>
                      <option value="">Select outcome</option>
                      <option>Pass</option>
                      <option>Fail</option>
                      <option>Not applicable</option>
                    </select>
                  </label>
                </>
              ) : (
                !stock && (
                  <>
                    <label>
                      Order number
                      <input
                        required
                        name="order"
                        value={number}
                        onChange={(e) => {
                          type(e.target.value);
                          link('');
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!number.trim()}
                      onClick={() => (number === lookup ? void related.refetch() : look(number))}
                    >
                      Check related orders
                    </button>
                    <label>
                      Issue
                      <select value={reason} onChange={(e) => why(e.target.value)}>
                        {[
                          'Payment dispute',
                          'Possible duplicate',
                          'Unpaid balance',
                          'Delivery delay',
                        ].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    {reason === 'Possible duplicate' && (
                      <label>
                        Second order number
                        <input
                          required
                          name="related"
                          value={pair}
                          onChange={(e) => link(e.target.value)}
                        />
                      </label>
                    )}
                    {lookup && lookup === number && (
                      <div>
                        {related.isError ? (
                          'Lookup unavailable'
                        ) : related.data === null ? (
                          'Order unavailable'
                        ) : related.data ? (
                          <>
                            <p>{related.data.items.join(', ')}</p>
                            {related.data.matches.length === 0
                              ? 'No matches within the configured window'
                              : related.data.matches.map((x) => (
                                  <button
                                    type="button"
                                    key={x.number}
                                    onClick={() => {
                                      why('Possible duplicate');
                                      link(x.number);
                                    }}
                                  >
                                    {x.number} · {time(x.placedAt)} · {x.kind} · {x.items}
                                  </button>
                                ))}
                          </>
                        ) : (
                          'Checking…'
                        )}
                      </div>
                    )}
                  </>
                )
              )}
              {failed && (
                <>
                  <label>
                    Responsible person
                    <select name="owner" required>
                      <option value="">Select responder</option>
                      {role.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Deadline · device time
                    <input type="datetime-local" required name="due" />
                  </label>
                </>
              )}
            </div>
            <label>
              Evidence and next steps
              <textarea required minLength={4} maxLength={600} name="note" />
            </label>
            <button className="primary">
              {failed ? 'Open linked case' : stock ? 'Certify physical count' : 'Record check'}
            </button>
          </fieldset>
        </form>
      )}
      <p role="status">{msg}</p>
      <h3>Handover · Open issues and recent decisions</h3>
      {!d.log.some((l) => l.issue) && <p className="ho-empty">No issues to hand over.</p>}
      {d.log
        .filter((l) => l.issue)
        .map((l) => (
          <Trail key={l.issue} l={l} time={time} />
        ))}
    </section>
  );
}
