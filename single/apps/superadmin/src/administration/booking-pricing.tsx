import { StayScenario } from './stay-scenario';
import { useState, useEffect } from 'react';
import { ownerApi } from '../api.js';
import './booking-inventory.css';
const categories = ['Standard', 'Weekend', 'Seasonal', 'Promotional', 'Corporate', 'Negotiated'];
const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const emptyBand = () => ({
  name: '',
  category: 'Standard',
  start: '',
  end: '',
  priority: 1,
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  nightly: '',
  included: 1,
  extra: '0',
  minStay: 1,
  terms: '',
});
const empty = () => ({
  floor: '0',
  reasons: '',
  fee: '0',
  tax: 0,
  inclusive: false,
  maxDiscount: 0,
  bands: [emptyBand()],
});
type Price = {
  total: number;
  taxBps: number;
  inclusive: boolean;
  requiresApproval: boolean;
  approval?: string;
  lines: {
    date: string;
    name: string;
    category: string;
    terms: string;
    base: number;
    supplement: number;
    discount: number;
    tax: number;
    fee: number;
    total: number;
  }[];
};
type State = {
  access: { publish: boolean; request: boolean; approve: boolean; exception: boolean };
  actor: string;
  plans: { code: string; revision: number; data: Record<string, string> }[];
  types: { code: string }[];
  enquiries: {
    id: string;
    revision: number;
    reference: string;
    plan: string;
    start: string;
    end: string;
    guests: number;
    price: Price | null;
  }[];
  pending: {
    id: string;
    booking: string;
    proposal: {
      reasonCode?: string;
      price: Price;
      exception: boolean;
      discount: number;
      evidence: string;
    };
    requester: string;
    reason: string;
  }[];
  history: {
    targetId: string;
    actorId: string;
    action: string;
    createdAt: string;
    reason: string;
  }[];
};
const money = (n: number) =>
  (n / 100).toLocaleString('en-NG', { style: 'currency', currency: 'NGN' });
