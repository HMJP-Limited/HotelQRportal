import { serviceReasons } from './service-reasons.js';
import { ReasonField } from '@hotelqr/report-ui';
import { ExtraFields, serviceTotal } from './breakfast-services.js';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ListChecks, X } from 'lucide-react';
import { api, ApiError } from '../lib/api.js';
import type { Board } from './breakfast.js';
import './breakfast-batch.css';

const outcomes = {
  register: 'Register only',
  restaurant: 'Show · restaurant',
  delivery: 'Room delivery',
  missed: 'No-show',
  declined: 'Declined',
};
type Outcome = keyof typeof outcomes;
type Room = Board['rooms'][number];
type Pick = {
  extraBreakfast?: number;
  extraProtein?: number;
  room: Room;
  guest: string;
  slots: number[];
  requestId: string;
  outcome: Outcome;
  units: number;
  method: string;
};
const money = (n: number) =>
  Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(n / 100);
function eligible(room: Room) {
  return (room.people ?? []).flatMap((g, i) =>
    !g.pending &&
    !g.orderId &&
    !g.correction &&
    !g.scheduled &&
    (['waiting', 'requested', 'ready'].includes(g.status) ||
      (g.status === 'served' && g.mode === 'restaurant'))
      ? [i]
      : [],
  );
}
function options(data: Board, room: Room, slots: number[]) {
  const guests = slots.map((i) => room.people![i]!);
  const result: Outcome[] = [];
  if (!room.people?.length) result.push('register');
  if (guests.every((g) => g.mode !== 'delivery' && g.status !== 'served'))
    result.push('restaurant');
  if (data.policy.delivery && data.outlet && data.methods.length) result.push('delivery');
  if (data.day <= data.today && guests.every((g) => g.status === 'waiting'))
    result.push('missed', 'declined');
  return result;
}

