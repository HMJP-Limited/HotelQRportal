import { forecast } from './forecast';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Activity,
  Clock3,
  Cpu,
  Database,
  HardDrive,
  MemoryStick,
  Network,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ownerApi } from '../api.js';
import { StudioPage, useSettingsGuard } from './settings-studio.js';
import './resources.css';

type Schedule = {
  enabled: boolean;
  time: string;
  frequency: 'daily' | 'weekly';
  weekday: number;
  days: number;
  buildDays: number;
  builds: boolean;
  duplicates: boolean;
  staging: boolean;
  development: boolean;
  minimum: number;
  rollbackVersions: number;
  workspaceBudget: number;
  targetGiB: number;
  emergency90: boolean;
  emergency95: boolean;
  postBuild: boolean;
  testing: boolean;
  idleMinutes: number;
};
type Report = {
  recovery?: { connected: boolean; waiting: number; verified: number };
  inventory?: {
    at: number;
    duplicates: string[][];
    rows: {
      guards?: string[];
      idle?: number;
      classification?: string;
      token?: string;
      name: string;
      bytes: number;
      dependencies: number;
      shared: number;
      held: boolean;
      errors: number;
    }[];
  } | null;
  revision: number;
  settings: Schedule;
  next: number | null;
  retryAt?: number | null;
  deferredCount?: number;
  level: number;
  since: number;
  pending: number | null;
  scanning: boolean;
  worker?: {
    status: 'checking' | 'ready' | 'busy' | 'unavailable' | 'off';
    at: number | null;
  };
  archive: {
    at: number;
    files: number;
    bytes: number;
    total_bytes: number;
    total_files: number;
  } | null;
  thresholds: number[];
  emergencyAfter: Record<string, number>;
  metrics: {
    at: number;
    disk: {
      percent: number;
      total: number;
      free: number;
      inodes: number;
      scratch?: number;
      audit?: {
        at: number;
        pending: { files: number; bytes: number };
        review: number;
        protected: number;
        layers: number;
        images?: { app: string; size: number; delta: number | null }[];
        retired?: number;
      };
    };
    cpu: number;
    cores: number;
    load: number;
    ram: number;
    available: number;
    swap: number;
    swapFree: number;
    inbound: number;
    outbound: number;
    uptime: number;
  };
  preview: { name: string; files: number; bytes: number; skipped: number }[];
  history: {
    at: number;
    kind: string;
    message: string;
    freed?: number;
    categories?: Report['preview'];
    skipped?: number;
    percent?: number;
  }[];
  samples: { at: number; percent: number; free?: number; compacted?: number | null }[];
};
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
function size(bytes: number) {
  const scale = bytes >= 1e9 ? 3 : bytes >= 1e6 ? 2 : bytes >= 1e3 ? 1 : 0;
  return (
    (bytes / 1000 ** scale).toLocaleString('en-GB', { maximumFractionDigits: 2 }) +
    ' ' +
    ['B', 'KB', 'MB', 'GB'][scale]
  );
}
const stamp = (time: number) =>
  new Date(time * 1000).toLocaleString('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const pct = (n: number) => n.toFixed(1) + '%';
const endpoint = (id: string) => '/api/v1/superadmin/resources/' + id;
function useResources(id: string, page: boolean) {
  const path = endpoint(id);
  return useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<Report>(path),
    retry: false,
    staleTime: 12000,
    refetchInterval: (q) =>
      q.state.data?.pending || q.state.data?.scanning ? 4000 : page ? 20000 : 60000,
  });
}

export function ResourceAlert({ propertyId, open }: { propertyId: string; open: () => void }) {
  const { data, isError } = useResources(propertyId, false);
  const offline = data?.worker?.status === 'unavailable';
  if (!data || (!data.level && !offline) || isError) return null;
  return (
    <div className="host-alert" role="status" data-level={offline ? 95 : data.level}>
      <AlertTriangle size={17} aria-hidden="true" />
      <strong>
        {offline ? 'Build cleanup unavailable' : 'Disk usage ' + pct(data.metrics.disk.percent)}
      </strong>
      <span>
        {size(data.metrics.disk.free)} free {data.level > 0 && '· ' + data.level + '% threshold'}
      </span>
      <button type="button" onClick={open}>
        View server resources →
      </button>
    </div>
  );
}

