import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Pencil, Plus, Save, ServerCog, X } from 'lucide-react';
import { ownerApi } from '../api.js';
import {
  aiPath,
  AiLoad,
  AiPage,
  connectionLabel,
  providerNames,
  useAiConfiguration,
  type AiConfiguration,
  type Connection,
  type ProviderKind,
} from './ai-workspace.js';

type ProviderDraft = {
  id?: string;
  kind: ProviderKind;
  name: string;
  enabled: boolean;
  modelText: string;
  revision: number;
};

export function AiProviders({ propertyId }: { propertyId: string }) {
  const path = aiPath(propertyId);
  const resource = useAiConfiguration(propertyId);
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<ProviderDraft>();
  const [saved, setSaved] = useState(false);
  const data = resource.data;
  return (
    <AiPage
      title="AI Providers"
      description="Connect AI providers and list the models available for routing."
      icon={ServerCog}
      link={{ href: '/ai/activity', label: 'Activity & Health' }}
    >
      {!data ? (
        <AiLoad error={resource.error} retry={() => void resource.refetch()} />
      ) : (
        <div className="ai-provider-layout">
          <section className="ai-card">
            <header className="ai-card-heading">
              <div>
                <h2>Provider connections</h2>
                <p>{data.providers.length} configured</p>
              </div>
              <button
                type="button"
                className="ai-primary"
                onClick={() => {
                  setSaved(false);
                  setEditor({
                    kind: 'openai',
                    name: '',
                    enabled: false,
                    modelText: '',
                    revision: data.revision,
                  });
                }}
              >
                <Plus size={17} aria-hidden /> Add provider
              </button>
            </header>
            {!data.providers.length ? (
              <p className="ai-empty">Add a provider to configure credentials and models.</p>
            ) : (
              <ul className="ai-connections">
                {data.providers.map((item) => (
                  <li key={item.id} data-selected={item.id === editor?.id || undefined}>
                    <div className="ai-provider-icon">
                      <ServerCog size={19} aria-hidden />
                    </div>
                    <div className="ai-provider-info">
                      <strong>{connectionLabel(item)}</strong>
                      <small>
                        {providerNames[item.kind]} · {item.models.length}{' '}
                        {item.models.length === 1 ? 'model' : 'models'}
                      </small>
                    </div>
                    <span className="ai-tag" data-tone={item.enabled ? 'good' : undefined}>
                      {item.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    <button
                      type="button"
                      aria-label={'Edit ' + connectionLabel(item)}
                      onClick={() => {
                        setSaved(false);
                        setEditor({
                          id: item.id,
                          kind: item.kind,
                          name: connectionLabel(item),
                          enabled: item.enabled,
                          modelText: item.models.join('\n'),
                          revision: data.revision,
                        });
                      }}
                    >
                      <Pencil size={15} aria-hidden /> Edit
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {saved && (
              <p role="status" className="ai-notice">
                Provider saved.
              </p>
            )}
          </section>
          {editor && (
            <ProviderForm
              key={(editor.id ?? 'new') + ':' + editor.revision}
              draft={editor}
              connection={data.providers.find((item) => item.id === editor.id)}
              compatibleAvailable={data.compatibleAvailable}
              path={path}
              close={() => setEditor(undefined)}
              onSaved={(result) => {
                queryClient.setQueryData([path], result);
                setEditor(undefined);
                setSaved(true);
              }}
            />
          )}
        </div>
      )}
    </AiPage>
  );
}

function ProviderForm({
  draft,
  connection,
  compatibleAvailable,
  path,
  close,
  onSaved,
}: {
  draft: ProviderDraft;
  connection?: Connection;
  compatibleAvailable: boolean;
  path: string;
  close: () => void;
  onSaved: (result: AiConfiguration) => void;
}) {
  const [form, setForm] = useState(draft);
  const [credential, setCredential] = useState<'keep' | 'replace' | 'remove'>('keep');
  const [apiKey, setKey] = useState('');
  const change = (patch: Partial<ProviderDraft>) => setForm((prev) => ({ ...prev, ...patch }));
  const [model, setModel] = useState('');
  const models = form.modelText
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const catalogue = useMutation({
    mutationFn: () =>
      ownerApi<{ models: string[] }>(path + '/providers/catalogue', {
        method: 'POST',
        body: JSON.stringify({ providerId: connection?.id }),
      }),
  });
  const extras = catalogue.data?.models.filter((id) => !models.includes(id)) ?? [];
  const selected = extras.includes(model) ? model : (extras[0] ?? '');
  const save = useMutation({
    mutationFn: (body: object) =>
      ownerApi<AiConfiguration>(path + '/providers', {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    onSuccess: onSaved,
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    const { modelText, ...fields } = form;
    save.mutate({
      ...fields,
      models: modelText
        .split(/[\n,]+/)
        .map((entry) => entry.trim())
        .filter(Boolean),
      ...(credential === 'remove' ? { apiKey: null } : apiKey.trim() ? { apiKey } : {}),
    });
  }
  return (
    <section className="ai-card">
      <header className="ai-card-heading">
        <h2>{form.id ? 'Edit provider' : 'Add provider'}</h2>
        <button
          type="button"
          aria-label="Close provider form"
          disabled={save.isPending}
          onClick={close}
        >
          <X size={18} aria-hidden />
        </button>
      </header>
      <form className="ai-form" onSubmit={submit}>
        <fieldset disabled={save.isPending}>
          <label>
            Connection name
            <input
              value={form.name}
              required
              maxLength={80}
              placeholder="e.g. OpenAI · Hotel operations"
              onChange={(event) => change({ name: event.target.value })}
            />
          </label>
          <label>
            Provider
            <select
              value={form.kind}
              disabled={!!form.id}
              onChange={(event) => change({ kind: event.target.value as ProviderKind })}
            >
              {Object.entries(providerNames).map(([id, label]) => (
                <option key={id} value={id} disabled={id === 'compatible' && !compatibleAvailable}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {form.kind === 'compatible' && !compatibleAvailable && (
            <p className="ai-notice">
              Set the compatible gateway URL on the API server before enabling this connection.
            </p>
          )}
          <label>
            Model IDs <small>Enter one model ID per line.</small>
            <textarea
              rows={4}
              required={form.enabled}
              value={form.modelText}
              maxLength={5000}
              spellCheck={false}
              onChange={(event) => change({ modelText: event.target.value })}
            />
          </label>
          {connection?.hasKey &&
            ['openai', 'opencode', 'opencode-go'].includes(connection.kind) && (
              <div className="ai-secret">
                <button
                  type="button"
                  disabled={catalogue.isPending || credential !== 'keep'}
                  onClick={() => catalogue.mutate()}
                >
                  {catalogue.isPending ? 'Loading model catalogue…' : 'Load model catalogue'}
                </button>
                {catalogue.data &&
                  (extras.length ? (
                    <div className="ai-inline">
                      <label>
                        Available model
                        <select value={selected} onChange={(event) => setModel(event.target.value)}>
                          {extras.map((id) => (
                            <option key={id} value={id}>
                              {id}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        disabled={models.length >= 40 || !selected}
                        onClick={() => change({ modelText: [...models, selected].join('\n') })}
                      >
                        Add model
                      </button>
                    </div>
                  ) : (
                    <p role="status">All compatible catalogue models are already in the list.</p>
                  ))}
                {catalogue.isError && (
                  <p className="ai-notice" role="alert">
                    {catalogue.error.message}
                  </p>
                )}
              </div>
            )}
          <div className="ai-secret">
            {connection?.hasKey && credential === 'keep' ? (
              <>
                <div className="ai-key-heading">
                  <KeyRound size={16} aria-hidden /> API key{' '}
                  <span className="ai-tag" data-tone="good">
                    Saved
                  </span>
                </div>
                <div className="ai-key-mask" role="img" aria-label="Saved API key, masked">
                  ••••••••••••
                </div>
                <div className="ai-inline">
                  <button type="button" onClick={() => setCredential('replace')}>
                    Replace key
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCredential('remove');
                      change({ enabled: false });
                    }}
                  >
                    Remove key
                  </button>
                </div>
              </>
            ) : credential === 'remove' ? (
              <div className="ai-inline">
                <span>The key will be removed when you save.</span>
                <button type="button" onClick={() => setCredential('keep')}>
                  Keep saved key
                </button>
              </div>
            ) : (
              <label>
                {credential === 'replace' ? 'New API key' : 'API key'}
                <input
                  type="password"
                  value={apiKey}
                  maxLength={2048}
                  minLength={5}
                  autoComplete="new-password"
                  spellCheck={false}
                  required={form.enabled || credential === 'replace'}
                  onChange={(event) => setKey(event.target.value)}
                />
                {credential === 'replace' && (
                  <button
                    type="button"
                    onClick={() => {
                      setKey('');
                      setCredential('keep');
                    }}
                  >
                    Keep saved key
                  </button>
                )}
              </label>
            )}
          </div>
          <label className="ai-checkbox">
            <input
              type="checkbox"
              checked={form.enabled}
              disabled={credential === 'remove'}
              onChange={(event) => change({ enabled: event.target.checked })}
            />
            Enable this connection for model routing
          </label>
          <div className="ai-inline">
            <button type="submit" className="ai-primary">
              <Save size={16} aria-hidden /> Save provider
            </button>
            <button type="button" onClick={close}>
              Cancel
            </button>
          </div>
          {save.isError && (
            <p className="ai-notice" role="alert">
              {save.error.message}
            </p>
          )}
        </fieldset>
      </form>
    </section>
  );
}
