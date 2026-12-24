import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, CircleGauge, RefreshCw } from 'lucide-react';
import { ownerApi } from '../api.js';
import {
  aiPath,
  AiLoad,
  AiPage,
  connectionLabel,
  providerNames,
  routingTasks,
  useAiConfiguration,
  type Connection,
  type Task,
} from './ai-workspace.js';

const outcomes = {
  healthy: ['Healthy', 'Provider returned a valid help topic.'],
  authentication: ['Access rejected', 'Check the key and the provider account’s access.'],
  rate_limit: ['Rate limited', 'Wait and check the provider’s rate limits.'],
  quota: ['Quota reached', 'Check the provider’s billing credits and quota.'],
  timeout: ['Timed out', 'The provider did not finish within the time limit.'],
  invalid_model: ['Model or request rejected', 'Check the saved model ID and account access.'],
  invalid_response: ['Invalid reply', 'The response could not be matched to a help topic.'],
  unavailable: ['Unavailable', 'The provider could not complete the request.'],
  credential_unavailable: ['Key unavailable', 'Replace the saved key and check again.'],
} as const;
type Outcome = keyof typeof outcomes;
type Event = {
  providerId: string;
  providerName: string;
  model: string;
  task: Task | 'check';
  outcome: Outcome;
  latencyMs: number;
  occurredAt: string;
};
type Metrics = {
  providerId: string;
  last: Event | null;
  calls: number;
  failures: number;
  averageLatency: number | null;
};
type ActivityResult = {
  recent: Event[];
  latest: Metrics[];
  callsToday: number;
  dailyLimit: number;
};

const time = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const stamp = (value: string) => time.format(new Date(value));
const latency = (value: number) =>
  value < 1000 ? value + ' ms' : (value / 1000).toFixed(1) + ' s';

