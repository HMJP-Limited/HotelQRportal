import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Network, Plus, Save, Trash2 } from 'lucide-react';
import { ownerApi } from '../api.js';
import {
  aiPath,
  AiLoad,
  AiPage,
  connectionLabel,
  routingTasks,
  useAiConfiguration,
  type AiConfiguration,
  type RouteEntry,
  type Task,
} from './ai-workspace.js';

type Draft = Pick<AiConfiguration, 'revision' | 'enabled' | 'dailyLimit' | 'routes'>;

export function AiRouting({ propertyId }: { propertyId: string }) {
  const path = aiPath(propertyId);
  const resource = useAiConfiguration(propertyId);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>();
  const [task, setTask] = useState<Task>('staff_help');
  const [providerId, setProviderId] = useState('');
  const [model, setModel] = useState('');
  const data = resource.data;
  const current = draft ?? data;
  const entries = current?.routes[task] ?? [];
  const available = data?.providers.filter((item) => item.models.length) ?? [];
  const provider = available.find((item) => item.id === providerId) ?? available[0];
  const primary = available.find(
    (item) =>
      item.kind === 'openai' && item.enabled && item.hasKey && item.models.includes('gpt-6-luna'),
  );
  const fallback = available.find(
    (item) =>
      item.kind === 'opencode-go' &&
      item.enabled &&
      item.hasKey &&
      item.models.includes('glm-5.3-flash'),
  );
  const models =
    provider?.models.filter(
      (item) => !entries.some((entry) => entry.providerId === provider.id && entry.model === item),
    ) ?? [];
  const selectedModel = models.includes(model) ? model : (models[0] ?? '');
  const save = useMutation({
    mutationFn: (body: Draft) =>
      ownerApi<AiConfiguration>(path + '/routing', {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    onSuccess: (result) => {
      queryClient.setQueryData([path], result);
      setDraft(undefined);
    },
  });

  function change(patch: Partial<Draft>) {
    if (!current) return;
    const { revision, enabled, dailyLimit, routes } = current;
    save.reset();
    setDraft({ revision, enabled, dailyLimit, routes, ...patch });
  }
  function changeRoute(route: RouteEntry[]) {
    if (current) change({ routes: { ...current.routes, [task]: route } });
  }
  function move(from: number, to: number) {
    const route = [...entries];
    const [entry] = route.splice(from, 1);
    if (!entry) return;
    route.splice(to, 0, entry);
    changeRoute(route);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft) save.mutate(draft);
  }

  return (
    <AiPage
      title="Model Routing"
      description="Choose the primary and fallback models for each staff support task."
      icon={Network}
      link={{ href: '/ai/providers', label: 'AI Providers' }}
    >
      {!current || !data ? (
        <AiLoad error={resource.error} retry={() => void resource.refetch()} />
      ) : (
        <form className="ai-form" onSubmit={submit}>
          <fieldset disabled={save.isPending}>
            <section className="ai-card ai-policy">
              <label className="ai-checkbox">
                <input
                  type="checkbox"
                  checked={current.enabled}
                  onChange={(event) => change({ enabled: event.target.checked })}
                />
                Enable AI for staff support
              </label>
              <label>
                Daily model call limit (UTC)
                <input
                  type="number"
                  value={current.dailyLimit || ''}
                  min={1}
                  max={5000}
                  required
                  onChange={(event) => change({ dailyLimit: Number(event.target.value) })}
                />
              </label>
            </section>
            <div className="ai-routing-layout">
              <section className="ai-card ai-task-menu" aria-label="Routing tasks">
                <h2>Tasks</h2>
                {Object.entries(routingTasks).map(([id, info]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={task === id}
                    onClick={() => {
                      setTask(id as Task);
                      setModel('');
                    }}
                  >
                    <span>{info.label}</span>
                    <span className="ai-tag">{current.routes[id as Task].length}</span>
                  </button>
                ))}
              </section>
              <section className="ai-card">
                <header className="ai-card-heading">
                  <div>
                    <h2>{routingTasks[task].label}</h2>
                    <p>{routingTasks[task].detail}</p>
                  </div>
                </header>
                <p className="ai-note">
                  Models run in order. Disabled connections are skipped. Staff get the built-in
                  guide if no model answers.
                </p>
                {primary && fallback && (
                  <div className="ai-note ai-inline">
                    <span>
                      <strong>Suggested pair</strong> · OpenAI GPT-6 Luna, then OpenCode Go GLM-5.3
                      Flash
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        changeRoute([
                          { providerId: primary.id, model: 'gpt-6-luna' },
                          { providerId: fallback.id, model: 'glm-5.3-flash' },
                        ])
                      }
                    >
                      Use suggested pair
                    </button>
                  </div>
                )}
                {entries.length ? (
                  <ol className="ai-route-steps">
                    {entries.map((entry, index) => {
                      const connection = data.providers.find(
                        (item) => item.id === entry.providerId,
                      );
                      return (
                        <li key={entry.providerId + '/' + entry.model}>
                          <span className="ai-route-number" aria-hidden>
                            {index + 1}
                          </span>
                          <div className="ai-provider-info">
                            <strong>{entry.model}</strong>
                            <small>
                              {connection ? connectionLabel(connection) : 'Unavailable connection'}
                            </small>
                          </div>
                          <span className="ai-tag" data-tone={index === 0 ? 'good' : undefined}>
                            {!connection?.enabled ||
                            !connection.hasKey ||
                            !connection.endpointAvailable
                              ? 'Skipped'
                              : index === 0
                                ? 'Primary'
                                : 'Fallback'}
                          </span>
                          <div className="ai-inline ai-route-actions">
                            <button
                              type="button"
                              disabled={index === 0}
                              aria-label={'Move ' + entry.model + ' up'}
                              onClick={() => move(index, index - 1)}
                            >
                              <ArrowUp size={16} aria-hidden />
                            </button>
                            <button
                              type="button"
                              disabled={index === entries.length - 1}
                              aria-label={'Move ' + entry.model + ' down'}
                              onClick={() => move(index, index + 1)}
                            >
                              <ArrowDown size={16} aria-hidden />
                            </button>
                            <button
                              type="button"
                              aria-label={'Remove ' + entry.model}
                              onClick={() => changeRoute(entries.filter((_, i) => i !== index))}
                            >
                              <Trash2 size={16} aria-hidden />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="ai-empty">This task uses the built-in guide.</p>
                )}
                {available.length ? (
                  <div className="ai-add-route">
                    <label>
                      Provider connection
                      <select
                        value={provider?.id ?? ''}
                        onChange={(event) => {
                          setProviderId(event.target.value);
                          setModel('');
                        }}
                      >
                        {available.map((item) => (
                          <option key={item.id} value={item.id}>
                            {connectionLabel(item)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Model
                      <select
                        value={selectedModel}
                        onChange={(event) => setModel(event.target.value)}
                      >
                        {!models.length && <option value="">No unused models</option>}
                        {models.map((item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={!provider || !selectedModel || entries.length >= 6}
                      onClick={() =>
                        provider &&
                        changeRoute([...entries, { providerId: provider.id, model: selectedModel }])
                      }
                    >
                      <Plus size={16} aria-hidden /> Add model
                    </button>
                  </div>
                ) : (
                  <p className="ai-note">
                    Add a provider and at least one model to build this route.
                  </p>
                )}
                {entries.length === 6 && (
                  <p className="ai-note">This route has reached its six-model limit.</p>
                )}
              </section>
            </div>
            <footer className="ai-inline">
              <button type="submit" className="ai-primary" disabled={!draft}>
                <Save size={16} aria-hidden /> Save routing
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
              {save.isSuccess && <span role="status">Routing saved.</span>}
              {save.isError && (
                <p className="ai-notice" role="alert">
                  {save.error.message}
                </p>
              )}
            </footer>
          </fieldset>
        </form>
      )}
    </AiPage>
  );
}
