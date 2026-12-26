import { useState, useRef, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { EggFried, Utensils, Tags, X } from 'lucide-react';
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
              if (props.selected.length) open(k);
              else showPrompt(true);
            }}
          >
            {k === 'protein' ? <EggFried size={17} /> : <Utensils size={17} />} {titles[k]}{' '}
            <b>{money(data.prices![k])}</b>
          </button>
        ))}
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
                        {room.people![i].guest} · {room.people![i].status}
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
                  <input
                    required
                    minLength={3}
                    maxLength={160}
                    value={note}
                    onChange={(e) => reason(e.target.value)}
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
