import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { StaffTimeoutPolicySchema, type StaffTimeoutPolicy } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { AccessState, AccessNotice, useAccessMutation } from './access-ui.js';
import { useSettingsGuard } from './settings-studio.js';

const fields = [
  [
    'idleMinutes',
    'Idle lock (minutes)',
    2,
    240,
    'Lock an unattended workstation. Background updates do not extend this timer.',
  ],
  [
    'loginHours',
    'Maximum login duration (hours)',
    1,
    168,
    'Require a new sign-in even when staff are active.',
  ],
  [
    'inviteHours',
    'Invitation expiry (hours)',
    1,
    168,
    'Validity of a new single-use staff activation link.',
  ],
  [
    'resetHours',
    'Password reset expiry (hours)',
    1,
    24,
    'Validity of a new single-use staff password reset link.',
  ],
] as const;
type Saved = { policy: StaffTimeoutPolicy; revision: number };
export function TimeoutEditor({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/superadmin/staff-access/properties/' + propertyId + '/timeouts';
  const query = useQuery({ queryKey: [path], queryFn: () => ownerApi<Saved>(path) });
  if (!query.data)
    return (
      <AccessState
        loading={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
    );
  return <TimeoutForm path={path} saved={query.data} />;
}
function TimeoutForm({ path, saved }: { path: string; saved: Saved }) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<Saved | null>(null);
  const [notice, setNotice] = useState('');
  const current = draft ?? saved;
  const save = useAccessMutation(
    async () => ownerApi<Saved>(path, { method: 'PUT', body: JSON.stringify(current) }),
    (data) => {
      client.setQueryData([path], data);
      setDraft(null);
      setNotice('Timeout settings saved.');
    },
  );
  useSettingsGuard(!!draft, save.isPending);
  return (
    <section className="staff-panel ops-plan">
      <h2>Staff timeout policy</h2>
      <p>
        Changes apply to new sign-ins and newly issued links for this hotel. Existing sessions and
        links keep the deadlines assigned when issued.
      </p>
      <form
        className="access-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (StaffTimeoutPolicySchema.safeParse(current.policy).success) void save.run(undefined);
        }}
      >
        <fieldset disabled={save.isPending} className="access-field-grid">
          {fields.map(([name, label, min, max, hint]) => (
            <label key={name}>
              {label}
              <input
                type="number"
                step={1}
                required
                min={min}
                max={max}
                value={current.policy[name] || ''}
                aria-describedby={'help-' + name}
                onChange={(e) => {
                  setDraft({
                    ...current,
                    policy: { ...current.policy, [name]: Number(e.target.value) },
                  });
                  setNotice('');
                  save.reset();
                }}
              />
              <small id={'help-' + name}>
                {hint} Allowed range {min}–{max}.
              </small>
            </label>
          ))}
        </fieldset>
        <div className="team-action-grid">
          <button type="submit" className="team-primary" disabled={!draft || save.isPending}>
            Save timeout settings
          </button>
          <button
            type="button"
            disabled={!draft || save.isPending}
            onClick={async () => {
              try {
                const data = await ownerApi<Saved>(path);
                client.setQueryData([path], data);
                setDraft(null);
                save.reset();
                setNotice('Saved settings loaded.');
              } catch {
                setNotice('Unable to reload settings. Try again.');
              }
            }}
          >
            Reload saved values
          </button>
        </div>
        <AccessNotice notice={notice} error={save.error?.message} />
      </form>
    </section>
  );
}
