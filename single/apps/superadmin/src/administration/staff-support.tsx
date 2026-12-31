import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, ClipboardCheck, FileCheck2, MessageSquareText, Save } from 'lucide-react';
import { ownerApi } from '../api.js';
import { AiLoad, AiPage } from './ai-workspace.js';
import './staff-support.css';

const groups = {
  group_admin: 'Super Admin',
  property_admin: 'Hotel administrator',
  supervisor: 'Shift Supervisor',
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
  reminders: boolean;
  voidRequests: boolean;
  executiveRequests: boolean;
  duplicateMinutes?: number;
  reminderMinutes: number;
  voidRoles: Role[];
  executiveRoles: Role[];
};
type Data = { settings: Settings; revision: number };
const features = [
  {
    key: 'chat',
    label: 'Help chat',
    text: 'Staff can ask for guidance on using the portal.',
    icon: MessageSquareText,
  },
  {
    key: 'voidRequests',
    label: 'Full void requests',
    text: 'Staff can submit an order for a void review.',
    icon: ClipboardCheck,
  },
  {
    key: 'executiveRequests',
    label: 'Executive Order requests',
    text: 'Staff can request conversion of an eligible unpaid order.',
    icon: FileCheck2,
  },
  {
    key: 'reminders',
    label: 'Balance follow-up',
    text: 'Staff can see overdue balances for orders in their scope.',
    icon: BellRing,
  },
] as const;

export function StaffSupportSettings({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/admin/properties/' + propertyId + '/staff-support/preferences';
  const client = useQueryClient();
  const resource = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<Data>(path),
    retry: false,
  });
  const [draft, setDraft] = useState<Data>();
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
  return (
    <AiPage
      title="Staff Support"
      description="Choose which support tools staff can use and who reviews order requests."
      icon={MessageSquareText}
      link={{ href: '/ai/routing', label: 'Model Routing' }}
    >
      {!current || !values ? (
        <AiLoad error={resource.error} retry={() => void resource.refetch()} />
      ) : (
        <form
          className="ai-form support-policy"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft && !save.isPending) save.mutate(draft);
          }}
        >
          <fieldset disabled={save.isPending}>
            <section className="ai-card">
              <header className="ai-card-heading">
                <h2>Staff Portal tools</h2>
              </header>
              <div className="support-policy-features">
                {features.map(({ key, label, text, icon: Icon }) => (
                  <div key={key} className="support-policy-feature" data-enabled={values[key]}>
                    <Icon size={20} aria-hidden />
                    <div>
                      <label className="ai-checkbox">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={values[key]}
                          onChange={(event) => edit({ [key]: event.target.checked })}
                        />
                        {label}
                      </label>
                      <p>{text}</p>
                    </div>
                    <span className="ai-tag" data-tone={values[key] ? 'good' : undefined}>
                      {values[key] ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                ))}
              </div>
              <label className="support-policy-delay">
                Duplicate order window (minutes)
                <input
                  type="number"
                  min={0}
                  max={1440}
                  required
                  value={values.duplicateMinutes ?? 5}
                  onChange={(event) => edit({ duplicateMinutes: event.target.valueAsNumber })}
                />
                <small>
                  0 disables warnings. Check identical products across this outlet and related items
                  at the same destination. Default 5 minutes.
                </small>
              </label>
              {values.reminders && (
                <label className="support-policy-delay">
                  Show balances after (minutes)
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    required
                    value={values.reminderMinutes}
                    onChange={(event) => edit({ reminderMinutes: event.target.valueAsNumber })}
                  />
                </label>
              )}
            </section>
            <section className="ai-card" aria-labelledby="support-review-title">
              <header className="ai-card-heading">
                <div>
                  <h2 id="support-review-title">Request reviewers</h2>
                  <p>
                    Every reviewer needs the transaction privilege for the order’s outlet. Selecting
                    groups narrows who receives the request.
                  </p>
                </div>
              </header>
              <div className="support-policy-review">
                {(['voidRoles', 'executiveRoles'] as const).map((key) => (
                  <fieldset key={key} className="support-policy-reviewers">
                    <legend>{key === 'voidRoles' ? 'Full void' : 'Executive Order'}</legend>
                    <div className="ai-inline">
                      <span className="ai-tag" data-tone="good">
                        {values[key].length
                          ? `${values[key].length} selected groups`
                          : 'All eligible reviewers'}
                      </span>
                      {values[key].length > 0 && (
                        <button type="button" onClick={() => edit({ [key]: [] })}>
                          Allow all eligible
                        </button>
                      )}
                    </div>
                    <div className="support-policy-groups">
                      {Object.entries(groups).map(([id, label]) => {
                        const role = id as Role;
                        return (
                          <label key={id} className="ai-checkbox">
                            <input
                              type="checkbox"
                              checked={values[key].includes(role)}
                              onChange={(event) =>
                                edit({
                                  [key]: event.target.checked
                                    ? [...values[key], role]
                                    : values[key].filter((item) => item !== role),
                                })
                              }
                            />
                            {label}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                ))}
              </div>
            </section>
            <footer className="ai-inline">
              <button type="submit" className="ai-primary" disabled={!draft}>
                <Save size={16} aria-hidden /> Save support settings
              </button>
              {draft && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft(undefined);
                    save.reset();
                    void resource.refetch();
                  }}
                >
                  Discard changes
                </button>
              )}
              {save.isSuccess && <span role="status">Settings saved.</span>}
              {save.isError && (
                <span className="ai-notice" role="alert">
                  {save.error.message}
                </span>
              )}
            </footer>
          </fieldset>
        </form>
      )}
    </AiPage>
  );
}
