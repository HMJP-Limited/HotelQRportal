import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareText, Save, Waypoints } from 'lucide-react';
import { ownerApi } from '../api.js';
import './staff-support.css';

const groups = {
  group_admin: 'Hotel owner / super admin',
  property_admin: 'Hotel administrator',
  manager: 'Manager / supervisor',
  cashier: 'Cashier',
  accountant: 'Finance',
  front_desk: 'Front desk',
  waiter: 'Service team',
  runner: 'Runner',
  kitchen: 'Kitchen',
  bar: 'Bar',
};
type Role = keyof typeof groups;
type Settings = {
  chat: boolean;
  voidRequests: boolean;
  executiveRequests: boolean;
  reminders: boolean;
  reminderMinutes: number;
  voidRoles: Role[];
  executiveRoles: Role[];
};
type Data = {
  settings: Settings;
  revision: number;
};
const features = [
  ['chat', 'Staff help chat'],
  ['voidRequests', 'Allow full void requests'],
  ['executiveRequests', 'Allow Executive order requests'],
  ['reminders', 'Show outstanding balance reminders'],
] as const;

export function StaffSupportSettings({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/admin/properties/' + propertyId + '/staff-support/preferences';
  const client = useQueryClient();
  const resource = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<Data>(path),
    retry: false,
  });
  const [draft, setDraft] = useState<{ settings: Settings; revision: number }>();
  const save = useMutation({
    mutationFn: (body: Data) => ownerApi<Data>(path, { method: 'PUT', body: JSON.stringify(body) }),
    onSuccess: (result) => {
      client.setQueryData([path], result);
      setDraft(undefined);
    },
  });
  const current = draft ?? resource.data;
  const values = current?.settings;
  const edit = (patch: Partial<Settings>) => {
    if (!current) return;
    save.reset();
    setDraft({ revision: current.revision, settings: { ...current.settings, ...patch } });
  };
  const changed = !!draft;
  const busy = save.isPending;
  return (
    <section className="owner-page admin-workspace support-settings">
      <header>
        <h1>Staff support</h1>
        <p>Manage help chat, reviewer routing and balance reminders for this property.</p>
      </header>
      {!current || !values ? (
        resource.isError ? (
          <div role="alert">
            {resource.error.message}{' '}
            <button type="button" onClick={() => void resource.refetch()}>
              Retry
            </button>
          </div>
        ) : (
          <p role="status">Loading settings…</p>
        )
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || !changed) return;
            save.mutate({
              revision: current.revision,
              settings: values,
            });
          }}
        >
          <fieldset disabled={busy}>
            <legend>
              <MessageSquareText size={18} aria-hidden /> Staff workspace
            </legend>
            <div className="support-settings-grid">
              {features.map(([key, label]) => (
                <label className="support-setting-check" key={key}>
                  <input
                    type="checkbox"
                    checked={values[key]}
                    onChange={(e) => edit({ [key]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
            </div>
            {values.reminders && (
              <label>
                Show a reminder after (minutes)
                <input
                  type="number"
                  min={0}
                  max={1440}
                  required
                  value={values.reminderMinutes}
                  onChange={(event) => edit({ reminderMinutes: Number(event.target.value) })}
                />
              </label>
            )}
          </fieldset>
          <fieldset disabled={busy}>
            <legend>
              <Waypoints size={18} aria-hidden /> Request routing
            </legend>
            <p>
              With no groups selected, any reviewer with the required privilege for the order’s
              outlet can review it. Selecting groups narrows that list.
            </p>
            <div className="support-settings-grid">
              {(['voidRoles', 'executiveRoles'] as const).map((key) => (
                <fieldset className="support-settings-roles" key={key}>
                  <legend>
                    {key === 'voidRoles' ? 'Void reviewers' : 'Executive order reviewers'}
                  </legend>
                  {Object.entries(groups).map(([role, label]) => (
                    <label className="support-setting-check" key={role}>
                      <input
                        type="checkbox"
                        checked={values[key].includes(role as Role)}
                        onChange={(event) =>
                          edit({
                            [key]: event.target.checked
                              ? [...values[key], role as Role]
                              : values[key].filter((item) => item !== role),
                          })
                        }
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          </fieldset>
          <div className="support-settings-buttons">
            <button type="submit" disabled={!changed || busy}>
              <Save size={16} aria-hidden /> Save settings
            </button>
            {save.isSuccess && <span role="status">Settings saved.</span>}
            {save.isError && <span role="alert">{save.error.message}</span>}
          </div>
        </form>
      )}
    </section>
  );
}