function Breakdown({ price }: { price: Price }) {
  return (
    <details open>
      <summary>
        {money(price.total)} · {price.taxBps / 100}% tax {price.inclusive ? 'included' : 'added'}
      </summary>
      {price.lines.map((l) => (
        <p key={l.date}>
          <b>
            {l.date} · {l.name} · {l.category}
          </b>
          <br />
          {l.terms}
          <br />
          Base {money(l.base)} · Supplement {money(l.supplement)} · Discount {money(l.discount)} ·
          Tax {money(l.tax)} · Fee {money(l.fee)} · Due {money(l.total)}
        </p>
      ))}
      {price.requiresApproval && (
        <p>
          {price.approval ? 'Eligibility approved' : 'Independent eligibility approval required'}
        </p>
      )}
    </details>
  );
}
export function BookingPricing({ property, discounts }: { property: string; discounts: boolean }) {
  const path = '/api/v1/admin/booking-pricing/' + property;
  const [data, set] = useState<State>(),
    [busy, wait] = useState(false),
    [message, notify] = useState('');
  const [reason, note] = useState(''),
    [selected, choose] = useState(''),
    [code, identify] = useState(''),
    [type, classify] = useState('');
  const [t, edit] = useState(empty),
    [price, show] = useState<Price>();
  const [booking, select] = useState(''),
    [evidence, proof] = useState(''),
    [reasonCode, setCode] = useState(''),
    [discount, reduce] = useState('0');
  const [start, begin] = useState(''),
    [end, finish] = useState(''),
    [guests, size] = useState(1);
  useEffect(() => {
    let live = true;
    ownerApi<State>(path)
      .then((d) => {
        if (live) set(d);
      })
      .catch((e) => {
        if (live) notify(String(e));
      });
    return () => {
      live = false;
    };
  }, [path]);
  if (!data) return <p role="status">{message || 'Loading pricing…'}</p>;
  const { plans, access, enquiries, pending } = data;
  const old = plans.find((r) => r.code === selected);
  const b = enquiries.find((e) => e.id === booking);
  const raw = plans.find((p) => p.code === b?.plan)?.data.tariff;
  const codes: string[] = raw && JSON.parse(raw).reasons ? JSON.parse(raw).reasons.split(',') : [];
  const invalid = reason.trim().length < 5;
  function load(key: string) {
    const p = plans.find((r) => r.code === key);
    choose(key);
    identify(key);
    classify(p?.data.type ?? '');
    show(undefined);
    notify('');
    edit(
      p?.data.tariff
        ? JSON.parse(p.data.tariff)
        : p
          ? {
              ...empty(),
              bands: [
                {
                  ...emptyBand(),
                  name: key,
                  nightly: p.data.nightly,
                  start: p.data.start,
                  end: p.data.end,
                  terms: 'Standard',
                },
              ],
            }
          : empty(),
    );
  }
  async function submit(action: string, values: object) {
    wait(true);
    notify('');
    try {
      if (action === 'refresh') {
        set(await ownerApi<State>(path));
        load('');
        select('');
        return;
      }
      if (
        action !== 'preview' &&
        !window.confirm(action + ' · ' + (discounts ? 'Price review' : code) + '\n' + reason)
      )
        return;
      const r = await ownerApi<{ price?: Price }>(path, {
        method: 'POST',
        body: JSON.stringify({ action, ...values, ...(action === 'preview' ? {} : { reason }) }),
      });
      if (action === 'preview') {
        show(r.price);
        return;
      }
      note('');
      proof('');
      reduce('0');
      select('');
      load('');
      notify('Saved to the price history.');
      set(await ownerApi<State>(path));
    } catch (error) {
      notify(String(error));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="booking-register">
      <header>
        <strong>{discounts ? 'Review enquiry prices' : 'NGN rate plans'}</strong>
        <button disabled={busy} onClick={() => submit('refresh', {})}>
          Refresh
        </button>
      </header>
      <p role="status">{message}</p>
      <fieldset disabled={busy}>
        <label>
          Reason or policy reference
          <input
            value={reason}
            maxLength={300}
            onChange={(e) => note(e.target.value)}
            placeholder="Required for changes · 5 characters minimum"
          />
        </label>
        {!discounts ? (
          <>
            <div>
              <label>
                Plan
                <select value={selected} onChange={(e) => load(e.target.value)}>
                  <option value="">New plan</option>
                  {plans.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} · {p.data.type} · v{p.revision}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Code
                <input
                  disabled={!!old}
                  maxLength={20}
                  value={code}
                  onChange={(e) => identify(e.target.value.toUpperCase())}
                />
              </label>
              <label>
                Room category
                <select disabled={!!old} value={type} onChange={(e) => classify(e.target.value)}>
                  <option value="">Select category</option>
                  {data.types.map((x) => (
                    <option key={x.code}>{x.code}</option>
                  ))}
                </select>
              </label>
            </div>
            <p>
              Each service night uses the highest eligible priority within this plan. Dates include
              the final service night. Choose weekdays for each band. Corporate and negotiated
              prices require a reviewed enquiry.
            </p>
            <section onChange={() => show(undefined)}>
              {t.bands.map((band, i) => {
                const change = (values: Partial<typeof band>) =>
                  edit({ ...t, bands: t.bands.map((x, j) => (i === j ? { ...x, ...values } : x)) });
                return (
                  <article key={i}>
                    <h3>Band {i + 1}</h3>
                    <div>
                      <label>
                        Name
                        <input
                          value={band.name}
                          onChange={(e) => change({ name: e.target.value })}
                        />
                      </label>
                      <label>
                        Price category
                        <select
                          value={band.category}
                          onChange={(e) =>
                            change({
                              category: e.target.value,
                              ...(e.target.value === 'Weekend' ? { weekdays: [5, 6] } : {}),
                            })
                          }
                        >
                          {categories.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                      {(['start', 'end'] as const).map((k) => (
                        <label key={k}>
                          {k === 'start' ? 'First night' : 'Last night'}
                          <input
                            type="date"
                            value={band[k]}
                            onChange={(e) => change({ [k]: e.target.value })}
                          />
                        </label>
                      ))}
                      {(['priority', 'minStay', 'included'] as const).map((k, j) => (
                        <label key={k}>
                          {['Priority', 'Minimum nights', 'Included guests'][j]}
                          <input
                            type="number"
                            min={j ? 1 : 0}
                            value={band[k]}
                            onChange={(e) => change({ [k]: Number(e.target.value) })}
                          />
                        </label>
                      ))}
                      <label>
                        Nightly ₦
                        <input
                          value={band.nightly}
                          inputMode="decimal"
                          onChange={(e) => change({ nightly: e.target.value })}
                        />
                      </label>
                      <label>
                        Per extra guest ₦
                        <input
                          value={band.extra}
                          inputMode="decimal"
                          onChange={(e) => change({ extra: e.target.value })}
                        />
                      </label>
                    </div>
                    <div>
                      {days.map((day, j) => (
                        <label key={day}>
                          {day}
                          <input
                            type="checkbox"
                            checked={band.weekdays.includes(j)}
                            onChange={(e) =>
                              change({
                                weekdays: e.target.checked
                                  ? [...band.weekdays, j]
                                  : band.weekdays.filter((x) => x !== j),
                              })
                            }
                          />
                        </label>
                      ))}
                      {t.bands.length > 1 && (
                        <button
                          onClick={() => {
                            show(undefined);
                            edit({ ...t, bands: t.bands.filter((_, j) => i !== j) });
                          }}
                        >
                          Remove band
                        </button>
                      )}
                    </div>
                    <label>
                      Package and eligibility terms
                      <input
                        value={band.terms}
                        maxLength={300}
                        onChange={(e) => change({ terms: e.target.value })}
                      />
                    </label>
                  </article>
                );
              })}
              <button
                disabled={t.bands.length >= 60}
                onClick={() => {
                  show(undefined);
                  edit({
                    ...t,
                    bands: [
                      ...t.bands,
                      { ...emptyBand(), priority: Math.max(...t.bands.map((b) => b.priority)) + 1 },
                    ],
                  });
                }}
              >
                Add band
              </button>
              <h3>Price controls</h3>
              <label>
                Discount reason codes (optional, comma-separated)
                <input
                  placeholder="LOYALTY,CORPORATE"
                  value={t.reasons ?? ''}
                  onChange={(e) => edit({ ...t, reasons: e.target.value.toUpperCase() })}
                />
              </label>
              <div>
                <label>
                  Minimum per night ₦
                  <input value={t.floor} onChange={(e) => edit({ ...t, floor: e.target.value })} />
                </label>
                <label>
                  Fixed fee per night ₦
                  <input value={t.fee} onChange={(e) => edit({ ...t, fee: e.target.value })} />
                </label>
                {(['tax', 'maxDiscount'] as const).map((k, i) => (
                  <label key={k}>
                    {i ? 'Discount limit' : 'Tax rate'} · basis points
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={t[k]}
                      onChange={(e) => edit({ ...t, [k]: Number(e.target.value) })}
                    />
                  </label>
                ))}
                <label>
                  Tax included
                  <input
                    type="checkbox"
                    checked={t.inclusive}
                    onChange={(e) => edit({ ...t, inclusive: e.target.checked })}
                  />
                </label>
              </div>
              <p>
                100 basis points = 1%. Tax applies after discounts to accommodation and supplements.
                The fixed fee is added separately. Every concession requires independent approval.
                Exceeding the limit requires additional permission.
              </p>
              <h3>Test a quotation</h3>
              <div>
                <label>
                  Arrival
                  <input type="date" value={start} onChange={(e) => begin(e.target.value)} />
                </label>
                <label>
                  Departure
                  <input type="date" value={end} onChange={(e) => finish(e.target.value)} />
                </label>
                <label>
                  Guests
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={guests}
                    onChange={(e) => size(Number(e.target.value))}
                  />
                </label>
                <button onClick={() => submit('preview', { tariff: t, start, end, guests })}>
                  Preview total
                </button>
              </div>
              {price && <Breakdown price={price} />}
              <StayScenario
                key={JSON.stringify([start, end, guests, t])}
                start={start}
                end={end}
                guests={guests}
                bands={t.bands}
                quote={async (count) =>
                  (
                    await ownerApi<{ price: Price }>(path, {
                      method: 'POST',
                      body: JSON.stringify({
                        action: 'preview',
                        tariff: t,
                        start,
                        end,
                        guests: count,
                      }),
                    })
                  ).price.total
                }
              />
              {access.publish && (
                <button
                  disabled={invalid || !price || !type || !code}
                  onClick={() =>
                    submit('publish', { code, type, tariff: t, revision: old?.revision ?? 0 })
                  }
                >
                  Publish version {(old?.revision ?? 0) + 1}
                </button>
              )}
            </section>
          </>
        ) : (
          <>
            <p>
              Start with an enquiry. Use a zero discount to verify eligibility alone. An approved
              quotation still needs an available room when converted to a hold.
            </p>
            {access.request && (
              <>
                <div>
                  <label>
                    Enquiry
                    <select
                      value={booking}
                      onChange={(e) => {
                        select(e.target.value);
                        setCode('');
                        proof('');
                        reduce('0');
                      }}
                    >
                      <option value="">Select enquiry</option>
                      {enquiries
                        .filter(
                          (x) =>
                            x.price &&
                            !x.price.approval &&
                            !pending.some((r) => r.booking === x.id),
                        )
                        .map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.reference} · {e.plan} · {e.start} – {e.end}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Discount in basis points
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={discount}
                      onChange={(e) => reduce(e.target.value)}
                    />
                  </label>
                  <label>
                    Eligibility evidence reference
                    <input value={evidence} onChange={(e) => proof(e.target.value)} />
                  </label>
                </div>
                {codes.length > 0 && (
                  <label>
                    Discount reason
                    <select value={reasonCode} onChange={(e) => setCode(e.target.value)}>
                      <option value="">Select a code</option>
                      {codes.map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                )}
                {b?.price && <Breakdown price={b.price} />}
                <button
                  disabled={
                    invalid || !b || !evidence || !discount || (codes.length > 0 && !reasonCode)
                  }
                  onClick={() =>
                    submit('request', {
                      booking,
                      revision: b?.revision,
                      discount: Number(discount),
                      ...(codes.length ? { reasonCode } : {}),
                      evidence,
                    })
                  }
                >
                  Request independent review
                </button>
              </>
            )}
            <h3>Pending reviews ({pending.length})</h3>
            {pending.map((r) => {
              const original = enquiries.find((e) => e.id === r.booking);
              return (
                <article key={r.id}>
                  <b>
                    {original?.reference} · {r.proposal.discount / 100}% discount ·{' '}
                    {r.proposal.exception ? 'Above limit' : 'Within limit'}
                  </b>
                  <p>
                    Original {original?.price && money(original.price.total)} ·{' '}
                    {r.proposal.reasonCode} {r.reason} · Evidence {r.proposal.evidence} · Requested
                    by {r.requester}
                  </p>
                  <Breakdown price={r.proposal.price} />
                  {access.approve && data.actor !== r.requester && (
                    <div>
                      <button
                        disabled={invalid || (r.proposal.exception && !access.exception)}
                        onClick={() => submit('Approve', { id: r.id })}
                      >
                        Approve price
                      </button>
                      <button disabled={invalid} onClick={() => submit('Reject', { id: r.id })}>
                        Reject request
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </>
        )}
      </fieldset>
      <details>
        <summary>Recent price history</summary>
        {data.history.map((h, i) => (
          <p key={i}>
            {h.createdAt} · {h.action} · {h.targetId} · {h.reason} · {h.actorId}
          </p>
        ))}
      </details>
    </section>
  );
}