export function BreakfastBatch({
  data,
  propertyId,
  disabled,
  receipts = false,
  done,
}: {
  data: Board;
  propertyId: string;
  disabled: boolean;
  receipts?: boolean;
  done: (msg: string) => void;
}) {
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [picks, set] = useState<Pick[]>([]),
    [query, search] = useState(''),
    [reason, explain] = useState(''),
    [meal, describe] = useState(''),
    [error, warn] = useState('');
  const [saving, busy] = useState(false),
    [review, confirm] = useState(false);
  const [revision, version] = useState(data.policy.revision);
  const [outcome, choose] = useState<Outcome>('restaurant');
  if (!data.canRecord) return null;
  const future = data.day > data.today;
  const available = options(data, { people: null } as Room, []);
  const name = (key: Outcome) =>
    future && key === 'restaurant'
      ? 'Schedule · restaurant'
      : future && key === 'delivery'
        ? 'Schedule · delivery'
        : outcomes[key];
  const terms = query
    .toLowerCase()
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean);
  const candidates = data.rooms.filter(
    (r) =>
      !terms.length ||
      terms.some((t) =>
        terms.length > 1 ? r.number.toLowerCase() === t : r.number.toLowerCase().includes(t),
      ),
  );
  const ready = (r: Room) =>
    !r.changed &&
    (!r.people?.length || eligible(r).length > 0) &&
    options(data, r, eligible(r)).length > 0;
  const selected = (r: Room) => picks.some((p) => p.room.id === r.id);
  function add(rooms: Room[]) {
    const fresh = rooms.filter((r) => !selected(r) && ready(r));
    if (!fresh.length || picks.length + fresh.length > 100) {
      warn('Choose up to 100 eligible rooms. Review changed stays and existing bills separately.');
      return;
    }
    const rows = fresh.map((room) => {
      const slots = eligible(room);
      return {
        room,
        slots,
        guest: room.number,
        requestId: crypto.randomUUID(),
        outcome,
        units: 1,
        method: data.methods[0] ?? '',
      };
    });
    set([...picks, ...rows]);
    warn('');
  }
  const amount = (p: Pick) =>
    p.outcome === 'delivery' || p.outcome === 'restaurant'
      ? serviceTotal(data, { ...p, mode: p.outcome, quantity: p.units })
      : 0;
  const invalid = (p: Pick) => {
    if (data.rooms.find((r) => r.id === p.room.id)?.revision !== p.room.revision)
      return 'Room changed. Remove and select again.';
    if (p.room.people?.length ? !p.slots.length : !p.guest.trim())
      return 'Select a guest or enter a reference.';
    if (!options(data, p.room, p.slots).includes(p.outcome))
      return 'Choose a valid outcome for this room.';
    if (receipts && !amount(p)) return 'Choose delivery or add breakfast extras.';
    return '';
  };
  const total = picks.reduce((n, p) => n + amount(p), 0);
  const valid =
    !!picks.length &&
    revision === data.policy.revision &&
    !picks.some(invalid) &&
    reason.trim().length >= 3;
  async function save() {
    if (!valid || saving || disabled || !review) return;
    busy(true);
    warn('');
    try {
      await api('/api/v1/staff/breakfast/' + propertyId + '/past-rooms?propertyId=' + propertyId, {
        method: 'POST',
        body: JSON.stringify({
          day: data.day,
          policyRevision: revision,
          reason: reason.trim(),
          rooms: picks.map((p) => ({
            roomId: p.room.id,
            revision: p.room.revision,
            requestId: p.requestId,
            ...(p.room.people?.length ? { slots: p.slots } : { guests: [p.guest.trim()] }),
            ...(p.outcome === 'restaurant' || p.outcome === 'delivery'
              ? {
                  mode: p.outcome,
                  extraBreakfast: p.extraBreakfast,
                  extraProtein: p.extraProtein,
                  ...(amount(p) ? { method: p.method } : {}),
                  meal: meal.trim() || undefined,
                }
              : { attendance: p.outcome }),
            ...(p.outcome === 'delivery' ? { quantity: p.units, method: p.method } : {}),
          })),
        }),
      });
      dialog.current?.close();
      done(
        picks.length +
          ' rooms saved for ' +
          data.day +
          '.' +
          (total ? ' ' + money(total) + ' billed, unpaid.' : ''),
      );
      await client.invalidateQueries({
        predicate: (q) =>
          [
            'breakfast',
            'breakfast-documents',
            'manual-bills',
            'personal-orders',
            'management-orders',
            'dashboard-live',
          ].includes(String(q.queryKey[0])),
      });
    } catch (e) {
      warn(
        e instanceof ApiError
          ? e.message
          : 'Connection interrupted. Check the register before trying again.',
      );
      confirm(false);
      void client.invalidateQueries({ queryKey: ['breakfast'] });
      void client.invalidateQueries({ queryKey: ['breakfast-documents'] });
    } finally {
      busy(false);
    }
  }
  const remove = (p: Pick) => set(picks.filter((x) => x !== p));
  return (
    <>
      <button
        className="ops-button"
        type="button"
        disabled={disabled || saving}
        onClick={() => {
          search('');
          warn('');
          confirm(false);
          explain('');
          describe('');
          set([]);
          version(data.policy.revision);
          choose(receipts && available.includes('delivery') ? 'delivery' : 'restaurant');
          dialog.current?.showModal();
        }}
      >
        <ListChecks size={17} />
        {receipts ? 'Bulk receipts' : 'Bulk register'}
      </button>
      {createPortal(
        <dialog
          className="bf-batch"
          ref={dialog}
          aria-label="Bulk breakfast"
          onCancel={(e) => {
            if (saving) e.preventDefault();
          }}
        >
          <header>
            <div>
              <small>
                {data.day} · {data.propertyName}
              </small>
              <h2>{review ? 'Review breakfast entries' : 'Bulk breakfast'}</h2>
            </div>
            <button
              type="button"
              aria-label="Close bulk breakfast"
              disabled={saving}
              onClick={() => dialog.current?.close()}
            >
              <X size={18} />
            </button>
          </header>
          <div className="bf-batch-body" data-review={review}>
            {!review && (
              <aside>
                <label>
                  Room numbers
                  <input
                    type="search"
                    placeholder="101, 102, 314"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => add(candidates)}
                  disabled={!candidates.some((r) => ready(r) && !selected(r))}
                >
                  Add all eligible ({candidates.filter((r) => ready(r) && !selected(r)).length})
                </button>
                {terms.length > 1 &&
                  terms.some((t) => !candidates.some((r) => r.number.toLowerCase() === t)) && (
                    <small role="alert">
                      Unmatched rooms ·{' '}
                      {terms
                        .filter((t) => !candidates.some((r) => r.number.toLowerCase() === t))
                        .join(', ')}
                    </small>
                  )}
                <div>
                  {candidates.map((r) => (
                    <label key={r.id}>
                      <input
                        type="checkbox"
                        checked={selected(r)}
                        disabled={!selected(r) && (!ready(r) || picks.length >= 100)}
                        onChange={(e) =>
                          e.target.checked ? add([r]) : set(picks.filter((p) => p.room.id !== r.id))
                        }
                      />
                      <span>
                        Room {r.number}
                        <small>
                          {r.changed
                            ? 'Stay changed'
                            : !ready(r)
                              ? 'Review individually'
                              : r.people?.length
                                ? r.people.map((g) => g.status).join(', ')
                                : 'No entry'}
                        </small>
                      </span>
                    </label>
                  ))}
                  {!candidates.length && <p>No matching rooms</p>}
                </div>
              </aside>
            )}
            <section>
              {!review && (
                <div className="bf-batch-default">
                  <label>
                    Default outcome
                    <select value={outcome} onChange={(e) => choose(e.target.value as Outcome)}>
                      {available.map((k) => (
                        <option key={k} value={k}>
                          {name(k)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={!picks.length}
                    onClick={() => set(picks.map((p) => ({ ...p, outcome })))}
                  >
                    Apply to selected
                  </button>
                </div>
              )}
              {!picks.length && (
                <p>
                  Select rooms or enter a list of room numbers. Each room can have its own outcome.
                  Existing charges and pending approvals are protected.
                </p>
              )}
              {picks.map((p) => {
                const patch = (change: Partial<Pick>) =>
                  set(picks.map((x) => (x === p ? { ...x, ...change } : x)));
                const allowed = options(data, p.room, p.slots);
                return (
                  <article key={p.room.id}>
                    <b>
                      Room {p.room.number}
                      <small>{p.room.revision ? 'Update' : 'New entry'}</small>
                    </b>
                    {review ? (
                      <span>
                        {p.slots.length
                          ? p.slots.map((i) => p.room.people![i]!.guest).join(', ')
                          : p.guest}
                      </span>
                    ) : p.room.people?.length ? (
                      <div>
                        {eligible(p.room).map((i) => (
                          <label key={i}>
                            <input
                              type="checkbox"
                              checked={p.slots.includes(i)}
                              onChange={(e) =>
                                patch({
                                  slots: e.target.checked
                                    ? [...p.slots, i]
                                    : p.slots.filter((j) => j !== i),
                                  units: 1,
                                })
                              }
                            />
                            {p.room.people![i]!.guest}
                          </label>
                        ))}
                      </div>
                    ) : (
                      <input
                        aria-label={'Guest reference ' + p.room.number}
                        maxLength={48}
                        value={p.guest}
                        onChange={(e) => patch({ guest: e.target.value })}
                      />
                    )}
                    {review ? (
                      <b>{name(p.outcome)}</b>
                    ) : (
                      <select
                        aria-label={'Outcome ' + p.room.number}
                        value={allowed.includes(p.outcome) ? p.outcome : ''}
                        onChange={(e) => patch({ outcome: e.target.value as Outcome })}
                      >
                        <option value="" disabled>
                          Check outcome
                        </option>
                        {allowed.map((k) => (
                          <option value={k} key={k}>
                            {name(k)}
                          </option>
                        ))}
                      </select>
                    )}
                    {!review && (
                      <button
                        type="button"
                        aria-label={'Remove ' + p.room.number}
                        onClick={() => remove(p)}
                      >
                        <X size={15} />
                      </button>
                    )}
                    {(p.outcome === 'delivery' || p.outcome === 'restaurant') && (
                      <ExtraFields data={data} value={p} change={patch} disabled={review} />
                    )}
                    {!!amount(p) && (
                      <div className="bf-batch-charge">
                        {review ? (
                          <span>{p.method === 'manual_pos' ? 'POS' : 'Bank transfer'}</span>
                        ) : (
                          <select
                            aria-label={'Method ' + p.room.number}
                            value={p.method}
                            onChange={(e) => patch({ method: e.target.value })}
                          >
                            {data.methods.map((m) => (
                              <option key={m} value={m}>
                                {m === 'manual_pos' ? 'POS' : 'Bank transfer'}
                              </option>
                            ))}
                          </select>
                        )}
                        {!review &&
                          p.outcome === 'delivery' &&
                          data.policy.multiUnit &&
                          p.slots.length > 1 && (
                            <select
                              aria-label={'Quantity ' + p.room.number}
                              value={p.units}
                              onChange={(e) => patch({ units: Number(e.target.value) })}
                            >
                              {p.slots.map((_, i) => (
                                <option key={i} value={i + 1}>
                                  {i + 1} ×
                                </option>
                              ))}
                            </select>
                          )}
                        <strong>{money(amount(p))}</strong>
                      </div>
                    )}
                    {invalid(p) && <small role="alert">{invalid(p)}</small>}
                  </article>
                );
              })}
            </section>
          </div>
          <footer>
            {review ? (
              <p>
                {meal ? meal + ' · ' : ''}
                {reason}. Delivery bills remain unpaid until payment is verified.
              </p>
            ) : (
              <div>
                <label>
                  Meal (optional)
                  <input value={meal} maxLength={120} onChange={(e) => describe(e.target.value)} />
                </label>
                <label>
                  Reason for entry
                  <ReasonField
                    category="breakfast"
                    suggestions={serviceReasons(picks.length ? picks : [{ outcome }])}
                    placeholder="e.g. Morning service log"
                    value={reason}
                    maxLength={160}
                    onValueChange={(reasonText) => explain(reasonText)}
                  />
                </label>
              </div>
            )}
            {(error || revision !== data.policy.revision) && (
              <p role="alert">{error || 'Settings changed. Close and reopen to update.'}</p>
            )}
            <div>
              <strong>
                {picks.length} rooms · {money(total)}
              </strong>
              {review && (
                <button type="button" disabled={saving} onClick={() => confirm(false)}>
                  Back
                </button>
              )}
              <button
                type="button"
                className="bf-save"
                disabled={!valid || disabled || saving}
                onClick={() => (review ? void save() : confirm(true))}
              >
                {saving ? 'Saving…' : review ? 'Submit breakfast' : 'Review entries'}
              </button>
            </div>
          </footer>
        </dialog>,
        document.body,
      )}
    </>
  );
}