export function Resources({ propertyId }: { propertyId: string }) {
  const path = endpoint(propertyId),
    q = useResources(propertyId, true),
    cache = useQueryClient();
  const [draft, setDraft] = useState<{ s: Schedule; rev: number }>();
  const [sending, send] = useState(false),
    [error, fail] = useState(''),
    [notice, show] = useState('');
  const [selected, pick] = useState<string[]>([]);
  const [all, expand] = useState(false);
  const d = q.data;
  const dirty = !!draft && JSON.stringify(draft.s) !== JSON.stringify(d?.settings);
  useSettingsGuard(dirty, sending);
  if (!d)
    return q.isPending ? (
      <div className="sw-page">
        <div role="status" className="sw-loading" aria-label="Loading server resources" />
      </div>
    ) : (
      <p role="alert">
        Server monitoring is unavailable for this property.{' '}
        <button onClick={() => q.refetch()}>Retry</button>
      </p>
    );
  const m = d.metrics,
    disk = m.disk,
    s = draft?.s ?? d.settings;
  const stale = q.isError || Date.now() / 1000 - m.at > 120;
  const changed = !!draft && draft.rev !== d.revision;
  const busy = sending || !!d.pending || stale;
  const bulk =
    d.inventory?.rows.filter(
      (x) => x.classification === 'Closed' && x.token && selected.includes(x.token),
    ) ?? [];
  const total = d.preview.reduce((sum, c) => sum + c.bytes, 0);
  const count = d.preview.reduce((sum, c) => sum + c.files, 0);
  const worker = d.worker?.status;
  const incomplete = d.preview.some((row) => row.skipped > 0);
  const archive = d.archive;
  const archiveLate = !archive || m.at - archive.at > 25 * 60;
  const update = (patch: Partial<Schedule>) => {
    setDraft({ s: { ...s, ...patch }, rev: draft?.rev ?? d.revision });
    show('');
    fail('');
  };
  async function submit(action: 'save' | 'run' | 'retire', workspace?: string, token?: string) {
    if (!d || busy || changed) return;
    if (
      action === 'run' &&
      (dirty ||
        !window.confirm(
          'Clean eligible temporary files and consolidate selected duplicates now? This skips the disk threshold and uses both saved retention periods.',
        ))
    )
      return;
    send(true);
    show('');
    fail('');
    try {
      await cache.cancelQueries({ queryKey: [path] });
      const result = await ownerApi<Report>(path, {
        method: 'POST',
        body: JSON.stringify({
          action,
          revision: d.revision,
          ...(action === 'retire'
            ? {
                workspace,
                token,
                confirm: true,
                ...(!workspace
                  ? { batch: bulk.map((x) => ({ workspace: x.name, token: x.token })) }
                  : {}),
              }
            : action === 'run'
              ? { confirm: true }
              : { settings: s }),
        }),
      });
      cache.setQueryData([path], result);
      pick([]);
      setDraft(undefined);
      show(
        action === 'save'
          ? 'Cleanup settings saved.'
          : 'Cleanup requested. See activity below for the result.',
      );
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Request failed. Refresh to check the latest state.');
    } finally {
      send(false);
    }
  }
  const stats = [
    {
      icon: Cpu,
      label: 'CPU',
      value: pct(m.cpu),
      hint: m.cores + ' cores · ' + m.load.toFixed(2) + ' load (1 min)',
    },
    {
      icon: MemoryStick,
      label: 'Memory',
      value: pct((1 - m.available / m.ram) * 100),
      hint: size(m.available) + ' available of ' + size(m.ram),
    },
    {
      icon: Database,
      label: 'Swap',
      value: m.swap ? pct((1 - m.swapFree / m.swap) * 100) : 'Off',
      hint: size(m.swap - m.swapFree) + ' used of ' + size(m.swap),
    },
    {
      icon: Network,
      label: 'Network',
      value: size(m.inbound) + '/s',
      hint: 'Incoming · ' + size(m.outbound) + '/s outgoing',
    },
  ];
  return (
    <StudioPage
      eyebrow="Software & Devices"
      title="Server Resources"
      description="Monitor this server and manage automatic disk cleanup. Times are shown in Africa/Lagos."
      className="sw-page"
    >
      <div className="host-panel">
        <div className="sw-line">
          <span role="status">
            Last sample {stamp(m.at)} · Uptime {Math.floor(m.uptime / 86400)}d{' '}
            {Math.floor((m.uptime % 86400) / 3600)}h
          </span>
          <button disabled={q.isFetching || sending} onClick={() => q.refetch()}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
        {stale && (
          <p role="alert">The monitor has stopped reporting. These readings may be outdated.</p>
        )}
        <section className="sw-box host-disk" data-level={d.level}>
          <div className="sw-line">
            <h2>
              <HardDrive size={19} /> Disk usage
            </h2>
            <strong className="host-level">
              {d.level
                ? ({ 80: 'Warning', 90: 'High', 95: 'Critical' } as Record<number, string>)[
                    d.level
                  ] +
                  ' since ' +
                  stamp(d.since)
                : 'Normal'}
            </strong>
          </div>
          <div className="host-size">
            <strong>{pct(disk.percent)}</strong>
            <span>
              {size(disk.total - disk.free)} used of {size(disk.total)} ·{' '}
              <b>{size(disk.free)} free</b>
            </span>
          </div>
          <div
            className="host-meter"
            role="meter"
            aria-label="Disk usage"
            aria-valuenow={Number(disk.percent.toFixed(2))}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ width: pct(disk.percent) }} />
            {d.thresholds.map((n) => (
              <i key={n} style={{ left: n + '%' }} />
            ))}
          </div>
          <div className="sw-line">
            <span>File entries used {pct(disk.inodes)}</span>
            <span>Alerts in QR Admin at 80% · 90% · 95%</span>
          </div>
          <h3>Release capacity</h3>
          <p>
            Space needed for another build ·{' '}
            {size(Math.max(0, 6.5 * 2 ** 30 - Math.min(disk.free, disk.scratch ?? disk.free)))} ·
            Free after eligible retirements (estimate) ·{' '}
            {size(Math.min(disk.total, disk.free + (disk.audit?.pending.bytes ?? 0)))}
          </p>
          <p>
            Packaging reserve ·{' '}
            {disk.free < 40 * 2 ** 30 || (disk.scratch ?? Infinity) < 6.5 * 2 ** 30
              ? 'Below minimum'
              : 'Check build volume before packaging'}{' '}
            · 6.5 GiB minimum · 40 GiB host minimum · {d.settings.targetGiB ?? 80} GiB target
          </p>
          {disk.scratch !== undefined && <p>Temporary storage · {size(disk.scratch)} free</p>}
          {disk.audit && (
            <>
              <p>
                Retention queue · {disk.audit.pending.files} files ·{' '}
                {size(disk.audit.pending.bytes)} pending final checks
              </p>
              <p>
                Containers · {disk.audit.protected} referenced images · {disk.audit.layers} shared
                or active layers · {disk.audit.review} other images for manual review
              </p>
              <small>
                {disk.audit.images?.map((x) => (
                  <span key={x.app}>
                    {x.app.toUpperCase()} image · {size(x.size)}{' '}
                    {x.delta === null
                      ? 'baseline'
                      : (x.delta < 0 ? '−' : '+') + size(Math.abs(x.delta))}{' '}
                    <br />
                  </span>
                ))}
                Restored and retired workspaces · {size(disk.audit.retired ?? 0)} reclaimed <br />
                Inventory at {stamp(disk.audit.at)} · Keep rollback images and shared layers.
              </small>
            </>
          )}
          <p role={disk.percent >= 85 ? 'alert' : 'status'}>
            {disk.percent >= 90
              ? 'Emergency · check verified cleanup and protect recovery files'
              : disk.percent >= 85
                ? 'Escalate to management and pause nonessential builds'
                : disk.percent >= 80
                  ? 'Accelerate archival of completed builds'
                  : disk.percent >= 75
                    ? 'Review preventive cleanup'
                    : 'Routine monitoring'}
          </p>
          <p>
            Last 24 hours ·{' '}
            {size(
              d.history
                .filter((h) => h.at >= m.at - 86400)
                .reduce((sum, h) => sum + (h.freed || 0), 0),
            )}{' '}
            reclaimed in recorded cleanup jobs · {size(total)} in current preview
          </p>
          {d.retryAt && (
            <p role="alert">
              Scheduled cleanup blocked {d.deferredCount} times. Next retry {stamp(d.retryAt)}.{' '}
              {(d.deferredCount ?? 0) >= 3 ? 'Check the build queue and release lock.' : ''}
            </p>
          )}
          <p role="status">{forecast(d.samples, disk.free, disk.total)}</p>
          {d.recovery && (
            <p>
              Independent image restore ·{' '}
              {d.recovery.connected ? 'Worker installed' : 'Worker required on a separate host'} ·{' '}
              {d.recovery.waiting} awaiting verification · {d.recovery.verified} verified within 24
              hours
            </p>
          )}
          <details>
            <summary>Release storage and duplicate dependencies</summary>
            {d.inventory ? (
              <>
                <p>
                  {stamp(d.inventory.at)} · {d.inventory.rows.length} workspaces ·{' '}
                  {d.inventory.duplicates.length} matching lockfile groups. Shared hard links
                  counted once. Budget per workspace {d.settings.workspaceBudget} GiB.
                </p>
                <div style={{ overflow: 'auto', maxHeight: 400 }}>
                  <table>
                    <thead>
                      <tr>
                        {['Workspace', 'Disk', 'Dependencies', 'Shared links', 'Review'].map(
                          (x) => (
                            <th key={x}>{x}</th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {d.inventory.rows.map((x) => (
                        <tr key={x.name}>
                          <td>
                            {x.classification === 'Closed' && x.token && (
                              <input
                                type="checkbox"
                                aria-label={'Select ' + x.name}
                                checked={selected.includes(x.token)}
                                onChange={(e) =>
                                  pick(
                                    e.target.checked
                                      ? [...selected, x.token!]
                                      : selected.filter((t) => t !== x.token),
                                  )
                                }
                              />
                            )}
                            {x.name}
                          </td>
                          <td>{size(x.bytes)}</td>
                          <td>{size(x.dependencies)}</td>
                          <td>{size(x.shared)}</td>
                          <td>
                            {x.held
                              ? 'Hold'
                              : x.errors
                                ? 'Incomplete'
                                : x.bytes > d.settings.workspaceBudget * 2 ** 30
                                  ? 'Over budget'
                                  : 'Within budget'}{' '}
                            · {x.classification} · {x.idle} days idle{' '}
                            <small>{x.guards?.join(' · ')}</small>{' '}
                            {x.classification === 'Closed' && (
                              <button
                                type="button"
                                disabled={busy || dirty}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      'Archive ' +
                                        x.name +
                                        ' and remove its local copy after restoration checks?',
                                    )
                                  )
                                    void submit('retire', x.name, x.token);
                                }}
                              >
                                Approve retirement
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button
                  type="button"
                  disabled={busy || dirty || !bulk.length || bulk.length > 25}
                  onClick={() => {
                    if (
                      confirm(
                        'Archive and retire after verification? ' +
                          bulk.map((x) => x.name).join(', '),
                      )
                    )
                      void submit('retire');
                  }}
                >
                  Approve selected ({bulk.length}/25) ·{' '}
                  {size(bulk.reduce((n, x) => n + x.bytes, 0))}
                </button>
                <p>
                  Protected workspaces ·{' '}
                  {size(
                    d.inventory.rows
                      .filter((x) => x.classification === 'Protected')
                      .reduce((n, x) => n + x.bytes, 0),
                  )}
                  . Dependencies · {size(d.inventory.rows.reduce((n, x) => n + x.dependencies, 0))}.
                  Review the listed guards before moving a dependency.
                </p>
                <p>
                  Matching lockfiles indicate consolidation candidates. Shared files are counted
                  once. Review native modules and runtime versions before reuse.
                </p>
                {d.inventory.duplicates.map((group, i) => (
                  <details key={i}>
                    <summary>Matching dependencies · {group.length} workspaces</summary>
                    {group.join(', ')}
                  </details>
                ))}
              </>
            ) : (
              <p>Waiting for the first nightly inventory.</p>
            )}
          </details>
          <p>
            Target shortfall ·{' '}
            {size(Math.max(0, (d.settings.targetGiB ?? 80) * 2 ** 30 - disk.free))}
          </p>
          <table>
            <thead>
              <tr>
                <th>Period ending</th>
                <th>Available</th>
                <th>Net change</th>
                <th>Archive savings</th>
              </tr>
            </thead>
            <tbody>
              {d.samples
                .filter((_, i) => i > 0 && (i % 24 === 0 || i === d.samples.length - 1))
                .map((x) => {
                  const prev = d.samples[Math.max(0, d.samples.indexOf(x) - 24)]!;
                  const delta = x.free != null && prev.free != null ? x.free - prev.free : null;
                  return (
                    <tr key={x.at}>
                      <td>{stamp(x.at)}</td>
                      <td>{x.free == null ? '—' : size(x.free)}</td>
                      <td>
                        {delta == null ? '—' : (delta < 0 ? '−' : '+') + size(Math.abs(delta))}
                      </td>
                      <td>
                        {x.compacted != null &&
                        prev.compacted != null &&
                        x.compacted >= prev.compacted
                          ? size(x.compacted - prev.compacted)
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {d.samples.length > 1 && (
            <div className="host-samples">
              <small>Hourly samples · last {d.samples.length} readings</small>
              <div>
                {d.samples.slice(-24).map((x) => (
                  <span
                    key={x.at}
                    title={stamp(x.at) + ' · ' + pct(x.percent)}
                    style={{ height: pct(x.percent) }}
                  />
                ))}
              </div>
            </div>
          )}
        </section>
        <div className="host-stats">
          {stats.map(({ icon: Icon, label, value, hint }) => (
            <section className="sw-box" key={label}>
              <h3>
                <Icon size={16} /> {label}
              </h3>
              <strong>{value}</strong>
              <small>{hint}</small>
            </section>
          ))}
        </div>
        <div className="host-columns">
          <form
            className="sw-box"
            onSubmit={(e) => {
              e.preventDefault();
              void submit('save');
            }}
          >
            <h2>
              <ShieldCheck size={18} /> Emergency cleanup
            </h2>
            <small>
              Disk usage is checked every 15 seconds. At 80% you receive a warning. Higher
              thresholds can run cleanup even when the schedule is off. Saved retention periods
              still apply.
            </small>
            <div className="host-choices">
              {([90, 95] as const).map((level) => {
                const key = level === 90 ? 'emergency90' : 'emergency95';
                const after = d.emergencyAfter?.[level];
                return (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={s[key]}
                      disabled={busy}
                      onChange={(e) => update({ [key]: e.target.checked })}
                    />
                    <span>
                      <strong>Clean at {level}%</strong>
                      <small>
                        {level === 90
                          ? 'Repeat every six hours while usage stays high.'
                          : 'Run even after a recent 90% cleanup. Repeat hourly while critical.'}
                        {s[key] && after && after > m.at
                          ? ' Next eligible ' + stamp(after) + '.'
                          : ''}
                      </small>
                    </span>
                  </label>
                );
              })}
            </div>
            <h2>
              <Activity size={18} /> Post-build cleanup
            </h2>
            <label className="host-toggle">
              <input
                type="checkbox"
                checked={s.postBuild}
                disabled={busy}
                onChange={(e) => update({ postBuild: e.target.checked })}
              />
              Clean up after builds and tests
            </label>
            <div className="host-fields">
              <label>
                Idle time (minutes)
                <input
                  type="number"
                  disabled={busy || !s.postBuild}
                  min={30}
                  max={1440}
                  required
                  value={s.idleMinutes || ''}
                  onChange={(e) => update({ idleMinutes: Number(e.target.value) })}
                />
              </label>
            </div>
            <small>
              Every five minutes, check the selected caches, verified installer copies and test
              environments for files unused for this long. Active builds and deployments defer
              cleanup. This runs at any disk usage and uses the idle time instead of the build
              retention period.
            </small>
            {s.postBuild && !s.development && !s.testing && !s.staging && (
              <small role="alert">
                Select development caches, verified installer copies or test environments below.
              </small>
            )}
            <h2>
              <Clock3 size={18} /> Cleanup schedule
            </h2>
            <label className="host-toggle">
              <input
                type="checkbox"
                checked={s.enabled}
                disabled={busy}
                onChange={(e) => update({ enabled: e.target.checked })}
              />{' '}
              Enable scheduled cleanup
            </label>
            <div className="host-fields">
              <label>
                Repeat
                <select
                  disabled={busy || !s.enabled}
                  value={s.frequency}
                  onChange={(e) => update({ frequency: e.target.value as Schedule['frequency'] })}
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                </select>
              </label>
              <label>
                Time in Lagos
                <input
                  type="time"
                  required
                  value={s.time}
                  disabled={busy || !s.enabled}
                  onChange={(e) => update({ time: e.target.value })}
                />
              </label>
              {s.frequency === 'weekly' && (
                <label>
                  Day of week
                  <select
                    disabled={busy || !s.enabled}
                    value={s.weekday}
                    onChange={(e) => update({ weekday: Number(e.target.value) })}
                  >
                    {weekdays.map((day, i) => (
                      <option key={day} value={i}>
                        {day}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Rollback versions per image (3–30)
                <input
                  type="number"
                  min={3}
                  max={30}
                  disabled={busy}
                  value={s.rollbackVersions ?? 3}
                  onChange={(e) => update({ rollbackVersions: Number(e.target.value) })}
                />
              </label>
              <label>
                Workspace budget in GiB
                <input
                  type="number"
                  min={1}
                  max={100}
                  disabled={busy}
                  value={s.workspaceBudget ?? 4}
                  onChange={(e) => update({ workspaceBudget: Number(e.target.value) })}
                />
              </label>
              <label>
                Free space target (GiB)
                <input
                  type="number"
                  min={40}
                  max={512}
                  disabled={busy}
                  value={s.targetGiB ?? 80}
                  onChange={(e) => update({ targetGiB: Number(e.target.value) })}
                />
                <small>Scheduled cleanup runs below this target or at the usage threshold.</small>
              </label>
              <label>
                Minimum disk usage
                <select
                  disabled={busy || !s.enabled}
                  value={s.minimum}
                  onChange={(e) => update({ minimum: Number(e.target.value) })}
                >
                  {[0, ...d.thresholds].map((n) => (
                    <option key={n} value={n}>
                      {n ? n + '%' : 'Any usage'}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Keep unused files (days)
                <input
                  type="number"
                  disabled={busy}
                  required
                  min={7}
                  max={180}
                  aria-description="Package downloads, registry metadata and logs"
                  value={s.days || ''}
                  onChange={(e) => update({ days: Number(e.target.value) })}
                />
              </label>
              <label>
                Keep build files (days)
                <input
                  type="number"
                  disabled={busy}
                  min={1}
                  max={180}
                  required
                  value={s.buildDays || ''}
                  onChange={(e) => update({ buildDays: Number(e.target.value) })}
                />
              </label>
            </div>
            <small>
              The first retention period covers package downloads, registry metadata and logs. Build
              retention applies to the options below.
            </small>
            <div className="host-choices">
              {(
                [
                  [
                    'builds',
                    'Temporary builds',
                    'Remove generated Android and web build caches in dated, numbered and nested release folders.',
                  ],
                  [
                    'duplicates',
                    'Duplicate web staging files',
                    'Store matching copies of identical web assets once. Both staging paths remain available.',
                  ],
                  [
                    'staging',
                    'Verified installer copies',
                    'Remove redundant POS build copies after publication and SHA-256 verification. Keep the two newest verified versions and all published downloads.',
                  ],
                  [
                    'development',
                    'Development caches',
                    'Clear Node.js, Metro, Playwright and Turborepo cache entries.',
                  ],
                  [
                    'testing',
                    'Temporary test environments',
                    'Clear disposable pilot emulator disks, temporary Android 35 test images, extracted POS test files and test catalogue caches. Test images may need downloading again.',
                  ],
                ] as const
              ).map(([field, label, help]) => (
                <label key={field}>
                  <input
                    type="checkbox"
                    checked={s[field]}
                    disabled={busy}
                    onChange={(e) => update({ [field]: e.target.checked })}
                  />
                  <span>
                    <strong>{label}</strong>
                    <small>{help}</small>
                  </span>
                </label>
              ))}
            </div>
            <small>
              {d.next ? 'Next scheduled check · ' + stamp(d.next) : 'Scheduled cleanup is off.'}
            </small>
            {changed && (
              <p role="alert">
                Settings changed in another session. Discard your draft to load the latest settings.
              </p>
            )}
            <div className="host-actions">
              <button
                type="button"
                disabled={!draft || sending}
                onClick={() => setDraft(undefined)}
              >
                Discard
              </button>
              <button
                className="host-primary"
                disabled={
                  busy ||
                  !dirty ||
                  changed ||
                  (s.postBuild && !s.development && !s.testing && !s.staging)
                }
              >
                Save cleanup settings
              </button>
            </div>
          </form>
          <section className="sw-box">
            <h2>
              <ShieldCheck size={18} /> Safe cleanup
            </h2>
            <div className="host-archive" role={worker === 'unavailable' ? 'alert' : 'status'}>
              <strong className={worker === 'unavailable' ? 'host-late' : ''}>
                {worker === 'unavailable'
                  ? 'Build cleanup unavailable'
                  : worker === 'busy'
                    ? 'Build or deployment in progress'
                    : worker === 'off'
                      ? 'Build cleanup off'
                      : worker === 'ready'
                        ? 'Build cleanup connected'
                        : 'Checking build cleanup…'}
              </strong>
              {d.worker?.at && worker !== 'off' && <small>Last check · {stamp(d.worker.at)}</small>}
              {worker === 'unavailable' && (
                <small>
                  Check the host maintenance socket. Package and log cleanup can still run.
                </small>
              )}
              {incomplete && (
                <small>Partial estimate. Skipped files are excluded from the total.</small>
              )}
            </div>
            <div className="host-size">
              <strong>{size(total)}</strong>
              <span>eligible · {count} files</span>
            </div>
            <small>
              {d.scanning
                ? 'Updating estimate…'
                : 'Estimate for manual, scheduled and emergency runs. Post-build cleanup has a separate idle time.'}
            </small>
            <div>
              {d.preview.map((c) => (
                <div className="host-row" key={c.name}>
                  <span>{c.name}</span>
                  <b>
                    {c.files} files · {size(c.bytes)}
                    {c.skipped > 0 && ' · Incomplete'}
                  </b>
                </div>
              ))}
            </div>
            <small>
              Published updates and rollback packages stay read-only. Orders, backups, signing keys
              and live applications are excluded.
            </small>
            <button
              type="button"
              disabled={busy || d.scanning || dirty || changed || !count}
              onClick={() => submit('run')}
            >
              {d.pending
                ? 'Cleaning…'
                : d.scanning
                  ? 'Scanning…'
                  : count
                    ? 'Clean now'
                    : incomplete || worker === 'unavailable'
                      ? 'Estimate incomplete'
                      : 'No eligible files'}
            </button>
            <div className="host-archive">
              <h3>
                <Database size={16} />
                Database recovery archives
              </h3>
              <strong className={archiveLate ? 'host-late' : undefined}>
                {!archive
                  ? 'Awaiting first report'
                  : archiveLate
                    ? 'Check overdue'
                    : 'Running every 10 minutes'}
              </strong>
              {archive && (
                <>
                  <div className="host-row">
                    <span>Space recovered to date</span>
                    <b>{size(archive.total_bytes)}</b>
                  </div>
                  <div className="host-row">
                    <span>Last check · {stamp(archive.at)}</span>
                    <b>
                      {archive.files} files · {size(archive.bytes)}
                    </b>
                  </div>
                </>
              )}
              <small>
                Separate from scheduled cleanup. Completed archives are checked byte for byte before
                empty space is reclaimed. All recovery segments are retained.
              </small>
            </div>
          </section>
        </div>
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        <section className="sw-box">
          <h2>
            <Activity size={18} /> Alerts & cleanup activity
          </h2>
          <div>
            {d.history.slice(0, all ? 100 : 6).map((x, i) => (
              <div className="host-row" key={i}>
                <div>
                  <strong>{x.message}</strong>
                  {x.percent != null && ' · ' + pct(x.percent)}
                  {x.freed != null && ' · ' + size(x.freed) + ' released'}
                  {x.categories
                    ?.filter((c) => c.files > 0 || c.skipped > 0)
                    .map((c) => (
                      <small key={c.name} className="host-category">
                        {c.name} · {c.files} files · {size(c.bytes)}
                        {c.skipped ? ' · ' + c.skipped + ' skipped' : ''}
                      </small>
                    ))}
                  {!!x.skipped && ' · ' + x.skipped + ' skipped'}
                </div>
                <small>{stamp(x.at)}</small>
              </div>
            ))}
            {!d.history.length && <p>No events recorded yet.</p>}
          </div>
          {d.history.length > 6 && (
            <button onClick={() => expand(!all)}>
              {all ? 'Show recent events' : 'Show all events'}
            </button>
          )}
        </section>
      </div>
    </StudioPage>
  );
}
