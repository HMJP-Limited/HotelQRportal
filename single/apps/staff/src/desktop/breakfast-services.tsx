import { ReasonField } from '@hotelqr/report-ui';
import { useState, useRef, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { EggFried, ListPlus, Utensils, Tags, X } from 'lucide-react';
import { api } from '../lib/api.js';
import type { Board, Command } from './breakfast.js';
import './breakfast-services.css';

export type Settlement =
  | { kind: 'executive'; beneficiary: string; amount: number }
  | { kind: 'paid'; verified: true; reference?: string; amount: number };
export function useBilling() {
  const [kind, choose] = useState<'unpaid' | 'paid' | 'executive'>('unpaid');
  const [beneficiary, pick] = useState('');
  const [reference, ref] = useState('');
  const [verified, verify] = useState('');
  return { kind, choose, beneficiary, pick, reference, ref, verified, verify };
}
type Options = ReturnType<typeof useBilling>;
export function settlement(b: Options, amount: number): Settlement | undefined {
  if (!amount || b.kind === 'unpaid') return;
  return b.kind === 'executive'
    ? { kind: 'executive', beneficiary: b.beneficiary, amount }
    : { kind: 'paid', verified: true, amount, reference: b.reference.trim() || undefined };
}
export function BillingChoice({
  b,
  data,
  due,
  method,
}: {
  b: Options;
  data: Board;
  due: number;
  method?: string;
}) {
  const signature = [due, method, b.reference].join(':');
  if (!data.rights.payment || data.day > data.today || !due) return null;
  const canPay = !data.policy.independentPayment;
  return (
    <div className="bf-disposition">
      <div role="group" aria-label="Bill type">
        {(['unpaid', 'paid', 'executive'] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            disabled={kind === 'paid' && !canPay}
            aria-pressed={b.kind === kind}
            onClick={() => {
              b.choose(kind);
              b.verify('');
            }}
          >
            {kind === 'unpaid' ? 'Unpaid' : kind === 'paid' ? 'Paid' : 'Executive order'}
          </button>
        ))}
      </div>
      {!canPay && <small>A different employee must verify payment in Receipts.</small>}
      {b.kind === 'paid' && (
        <>
          <label>
            {method === 'manual_pos' ? 'Terminal RRN' : 'Bank reference'} (optional)
            <input
              minLength={4}
              maxLength={80}
              value={b.reference}
              onChange={(e) => b.ref(e.target.value)}
            />
          </label>
          <label className="bf-verify">
            <input
              type="checkbox"
              required
              checked={b.verified === signature}
              onChange={(e) => b.verify(e.target.checked ? signature : '')}
            />{' '}
            I verified receipt of {money(due)} by {method === 'manual_pos' ? 'POS' : 'transfer'}.
          </label>
        </>
      )}
      {b.kind === 'executive' && (
        <>
          <label>
            Executive beneficiary
            <select required value={b.beneficiary} onChange={(e) => b.pick(e.target.value)}>
              <option value="">Choose a beneficiary</option>
              {data.beneficiaries?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <small>
            {!data.beneficiaries?.length
              ? 'No eligible executive accounts. Ask a manager to enable a beneficiary.'
              : data.executiveDirect
                ? 'This internal order is tax exempt and excluded from sales.'
                : 'The bill stays unpaid until the executive request is approved. No payment is recorded.'}
          </small>
        </>
      )}
    </div>
  );
}
export const resultText = (s?: Settlement, direct?: boolean) =>
  s?.kind === 'paid'
    ? 'Paid · receipt available'
    : s?.kind === 'executive'
      ? direct
        ? 'Executive order recorded'
        : 'Executive approval requested · bill remains unpaid'
      : 'Unpaid bill created';

export type Rates = { delivery: number; breakfast: number; protein: number };
export type ServiceLine = {
  service: keyof Rates;
  name: string;
  quantity: number;
  unitMinor: number;
  total: number;
};
type Extras = Pick<Command, 'extraBreakfast' | 'extraProtein'>;
const titles = {
  breakfast: 'Extra Complimentary Breakfast',
  protein: 'Extra Breakfast Protein',
  delivery: 'Room delivery',
};
const keys = ['breakfast', 'protein'] as const;
const money = (minor: number) =>
  Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(minor / 100);
export function serviceTotal(data: Board, c: Extras & Pick<Command, 'quantity' | 'mode'>) {
  return (
    (c.extraBreakfast ?? 0) * (data.prices?.breakfast ?? 0) +
    (c.extraProtein ?? 0) * (data.prices?.protein ?? 0) +
    (c.mode === 'delivery' ? data.deliveryMinor * (c.quantity ?? 1) : 0)
  );
}
export function BillLines({ bill }: { bill: Board['bills'][number] }) {
  return (
    <div className="bf-lines">
      {bill.lines?.map((l) => (
        <span key={l.service}>
          {titles[l.service]} · {l.quantity} × {money(l.unitMinor)}
        </span>
      )) ?? bill.quantity}
    </div>
  );
}
export function ExtraFields({
  data,
  value,
  change,
  disabled = false,
}: {
  data: Board;
  value: Extras;
  change: (e: Extras) => void;
  disabled?: boolean;
}) {
  if (!data.prices || !data.methods.length) return null;
  return (
    <div className="bf-extras">
      {keys.map((k) => {
        const key = k === 'breakfast' ? 'extraBreakfast' : 'extraProtein';
        const n = value[key] ?? 0;
        const set = (q: number) => change({ [key]: Math.max(0, Math.min(99, Math.trunc(q))) });
        return (
          <div key={key}>
            <span>
              <b>{titles[k]}</b>
              <small>{money(data.prices![k])} each</small>
            </span>
            <span className="bf-step">
              <button
                type="button"
                aria-label={'Decrease ' + titles[k]}
                disabled={disabled || n === 0}
                onClick={() => set(n - 1)}
              >
                −
              </button>
              <input
                type="number"
                inputMode="numeric"
                aria-label={titles[k] + ' quantity'}
                min={0}
                max={99}
                disabled={disabled}
                value={n || ''}
                placeholder="0"
                onChange={(e) => set(+e.target.value)}
              />
              <button
                type="button"
                aria-label={'Increase ' + titles[k]}
                disabled={disabled || n === 99}
                onClick={() => set(n + 1)}
              >
                +
              </button>
            </span>
            <strong>{money(n * data.prices![k])}</strong>
          </div>
        );
      })}
    </div>
  );
}
type Props = {
  data: Board;
  propertyId: string;
  disabled: boolean;
  selected: string[];
  done: (msg: string, room: string, bill?: string) => void;
};
type Task = (typeof keys)[number] | 'prices';
export function ServiceButtons(props: Props) {
  const [task, open] = useState<Task>();
  const [prompt, showPrompt] = useState(false);
  const [bulk, setBulk] = useState<'empty' | 'open'>();
  const { data, disabled } = props;
  if (!data.prices) return null;
  const canBill = data.canRecord && data.methods.length > 0;
  if (!data.canPrice && !canBill) return null;
  return (
    <div className="bf-service-buttons">
      {canBill &&
        keys.map((k) => (
          <button
            type="button"
            className="ops-button"
            key={k}
            disabled={disabled}
            onClick={() => {
              setBulk(undefined);
              if (props.selected.length) open(k);
              else showPrompt(true);
            }}
          >
            {k === 'protein' ? <EggFried size={17} /> : <Utensils size={17} />} {titles[k]}{' '}
            <b>{money(data.prices![k])}</b>
          </button>
        ))}
      {canBill && (
        <>
          <button
            type="button"
            className="ops-button"
            disabled={disabled}
            onClick={() => {
              showPrompt(false);
              setBulk(eligibleRooms(data).length ? 'open' : 'empty');
            }}
          >
            <ListPlus size={17} /> Bulk extras
          </button>
          {bulk === 'empty' && !eligibleRooms(data).length && (
            <span role="alert">
              No rooms have been served for this date. Record breakfast service first.
            </span>
          )}
          {bulk === 'open' && (
            <BulkExtras key={data.day} {...props} close={() => setBulk(undefined)} />
          )}
        </>
      )}
      {data.canPrice && (
        <button
          className="ops-button"
          type="button"
          disabled={disabled}
          onClick={() => open('prices')}
        >
          <Tags size={17} />
          Service prices
        </button>
      )}
      {prompt && !task && !props.selected.length ? (
        <span role="status">Select a room in the breakfast register first.</span>
      ) : (
        task && <ServiceForm {...props} task={task} close={() => open(undefined)} />
      )}
    </div>
  );
}
function ServiceForm({
  task,
  close,
  propertyId,
  data,
  selected,
  disabled,
  done,
}: Props & { task: Task; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const client = useQueryClient();
  const [source] = useState(data);
  const [requestId] = useState(() => crypto.randomUUID());
  const [picked, select] = useState(selected.length === 1 ? selected[0]! : '');
  const [slot, choose] = useState('');
  const [note, reason] = useState('');
  const [method, pay] = useState(data.methods[0]);
  const [extras, set] = useState<Extras>(
    task === 'protein' ? { extraProtein: 1 } : { extraBreakfast: 1 },
  );
  const [prices, edit] = useState(source.prices!);
  const [busy, lock] = useState(false);
  const [error, warn] = useState('');
  const room = source.rooms.find((r) => r.id === picked);
  const guests = (room?.people ?? []).flatMap((g, i) =>
    !g.pending &&
    !g.correction &&
    !g.scheduled &&
    (g.status === 'served' ||
      (!g.orderId && g.mode !== 'delivery' && ['waiting', 'ready', 'requested'].includes(g.status)))
      ? [i]
      : [],
  );
  const target = guests.length === 1 ? guests[0] : slot === '' ? undefined : Number(slot);
  const due = serviceTotal(source, extras);
  const b = useBilling();
  const pricing = task === 'prices';
  const past = data.today !== source.day;
  const stale =
    source.day !== data.day ||
    source.policy.revision !== data.policy.revision ||
    (!pricing && room && room.revision !== data.rooms.find((r) => r.id === room.id)?.revision);
  const valid =
    pricing ||
    !!(
      room &&
      method &&
      due &&
      (!room.people?.length || target !== undefined) &&
      (!past || note.trim().length >= 3)
    );
  async function submit() {
    if (!valid || busy || stale || disabled) return;
    warn('');
    lock(true);
    try {
      const res = await api<{ orderId?: string }>(
        '/api/v1/staff/breakfast/' +
          propertyId +
          (pricing ? '/prices' : '') +
          '?propertyId=' +
          propertyId,
        {
          method: 'POST',
          body: JSON.stringify(
            pricing
              ? { prices, revision: source.policy.revision }
              : {
                  action: 'recordPastService',
                  amendHistory: true,
                  requestId,
                  day: source.day,
                  roomId: picked,
                  revision: room!.revision,
                  policyRevision: source.policy.revision,
                  ...(room!.people?.length
                    ? { slots: [target] }
                    : { guests: ['Room ' + room!.number] }),
                  reason: note.trim() || 'Additional breakfast services',
                  mode: 'restaurant',
                  method,
                  settlement: settlement(b, due),
                  ...extras,
                },
          ),
        },
      );
      await client.invalidateQueries({
        predicate: (q) => /breakfast|payment/.test(String(q.queryKey[0])),
      });
      done(
        pricing
          ? 'Service prices updated. Existing bills keep their original prices.'
          : 'Room ' +
              room!.number +
              ' · ' +
              money(due) +
              ' · ' +
              resultText(settlement(b, due), data.executiveDirect),
        picked,
        res.orderId,
      );
      close();
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Unable to save. Check the register.');
      lock(false);
    }
  }
  return (
    <dialog
      className="bf-service-form"
      ref={dialog}
      aria-labelledby="bf-service-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div>
          <h2 id="bf-service-title">{pricing ? 'Breakfast service prices' : titles[task]}</h2>
          <button type="button" aria-label="Close" onClick={close} disabled={busy}>
            <X size={18} />
          </button>
        </div>
        <fieldset disabled={busy}>
          {pricing ? (
            <>
              {(['delivery', ...keys] as const).map((k) => (
                <label key={k}>
                  {titles[k]} (₦)
                  <input
                    required
                    type="number"
                    step=".01"
                    min=".01"
                    max="50000"
                    defaultValue={prices[k] / 100}
                    onChange={(e) => edit({ ...prices, [k]: Math.round(+e.target.value * 100) })}
                  />
                </label>
              ))}
              <small>
                Applies to new bills across this property. Existing bills keep their original
                prices.
              </small>
            </>
          ) : (
            <>
              <label>
                Room · {source.day}
                <select
                  required
                  value={picked}
                  onChange={(e) => {
                    select(e.target.value);
                    b.verify('');
                    choose('');
                  }}
                >
                  <option value="">Choose a room</option>
                  {source.rooms
                    .filter((r) => selected.includes(r.id))
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        Room {r.number}
                      </option>
                    ))}
                </select>
              </label>
              {!!room?.people?.length && (
                <label>
                  Guest
                  <select required value={target ?? ''} onChange={(e) => choose(e.target.value)}>
                    <option value="">
                      {guests.length ? 'Choose a guest' : 'No eligible guests'}
                    </option>
                    {guests.map((i) => (
                      <option key={i} value={i}>
                        {room.people![i]!.guest} · {room.people![i]!.status}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <small>
                {target !== undefined && room?.people?.[target]?.status === 'served'
                  ? 'Creates a separate bill. Previous bills stay unchanged.'
                  : 'Records restaurant service. To include delivery, use the room entry form.'}
              </small>
              <ExtraFields
                data={source}
                value={extras}
                change={(v) => {
                  b.verify('');
                  set({ ...extras, ...v });
                }}
              />
              <label>
                {b.kind === 'executive' ? 'Method if billed personally' : 'Payment method'}
                <select
                  value={method}
                  onChange={(e) => {
                    pay(e.target.value);
                    b.verify('');
                  }}
                >
                  {source.methods.map((m) => (
                    <option key={m} value={m}>
                      {m === 'manual_pos' ? 'POS terminal' : 'Bank transfer'}
                    </option>
                  ))}
                </select>
              </label>
              <BillingChoice b={b} data={source} due={due} method={method} />
              {past && (
                <label>
                  Reason for date
                  <ReasonField
                    category="breakfastDate"
                    required
                    minLength={3}
                    maxLength={160}
                    value={note}
                    onValueChange={(reasonText) => reason(reasonText)}
                  />
                </label>
              )}
            </>
          )}
          {(stale || error) && (
            <strong role="alert">
              {stale ? 'The register changed. Reopen this form to review.' : error}
            </strong>
          )}
          <button
            className="ops-button bf-main"
            type="submit"
            disabled={!valid || !!stale || disabled}
          >
            {busy
              ? 'Saving…'
              : pricing
                ? 'Save prices'
                : (b.kind === 'paid'
                    ? 'Create paid bill'
                    : b.kind === 'executive'
                      ? data.executiveDirect
                        ? 'Create executive order'
                        : 'Request executive order'
                      : 'Create unpaid bill') +
                  ' · ' +
                  money(due)}
          </button>
        </fieldset>
      </form>
    </dialog>
  );
}

type Room = Board['rooms'][number];
function servedSlots(room?: Room) {
  return (room?.people ?? []).flatMap((g, i) =>
    g.status === 'served' && !g.pending && !g.correction && !g.scheduled ? [i] : [],
  );
}
function eligibleRooms(data: Board) {
  return data.rooms.filter((r) => servedSlots(r).length);
}
function newLine(data: Board) {
  return {
    requestId: crypto.randomUUID(),
    number: '',
    slot: '',
    method: data.methods[0]!,
    extras: {} as Extras,
    kind: 'unpaid' as Options['kind'],
    verified: '',
    reference: '',
    beneficiary: '',
  };
}
type Line = ReturnType<typeof newLine>;
function BulkExtras({ data, propertyId, disabled, done, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const [source] = useState(data);
  const [lines, setLines] = useState<Line[]>([]);
  const [numbers, type] = useState('');
  const [review, preview] = useState(false);
  function addRooms() {
    const entered = numbers
      .trim()
      .split(/[,;\s]+/)
      .filter(Boolean);
    const found = entered.map((n) => rooms.find((r) => r.number.toLowerCase() === n.toLowerCase()));
    const unknown = entered.filter((_, i) => !found[i]);
    if (unknown.length) {
      warn('Not served or unavailable for this date · ' + unknown.join(', '));
      return;
    }
    const unique = new Set(found.map((r) => r!.number));
    lines.forEach((l) => unique.delete(l.number));
    if (lines.length + unique.size > 100) {
      warn('Enter up to 100 rooms per batch.');
      return;
    }
    setLines([...lines, ...Array.from(unique, (number) => ({ ...newLine(source), number }))]);
    type('');
    warn('');
  }
  const [reason, setReason] = useState('');
  const [busy, lock] = useState(false);
  const [error, warn] = useState('');
  const rooms = eligibleRooms(source);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const rows = lines.map((line) => {
    const room = rooms.find((r) => r.number.toLowerCase() === line.number.trim().toLowerCase());
    const slots = servedSlots(room);
    const slot = slots.length === 1 ? slots[0] : line.slot === '' ? undefined : Number(line.slot);
    const due = serviceTotal(source, line.extras);
    const patch = (v: Partial<Line>) =>
      setLines((prev) =>
        prev.map((l) => (l.requestId === line.requestId ? { ...l, verified: '', ...v } : l)),
      );
    const b: Options = {
      ...line,
      choose: (v) => patch({ kind: typeof v === 'function' ? v(line.kind) : v }),
      pick: (v) => patch({ beneficiary: typeof v === 'function' ? v(line.beneficiary) : v }),
      ref: (v) => patch({ reference: typeof v === 'function' ? v(line.reference) : v }),
      verify: (v) => patch({ verified: typeof v === 'function' ? v(line.verified) : v }),
    };
    const message = !room
      ? line.number
        ? 'Enter a served room number for this date.'
        : ''
      : lines.some((l) => l !== line && l.number.trim().toLowerCase() === room.number.toLowerCase())
        ? 'This room is already in the batch.'
        : room.revision !== data.rooms.find((r) => r.id === room.id)?.revision
          ? 'Room updated. Reopen bulk extras.'
          : '';
    return { room, line, slots, slot, due, patch, b, message };
  });
  const total = rows.reduce((sum, r) => sum + r.due, 0);
  const stale = source.policy.revision !== data.policy.revision || source.day !== data.day;
  const valid =
    !disabled &&
    !busy &&
    !stale &&
    rows.length > 0 &&
    !numbers.trim() &&
    rows.every((r) => r.room && !r.message && r.slot !== undefined && r.due > 0);
  async function save() {
    if (!valid) return;
    if (!review) {
      preview(true);
      warn('');
      return;
    }
    lock(true);
    warn('');
    try {
      await api('/api/v1/staff/breakfast/' + propertyId + '/past-rooms?propertyId=' + propertyId, {
        method: 'POST',
        body: JSON.stringify({
          day: source.day,
          policyRevision: source.policy.revision,
          reason: reason.trim() || 'Bulk breakfast extras',
          rooms: rows.map(({ room, line, slot, b, due }) => ({
            roomId: room!.id,
            revision: room!.revision,
            slots: [slot],
            requestId: line.requestId,
            servedOnly: true,
            mode: 'restaurant',
            method: line.method,
            ...line.extras,
            settlement: settlement(b, due),
          })),
        }),
      });
      await client.invalidateQueries({
        predicate: (q) => /breakfast|payment/.test(String(q.queryKey[0])),
      });
      done('Extras recorded for ' + rows.length + ' room(s) · ' + money(total), '');
      close();
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Check the register before retrying.');
      lock(false);
    }
  }
  return (
    <dialog
      className="bf-service-form bf-bulk-extras"
      ref={dialog}
      aria-labelledby="bulk-extras-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div>
          <h2 id="bulk-extras-title">Bulk extras</h2>
          <button type="button" onClick={close} disabled={busy} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <p>
          {source.day} · {rooms.length} served room(s). Enter each room once. Each gets a separate
          bill.
        </p>
        <fieldset disabled={busy}>
          {review ? (
            <article className="bf-extra-review">
              <strong>Review entries · {money(total)}</strong>
              {rows.map(({ line, due, slot, room }) => (
                <section key={line.requestId}>
                  <b>
                    Room {line.number} · {room!.people![slot!]!.guest}
                  </b>
                  <span>
                    Extra Complimentary Breakfast × {line.extras.extraBreakfast || 0} · Extra
                    Breakfast Protein × {line.extras.extraProtein || 0}
                  </span>
                  <strong>
                    {money(due)} ·{' '}
                    {line.kind === 'executive'
                      ? (source.executiveDirect ? 'Executive order' : 'Executive request') +
                        ' · ' +
                        source.beneficiaries?.find((u) => u.id === line.beneficiary)?.name
                      : (line.kind === 'paid' ? 'Paid' : 'Unpaid') +
                        ' · ' +
                        (line.method === 'manual_pos' ? 'POS terminal' : 'Bank transfer')}
                  </strong>
                </section>
              ))}
              <button type="button" onClick={() => preview(false)}>
                Edit entries
              </button>
            </article>
          ) : (
            <>
              <article className="bf-extra-layout">
                <aside>
                  <label>
                    Room numbers
                    <input
                      autoComplete="off"
                      placeholder="101, 102, 314"
                      value={numbers}
                      onChange={(e) => {
                        type(e.target.value);
                        warn('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addRooms();
                        }
                      }}
                    />
                  </label>
                  <button type="button" disabled={!numbers.trim()} onClick={addRooms}>
                    Add rooms
                  </button>
                  <div>
                    {rooms.map((r) => {
                      const checked = lines.some((l) => l.number === r.number);
                      return (
                        <label key={r.id}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!checked && lines.length >= 100}
                            onChange={() => {
                              warn('');
                              setLines(
                                checked
                                  ? lines.filter((l) => l.number !== r.number)
                                  : [...lines, { ...newLine(source), number: r.number }],
                              );
                            }}
                          />
                          Room {r.number}
                        </label>
                      );
                    })}
                  </div>
                </aside>
                <div>
                  {!lines.length && (
                    <p>Enter room numbers or tick the served rooms that requested extras.</p>
                  )}
                  {rows.map(({ line, slots, slot, room, b, due, message, patch }) => (
                    <section key={line.requestId}>
                      <div>
                        <strong>
                          Room {line.number} · {money(due)}
                        </strong>
                        {slots.length > 1 && (
                          <label>
                            Served guest
                            <select
                              required
                              value={slot ?? ''}
                              onChange={(e) => patch({ slot: e.target.value })}
                            >
                              <option value="">Choose guest</option>
                              {slots.map((s) => (
                                <option key={s} value={s}>
                                  {room!.people![s]!.guest}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <label>
                          Payment method
                          <select
                            value={line.method}
                            onChange={(e) => patch({ method: e.target.value })}
                          >
                            {source.methods.map((m) => (
                              <option key={m} value={m}>
                                {m === 'manual_pos' ? 'POS terminal' : 'Bank transfer'}
                              </option>
                            ))}
                          </select>
                        </label>
                        {rows.length > 0 && (
                          <button
                            type="button"
                            aria-label={'Remove room ' + line.number}
                            onClick={() => setLines(lines.filter((l) => l !== line))}
                          >
                            <X size={16} />
                          </button>
                        )}
                      </div>
                      {message && <strong role="alert">{message}</strong>}
                      <ExtraFields
                        data={source}
                        value={line.extras}
                        change={(v) => patch({ extras: { ...line.extras, ...v } })}
                      />
                      <BillingChoice data={source} b={b} due={due} method={line.method} />
                    </section>
                  ))}
                </div>
              </article>
              {source.day !== source.today && (
                <label>
                  Reason for date
                  <ReasonField
                    category="breakfastDate"
                    required
                    minLength={3}
                    maxLength={160}
                    value={reason}
                    onValueChange={(reasonText) => setReason(reasonText)}
                  />
                </label>
              )}
            </>
          )}
          {(error || stale) && (
            <strong role="alert">
              {stale ? 'Prices or date changed. Reopen bulk extras.' : error}
            </strong>
          )}
          <button type="submit" className="bf-main" disabled={!valid}>
            {busy
              ? 'Saving…'
              : (review ? 'Record extras · ' : 'Review entries · ') +
                rows.length +
                ' room(s) · ' +
                money(total)}
          </button>
        </fieldset>
      </form>
    </dialog>
  );
}
