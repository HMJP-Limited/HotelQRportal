import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareText, Save, Waypoints } from 'lucide-react';
import { ownerApi } from '../api.js';
import './staff-support.css';

const providers = {
  openai: 'OpenAI',
  hetzner: 'Hetzner Inference',
  gemini: 'Google Gemini',
  opencode: 'OpenCode Console',
  'opencode-go': 'OpenCode Go',
  zai: 'Z.AI',
  anthropic: 'Anthropic',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  groq: 'Groq',
  mistral: 'Mistral',
  compatible: 'OpenAI-compatible gateway',
};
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
type Provider = keyof typeof providers;
type Role = keyof typeof groups;
type Settings = {
  chat: boolean;
  voidRequests: boolean;
  executiveRequests: boolean;
  reminders: boolean;
  reminderMinutes: number;
  providerEnabled: boolean;
  provider: Provider;
  model: string;
  dailyLimit: number;
  voidRoles: Role[];
  executiveRoles: Role[];
};
type Data = {
  settings: Settings;
  revision: number;
  configured: Provider[];
  compatibleAvailable: boolean;
};
const features = [
  ['chat', 'Staff help chat'],
  ['voidRequests', 'Allow full void requests'],
  ['executiveRequests', 'Allow Executive order requests'],
  ['reminders', 'Show outstanding balance reminders'],
] as const;

export function StaffSupportSettings({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/admin/properties/' + propertyId + '/staff-support';
  const client = useQueryClient();
  const resource = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<Data>(path),
    retry: false,
  });
  const [draft, setDraft] = useState<{ settings: Settings; revision: number }>();
  const [apiKey, setKey] = useState('');
  const [remove, setRemove] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const save = useMutation({
    mutationFn: (body: { settings: Settings; revision: number; apiKey?: string | null }) =>
      ownerApi<Data>(path, { method: 'PUT', body: JSON.stringify(body) }),
    onSuccess: (result) => {
      client.setQueryData([path], result);
      setDraft(undefined);
      setKey('');
      setRemove(false);
      setShowKey(false);
    },
  });
  const test = useMutation({
    mutationFn: () => ownerApi(path + '/test', { method: 'POST', body: '{}' }),
  });
  const current = draft ?? resource.data;
  const values = current?.settings;
  const edit = (patch: Partial<Settings>) => {
    if (!current) return;
    save.reset();
    test.reset();
    setDraft({ revision: current.revision, settings: { ...current.settings, ...patch } });
  };
  const changed = !!draft || !!apiKey || remove;
  const busy = save.isPending || test.isPending;
  const configured = !!values && resource.data?.configured.includes(values.provider);
  return (
    <section className="owner-page admin-workspace support-settings">
      <header>
        <h1>Staff support & AI</h1>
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
              ...(remove ? { apiKey: null } : apiKey ? { apiKey } : {}),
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
          <fieldset disabled={busy}>
            <legend>AI provider</legend>
            <p>
              The provider receives help keywords from a fixed vocabulary. The application matches
              an approved guide response and uses the local guide when the provider is unavailable.
            </p>
            <label className="support-setting-check">
              <input
                type="checkbox"
                checked={values.providerEnabled}
                onChange={(event) => edit({ providerEnabled: event.target.checked })}
              />
              Use AI to match help topics
            </label>
            <div className="support-settings-grid">
              <label>
                Provider
                <select
                  value={values.provider}
                  onChange={(event) => {
                    setKey('');
                    setRemove(false);
                    setShowKey(false);
                    edit({ provider: event.target.value as Provider, model: '' });
                  }}
                >
                  {Object.entries(providers).map(([id, label]) => (
                    <option
                      key={id}
                      value={id}
                      disabled={id === 'compatible' && !resource.data?.compatibleAvailable}
                    >
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Model ID
                <input
                  value={values.model}
                  maxLength={120}
                  pattern="[a-zA-Z0-9_./:\\-]*"
                  required={values.providerEnabled}
                  onChange={(event) => edit({ model: event.target.value })}
                />
              </label>
              <label>
                Daily model calls (UTC)
                <input
                  type="number"
                  min={1}
                  max={5000}
                  required
                  value={values.dailyLimit}
                  onChange={(event) => edit({ dailyLimit: Number(event.target.value) })}
                />
              </label>
              <div>
                <label>
                  API key {configured ? '· Saved' : ''}
                  <input
                    type={showKey ? 'text' : 'password'}
                    autoComplete="new-password"
                    spellCheck={false}
                    disabled={remove}
                    maxLength={2048}
                    value={apiKey}
                    onChange={(event) => {
                      setKey(event.target.value);
                      save.reset();
                      test.reset();
                    }}
                  />
                </label>
                <div className="support-settings-buttons">
                  <button type="button" disabled={!apiKey} onClick={() => setShowKey(!showKey)}>
                    {showKey ? 'Hide key' : 'Show key'}
                  </button>
                  {configured && (
                    <label className="support-setting-check">
                      <input
                        type="checkbox"
                        checked={remove}
                        onChange={(event) => {
                          setRemove(event.target.checked);
                          setKey('');
                          save.reset();
                          test.reset();
                        }}
                      />{' '}
                      Remove saved key
                    </label>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={changed || !configured || !values.model}
              onClick={() => test.mutate()}
            >
              Test saved provider
            </button>
            {test.isSuccess && <p role="status">Provider test passed.</p>}
            {test.isError && <p role="alert">{test.error.message}</p>}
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