export function AiActivity({ propertyId }: { propertyId: string }) {
  const path = aiPath(propertyId) + '/activity';
  const config = useAiConfiguration(propertyId);
  const [days, setDays] = useState('7');
  const [providerId, setProviderId] = useState('');
  const [source, setSource] = useState('all');
  const filters = new URLSearchParams({ days, source, ...(providerId ? { providerId } : {}) });
  const queryClient = useQueryClient();
  const resource = useQuery({
    queryKey: [path, filters.toString()],
    queryFn: () => ownerApi<ActivityResult>(path + '?' + filters),
    enabled: !!config.data,
    refetchInterval: 30000,
    retry: false,
  });
  const [checking, setChecking] = useState<Connection>();
  const [model, setModel] = useState('');
  const check = useMutation({
    mutationFn: (body: { providerId: string; model: string }) =>
      ownerApi<Event>(path + '/check', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [path] });
    },
  });
  const data = resource.data;
  return (
    <AiPage
      title="Activity & Health"
      description="Review provider calls, response times and connection checks."
      icon={Activity}
      action={
        <button
          type="button"
          disabled={resource.isFetching || !config.data}
          onClick={() => void resource.refetch()}
        >
          <RefreshCw size={16} aria-hidden /> Refresh
        </button>
      }
    >
      {!config.data ? (
        <AiLoad error={config.error} retry={() => void config.refetch()} />
      ) : (
        <>
          <section className="ai-card">
            <header className="ai-card-heading">
              <div>
                <h2>Provider health</h2>
                <p>Status reflects each connection’s most recent recorded call.</p>
              </div>
              {data && (
                <div className="ai-usage" aria-label="Daily model call usage">
                  <CircleGauge size={19} aria-hidden />
                  <span>
                    <strong>
                      {data.callsToday.toLocaleString()} / {data.dailyLimit.toLocaleString()}
                    </strong>{' '}
                    calls today · UTC
                  </span>
                </div>
              )}
            </header>
            {!config.data.providers.length ? (
              <p className="ai-empty">
                No provider connections. <a href="/ai/providers">Add a provider</a> to run a check.
              </p>
            ) : (
              <div className="ai-health-grid">
                {config.data.providers.map((connection) => {
                  const metrics = data?.latest.find((item) => item.providerId === connection.id);
                  const ready =
                    connection.hasKey &&
                    connection.endpointAvailable &&
                    connection.models.length > 0;
                  return (
                    <article key={connection.id}>
                      <header>
                        <div className="ai-provider-info">
                          <h3>{connectionLabel(connection)}</h3>
                          <small>{providerNames[connection.kind]}</small>
                        </div>
                        <HealthBadge outcome={metrics?.last?.outcome} />
                      </header>
                      <small>
                        {connection.enabled ? 'Enabled' : 'Disabled for routing'}
                        {!ready && ' · Setup incomplete'}
                      </small>
                      <dl>
                        <div>
                          <dt>Calls</dt>
                          <dd>{data ? (metrics?.calls ?? 0) : '—'}</dd>
                        </div>
                        <div>
                          <dt>Failures</dt>
                          <dd>{data ? (metrics?.failures ?? 0) : '—'}</dd>
                        </div>
                        <div>
                          <dt>Avg. latency</dt>
                          <dd>
                            {metrics?.averageLatency == null
                              ? '—'
                              : latency(metrics.averageLatency)}
                          </dd>
                        </div>
                      </dl>
                      <footer>
                        <small>
                          {metrics?.last ? stamp(metrics.last.occurredAt) : 'No recorded calls'}
                        </small>
                        <button
                          type="button"
                          disabled={!ready || check.isPending}
                          aria-label={'Check ' + connectionLabel(connection)}
                          onClick={() => {
                            setChecking(connection);
                            setModel(connection.models[0] ?? '');
                            check.reset();
                          }}
                        >
                          Check
                        </button>
                      </footer>
                    </article>
                  );
                })}
              </div>
            )}
            {checking && (
              <form
                className="ai-check-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  check.mutate({ providerId: checking.id, model });
                }}
              >
                <h3>Check {connectionLabel(checking)}</h3>
                <label>
                  Model
                  <select
                    value={model}
                    onChange={(event) => setModel(event.target.value)}
                    disabled={check.isPending}
                  >
                    {checking.models.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="ai-inline">
                  <button type="submit" className="ai-primary" disabled={!model || check.isPending}>
                    {check.isPending ? 'Checking…' : 'Run health check'}
                  </button>
                  <button
                    type="button"
                    disabled={check.isPending}
                    onClick={() => setChecking(undefined)}
                  >
                    Close
                  </button>
                </div>
                {check.data && (
                  <div className="ai-inline" role="status">
                    <HealthBadge outcome={check.data.outcome} />
                    {outcomes[check.data.outcome][1]} · {latency(check.data.latencyMs)}
                  </div>
                )}
                {check.isError && (
                  <p className="ai-notice" role="alert">
                    {check.error.message}
                  </p>
                )}
              </form>
            )}
          </section>
          <section className="ai-card">
            <header className="ai-card-heading">
              <div>
                <h2>Recent activity</h2>
                <p>Up to 100 model attempts and connection checks.</p>
              </div>
            </header>
            <div className="ai-activity-filters">
              <label>
                Time window
                <select value={days} onChange={(event) => setDays(event.target.value)}>
                  <option value="1">Last 24 hours</option>
                  <option value="7">Last 7 days</option>
                  <option value="30">Last 30 days</option>
                </select>
              </label>
              <label>
                Provider connection
                <select value={providerId} onChange={(event) => setProviderId(event.target.value)}>
                  <option value="">All providers</option>
                  {config.data.providers.map((item) => (
                    <option key={item.id} value={item.id}>
                      {connectionLabel(item)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Source
                <select value={source} onChange={(event) => setSource(event.target.value)}>
                  <option value="all">All activity</option>
                  <option value="staff">Staff support</option>
                  <option value="check">Health checks</option>
                </select>
              </label>
            </div>
            {!data ? (
              <AiLoad error={resource.error} retry={() => void resource.refetch()} />
            ) : !data.recent.length ? (
              <p className="ai-empty">No activity matches these filters.</p>
            ) : (
              <div
                className="ai-table-scroll"
                tabIndex={0}
                role="region"
                aria-label="Recent provider activity"
              >
                <table className="ai-activity-table">
                  <thead>
                    <tr>
                      {['Time', 'Provider / model', 'Task', 'Result', 'Latency'].map((label) => (
                        <th key={label} scope="col">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((item, index) => (
                      <tr key={item.occurredAt + ':' + item.providerId + ':' + index}>
                        <td>
                          <time dateTime={item.occurredAt}>{stamp(item.occurredAt)}</time>
                        </td>
                        <td>
                          <strong>{item.providerName}</strong>
                          <small>{item.model}</small>
                        </td>
                        <td>
                          {item.task === 'check' ? 'Health check' : routingTasks[item.task].label}
                        </td>
                        <td>
                          <HealthBadge outcome={item.outcome} />
                          <small>{outcomes[item.outcome][1]}</small>
                        </td>
                        <td>{latency(item.latencyMs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </AiPage>
  );
}

function HealthBadge({ outcome }: { outcome?: Outcome }) {
  return (
    <span
      className="ai-tag"
      data-tone={outcome === 'healthy' ? 'good' : outcome ? 'warn' : undefined}
    >
      <i aria-hidden />
      {outcome ? outcomes[outcome][0] : 'Not checked'}
    </span>
  );
}
