import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import './breakfast-permissions.css';

export const labels = {
  view: ['View breakfast register', 'Open today’s room and guest list'],
  occupancy: ['Manage room occupancy', 'Verify or correct the first guest and mark vacant rooms'],
  guests: ['Register breakfast guests', 'Add guests for approval to an occupied room'],
  approve: ['Approve extra breakfasts', 'Authorise additional complimentary meals with a reason'],
  requests: [
    'Manage breakfast requests',
    'Record selections, declines, no-shows and restaurant service',
  ],
  prepare: ['Confirm preparation', 'Mark requested meals ready'],
  delivery: ['Confirm delivery', 'Choose the charge quantity and create a Rooms bill'],
  payment: ['Record delivery payments', 'Confirm POS or transfer payment on breakfast bills only'],
  correct: ['Correct breakfast records', 'Reopen unserved selections with a reason'],
  reports: ['View breakfast reports', 'Review previous days and print summaries'],
  identity: ['Guest references', 'Show guest names or booking references instead of guest numbers'],
  financial: [
    'Financial totals',
    'Include amounts in breakfast reports. Delivery and collection staff still see the bills needed for service.',
  ],
  close: ['Close or reopen service', 'Complete the daily handover or reopen with a reason'],
  afterHours: [
    'Override breakfast hours',
    'Register guests and take requests outside service hours with a reason',
  ],
  audit: ['Print exceptions', 'Requires breakfast reports permission'],
};
type Key = keyof typeof labels;
type Exceptions = Partial<Record<Key, boolean>>;
type Data = {
  superAdmin: boolean;
  exceptionsAllowed: Key[];
  blocked: Key[];
  constraints: Key[];
  revision: number;
  assignments: string[];
  defaults: Record<Key, boolean>;
  overrides: Exceptions;
};
const keys = Object.keys(labels) as Key[];
export function BreakfastPermissions({
  id,
  propertyId,
  hotel,
  name,
}: {
  id: string;
  propertyId: string;
  hotel: string;
  name: string;
}) {
  const path = '/api/v1/admin/users/' + id + '/breakfast-permissions/' + propertyId;
  const client = useQueryClient();
  const queryKey = ['breakfast-permissions', id, propertyId];
  const query = useQuery({ queryKey, queryFn: () => ownerApi<Data>(path), retry: false });
  const [draft, edit] = useState<Data>();
  const mutation = useMutation({
    mutationFn: (d: Data) =>
      ownerApi<Data>(path, {
        method: 'PUT',
        body: JSON.stringify({
          revision: d.revision,
          assignments: d.assignments,
          overrides: d.overrides,
        }),
      }),
    onSuccess: (result) => {
      client.setQueryData(queryKey, result);
      edit(undefined);
      void client.invalidateQueries({ queryKey: ['managed-staff-sessions', id] });
    },
  });
  const d = draft ?? query.data;
  if (!d || query.error)
    return (
      <div role="status">
        {query.error ? (
          <button type="button" onClick={() => void query.refetch()}>
            Retry breakfast permissions
          </button>
        ) : (
          'Loading breakfast permissions…'
        )}
      </div>
    );
  if (d.superAdmin)
    return (
      <section className="bf-access">
        <h3>Breakfast permissions</h3>
        <p>
          Hotel super admin · All capabilities. Service settings and independent approvals still
          apply.
        </p>
      </section>
    );
  const overrides = d.overrides;
  const constrained = (k: Key) =>
    d.blocked?.includes(k) && d.exceptionsAllowed?.includes(k)
      ? overrides[k] !== true ||
        (d.constraints.includes(k) && d.overrides[k] === true && query.data?.overrides[k] === true)
      : d.constraints.includes(k);
  const view = overrides.view ?? (d.defaults.view || Object.values(overrides).includes(true));
  const active = (k: Key) =>
    !constrained('view') &&
    !constrained(k) &&
    view &&
    (k === 'view' || (overrides[k] ?? d.defaults[k]));
  const changed = keys.some((k) => overrides[k] !== query.data?.overrides[k]);
  function modify(next: Exceptions) {
    mutation.reset();
    edit({ ...d!, overrides: next });
  }
  return (
    <section className="bf-access" aria-label="Breakfast permissions">
      <div className="bf-access-title">
        <div>
          <h3>Breakfast permissions</h3>
          <p>
            {name} · {hotel}
          </p>
        </div>
        <strong>
          {keys.filter(active).length} of {keys.length} enabled
        </strong>
      </div>
      <p>
        Role defaults follow this employee’s assignments. Exceptions apply across this hotel for
        breakfast only. Allowing a task includes access to the register. Blocking the register
        disables all breakfast tasks.
      </p>
      <fieldset disabled={mutation.isPending}>
        {keys.map((k) => (
          <label key={k}>
            <span>
              <strong>{labels[k][0]}</strong>
              <small>{labels[k][1]}</small>
            </span>
            <span className="bf-result" data-enabled={active(k)}>
              {constrained(k) ? 'Hotel block' : active(k) ? 'Enabled' : 'Off'}
            </span>
            <select
              aria-label={labels[k][0]}
              value={overrides[k] === undefined ? 'default' : overrides[k] ? 'allow' : 'block'}
              onChange={(e) => {
                const next = { ...overrides };
                if (e.target.value === 'default') delete next[k];
                else next[k] = e.target.value === 'allow';
                modify(next);
              }}
            >
              <option value="default">Role default · {d.defaults[k] ? 'On' : 'Off'}</option>
              <option value="allow">Allow</option>
              <option value="block">Block</option>
            </select>
          </label>
        ))}
      </fieldset>
      <p>
        Saving requires owner verification and signs this employee out on all devices. Other roles
        stay in place.
      </p>
      {mutation.error && (
        <p role="alert">{mutation.error.message} Discard and refresh before retrying.</p>
      )}
      {mutation.isSuccess && !draft && (
        <p role="status">Breakfast permissions saved. Ask the employee to sign in again.</p>
      )}
      <div className="bf-access-actions">
        <button
          type="button"
          className="team-secondary"
          disabled={mutation.isPending || !Object.keys(overrides).length}
          onClick={() => modify({})}
        >
          Restore role defaults
        </button>
        <button
          type="button"
          className="team-secondary"
          disabled={mutation.isPending}
          onClick={() => {
            edit(undefined);
            mutation.reset();
            void query.refetch();
          }}
        >
          Discard and refresh
        </button>
        <button
          type="button"
          disabled={!changed || mutation.isPending}
          onClick={() => mutation.mutate(d)}
        >
          Save breakfast permissions
        </button>
      </div>
    </section>
  );
}
