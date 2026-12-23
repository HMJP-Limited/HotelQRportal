import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Trash2 } from 'lucide-react';
import { ownerApi } from '../api.js';
import './transaction-settings.css';
const labels = {
  cancel: 'Cancel unpaid orders',
  void: 'Full void',
  partial_void: 'Partial void',
  refund: 'Refund',
  comp: 'Complimentary orders',
  correction: 'Correct payment method',
  discount: 'Apply discounts',
};
type Action = keyof typeof labels;
type Override = { assignment: string; allow: boolean; review: boolean; limit: number | null };
type Rule = { enabled: boolean; review: boolean; limit: number | null; exceptions: Override[] };
type Data = {
  revision: number;
  defaults: Record<Action, string[]>;
  settings: Partial<Record<Action, Rule>>;
  assignments: { id: string; role: string; outletId: string | null; user: { name: string } }[];
  outlets: { id: string; name: string }[];
};
const empty: Rule = { enabled: true, review: false, limit: null, exceptions: [] };
const title = (s: string) => s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
function Amount({ value, change }: { value: number | null; change: (x: number | null) => void }) {
  return (
    <label>
      Maximum (₦)
      <input
        type="number"
        min="0.01"
        step="0.01"
        max="21474836.47"
        placeholder="No extra limit"
        defaultValue={value === null ? '' : value / 100}
        onChange={(e) => change(e.target.value ? Math.round(Number(e.target.value) * 100) : null)}
      />
    </label>
  );
}
export function TransactionSettings({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/admin/properties/' + propertyId + '/transaction-privileges';
  const cache = useQueryClient();
  const q = useQuery({ queryKey: [path], queryFn: () => ownerApi<Data>(path), retry: false });
  const [draft, set] = useState<Data>(),
    [key, select] = useState<Action>('correction'),
    [epoch, reset] = useState(0);
  const save = useMutation({
    mutationFn: ({ revision, settings }: Data) =>
      ownerApi<Data>(path, { method: 'PUT', body: JSON.stringify({ revision, settings }) }),
    onSuccess: (data) => {
      cache.setQueryData([path], data);
      set(undefined);
      reset((n) => n + 1);
    },
  });
  const d = draft ?? q.data;
  if (!d)
    return (
      <section className="owner-page">
        {q.isError ? (
          <button onClick={() => void q.refetch()}>Retry transaction settings</button>
        ) : (
          'Loading permissions…'
        )}
      </section>
    );
  const rule = d.settings[key] ?? empty;
  const change = (patch: Partial<Rule>) => {
    save.reset();
    set({ ...d, settings: { ...d.settings, [key]: { ...rule, ...patch } } });
  };
  const pickable = d.assignments.filter(
    (a) => key !== 'correction' || d.defaults.correction.includes(a.role),
  );
  const available = pickable.filter((a) => !rule.exceptions.some((e) => e.assignment === a.id));
  const inactive = Object.entries(d.settings).find(([, r]) =>
    r.exceptions.some((e) => !d.assignments.some((a) => a.id === e.assignment)),
  );
  return (
    <div className="owner-page admin-workspace tx-settings">
      <header>
        <span className="staff-eyebrow">Staff access</span>
        <h1>Transaction privileges</h1>
        <p>
          Control each action across this hotel. Every change requires a reason and leaves an audit
          record.
        </p>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (draft && !inactive && !save.isPending) save.mutate(draft);
        }}
      >
        <fieldset disabled={save.isPending}>
          <nav aria-label="Transaction types">
            {(Object.keys(labels) as Action[]).map((k) => (
              <button type="button" key={k} aria-pressed={key === k} onClick={() => select(k)}>
                {labels[k]}
                {d.settings[k]?.enabled === false ? ' · Off' : ''}
              </button>
            ))}
          </nav>
          <section key={key + epoch + d.revision}>
            <h2>
              <ShieldCheck size={21} /> {labels[key]}
            </h2>
            <p>
              Default access · {(d.defaults[key] ?? []).map(title).join(', ')}
              {key === 'correction'
                ? ' · Cashiers can correct only their own collections.'
                : key === 'partial_void'
                  ? ' · Runners can also report missing items on claimed tickets.'
                  : ''}
            </p>
            {key === 'correction' && (
              <p>
                POS ↔ verified bank transfer on eligible single receipts. Checkout options stay
                unchanged. Closed periods, bulk collections and settled payments stay protected.
              </p>
            )}
            {key === 'discount' && (
              <p>
                Apply a fixed amount or percentage to an eligible unpaid bill. The maximum is the
                amount of the discount.
              </p>
            )}
            <div className="tx-rule">
              <label>
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) => change({ enabled: e.target.checked })}
                />{' '}
                Enable this action
              </label>
              {key !== 'discount' && (
                <label>
                  <input
                    type="checkbox"
                    checked={rule.review}
                    onChange={(e) => change({ review: e.target.checked })}
                  />{' '}
                  Require administrator approval for delegated staff
                </label>
              )}
              <Amount value={rule.limit} change={(limit) => change({ limit })} />
            </div>
            <p>
              Managers, supervisors with manager access, and administrators can act directly within
              their scope. Disabled actions and the lowest applicable limit apply to everyone.
              Sensitive financial actions can still require the acting user's MFA.
            </p>
            <h3>Individual staff</h3>
            <p>
              Select a staff assignment to allow or block this action within its outlet scope. A
              block takes priority across matching roles.
            </p>
            {rule.exceptions.map((x, i) => {
              const a = d.assignments.find((a) => a.id === x.assignment);
              const update = (patch: Partial<Override>) =>
                change({
                  exceptions: rule.exceptions.map((v, j) => (j === i ? { ...v, ...patch } : v)),
                });
              return (
                <div className="tx-rule" key={x.assignment}>
                  <strong>
                    {a ? a.user.name : 'Inactive assignment'}
                    <small>
                      {a &&
                        title(a.role) +
                          ' · ' +
                          (a.outletId
                            ? d.outlets.find((o) => o.id === a.outletId)?.name
                            : 'All outlets')}
                    </small>
                  </strong>
                  <select
                    aria-label="Permission"
                    value={x.allow ? 'yes' : 'no'}
                    onChange={(e) => update({ allow: e.target.value === 'yes' })}
                  >
                    <option value="yes">Allow</option>
                    <option value="no">Block</option>
                  </select>
                  {x.allow && (
                    <>
                      {key !== 'discount' && (
                        <label>
                          <input
                            type="checkbox"
                            checked={x.review}
                            onChange={(e) => update({ review: e.target.checked })}
                          />{' '}
                          Require approval for delegated staff
                        </label>
                      )}
                      <Amount value={x.limit} change={(limit) => update({ limit })} />
                    </>
                  )}
                  <button
                    type="button"
                    aria-label="Remove exception"
                    onClick={() => change({ exceptions: rule.exceptions.filter((v) => v !== x) })}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              );
            })}
            <select
              aria-label="Add staff assignment"
              disabled={!available.length}
              value=""
              onChange={(e) =>
                change({
                  exceptions: [
                    ...rule.exceptions,
                    { assignment: e.target.value, allow: false, review: false, limit: null },
                  ],
                })
              }
            >
              <option disabled value="">
                Add staff assignment…
              </option>
              {available.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.user.name} · {title(a.role)} ·{' '}
                  {a.outletId ? d.outlets.find((o) => o.id === a.outletId)?.name : 'All outlets'}
                </option>
              ))}
            </select>
          </section>
          <footer>
            <span role="status">
              {inactive
                ? 'Remove inactive assignments in ' + labels[inactive[0] as Action]
                : (save.error?.message ??
                  (draft
                    ? 'Unsaved changes'
                    : save.isSuccess
                      ? 'Privileges saved'
                      : 'Revision ' + d.revision))}
            </span>
            <button
              type="button"
              disabled={!draft}
              onClick={() => {
                set(undefined);
                reset((n) => n + 1);
                save.reset();
                void q.refetch();
              }}
            >
              Discard
            </button>
            <button disabled={!draft || !!inactive} type="submit">
              {save.isPending ? 'Saving…' : 'Save privileges'}
            </button>
          </footer>
        </fieldset>
      </form>
    </div>
  );
}
