import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Archive,
  Clock3,
  HardDrive,
  ShieldCheck,
  RefreshCw,
  Lock,
  Unlock,
  Trash2,
  ScanSearch,
} from 'lucide-react';
import { ownerApi } from '../api.js';
import { accessDate, useAccessMutation } from './access-ui.js';
import { useSettingsGuard } from './settings-studio.js';
import './release-retention.css';

type Settings = {
  enabled: boolean;
  daily: boolean;
  postPublish: boolean;
  standard: number;
  legacy: number;
  setup: number;
  grace: number;
  threshold: number;
};
type FileRow = {
  version: string;
  kind: string;
  sha: string;
  bytes: number;
  recoverable: number;
  reasons: string[];
  due?: number;
  title: string;
};
type State = {
  recovered: number;
  revision: number;
  settings: Settings;
  pins: string[];
  requested: string | null;
  checkedAt: string | null;
  fault: string | null;
  snapshot: {
    schedule?: {
      free?: number;
      volume: number;
      archive: boolean;
      history: { day: number; free: number }[];
    };
    rows?: FileRow[];
    usage?: number;
  };
  history: { actor: string; at: string; action: string; details: Record<string, unknown> }[];
};
const size = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : Math.round(n / 1e6) + ' MB');
const total = (items: FileRow[], key: 'bytes' | 'recoverable') =>
  size(items.reduce((sum, r) => sum + r[key], 0));
const names: Record<string, string> = {
  standard: 'Standard',
  legacy: 'Legacy update',
  setup: 'Legacy Auto Setup',
  repair: 'Updater repair',
};
export function ReleaseRetention({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/superadmin/pos-updates/' + propertyId + '/retention';
  const q = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<State>(path),
    refetchInterval: (q) => (q.state.data?.requested ? 5000 : 60000),
  });
  const [edit, setEdit] = useState<{ settings: Settings; revision: number } | null>(null);
  const [tab, choose] = useState('Packages'),
    [filter, filterBy] = useState('All'),
    [search, find] = useState('');
  const [budgets, setBudgets] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('release-budgets') || '{}') || {};
    } catch {
      return {};
    }
  });
  const [note, notify] = useState('');
  const save = useAccessMutation(
    (v: Record<string, unknown>) => ownerApi(path, { method: 'POST', body: JSON.stringify(v) }),
    async () => {
      setEdit(null);
      notify('Request saved. The host checks the queue every minute.');
      await q.refetch();
    },
  );
  useSettingsGuard(!!edit, save.isPending);
  const d = q.data;
  if (!d)
    return q.isPending ? (
      <div role="status">Loading retention policy…</div>
    ) : (
      <p role="alert">
        Only the designated host administrator can manage this archive.{' '}
        <button onClick={() => q.refetch()}>Retry</button>
      </p>
    );
  const disk = d.snapshot.schedule;
  const samples = disk?.history?.slice(-14) ?? [];
  const first = samples[0],
    last = samples.at(-1);
  const loss =
    first && last && last.day > first.day
      ? (first.free - last.free) / (last.day - first.day)
      : undefined;
  const rows = d.snapshot.rows ?? [],
    free = rows.filter((f) => !f.reasons.length),
    scheduled = free.filter((f) => f.due);
  const now = Date.now();
  const next = scheduled.filter((f) => f.due! > now).sort((a, b) => a.due! - b.due!)[0];
  const dueBy = (hours: number) => scheduled.filter((f) => f.due! <= now + hours * 3600000);
  const visible = rows
    .filter(
      (f) =>
        (filter === 'All' ||
          (filter === 'Protected'
            ? !!f.reasons.length
            : filter === 'Scheduled'
              ? !!f.due
              : !f.reasons.length)) &&
        [f.title, f.version, f.sha, ...f.reasons]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        b.version.localeCompare(a.version, 'en', { numeric: true }) || a.kind.localeCompare(b.kind),
    );
  const settings = edit?.settings ?? d.settings;
  const update = (v: Partial<Settings>) =>
    setEdit({ settings: { ...settings, ...v }, revision: edit?.revision ?? d.revision });
  const busy = save.isPending,
    stale = !d.checkedAt || Date.now() - Date.parse(d.checkedAt) > 600000;
  function send(action: string, body: Record<string, unknown> = {}) {
    notify('');
    void save.run({ action, revision: edit?.revision ?? d?.revision, ...body });
  }
  return (
    <div className="ret">
      <div className="ret-top">
        <div>
          <strong>{d.settings.enabled ? 'Automatic retention on' : 'Manual cleanup only'}</strong>
          <small>
            Last scan · {accessDate(d.checkedAt)}{' '}
            {d.snapshot.usage != null && ' · Disk ' + d.snapshot.usage.toFixed(1) + '% used'}
          </small>
        </div>
        <button onClick={() => q.refetch()} aria-label="Refresh">
          <RefreshCw size={16} />
        </button>
        <button disabled={busy || !!edit || !!d.requested} onClick={() => send('preview')}>
          <ScanSearch size={16} />
          Preview cleanup
        </button>
        <button
          className="ret-primary"
          disabled={busy || !!edit || !!d.requested || stale || !!d.fault || !free.length}
          onClick={() => {
            if (
              window.confirm(
                'Recheck all terminal references and start a ' +
                  settings.grace +
                  '-hour grace period for newly eligible packages? Only packages whose grace has ended can be removed.',
              )
            )
              send('run');
          }}
        >
          <Trash2 size={16} />
          Clean now
        </button>
      </div>
      {d.fault && <p role="alert">{d.fault}</p>}
      {stale && (
        <p role="alert">
          Waiting for a current host inventory. Cleanup is unavailable until the scan completes.
        </p>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      {(note || d.requested) && (
        <p role="status">{d.requested ? 'Queued · ' + d.requested : note}</p>
      )}
      <div className="ret-metrics">
        {[
          [HardDrive, 'Published', total(rows, 'bytes'), rows.length + ' packages'],
          [ShieldCheck, 'Protected', rows.length - free.length, 'Includes automatic recovery'],
          [Clock3, 'In grace period', scheduled.length, settings.grace + ' hours before removal'],
          [
            Archive,
            'Recoverable',
            total(free, 'recoverable'),
            free.length + ' eligible · shared copies excluded',
          ],
        ].map(([Icon, label, value, detail]) => {
          const Symbol = Icon as typeof Archive;
          return (
            <section key={String(label)}>
              <span>
                <Symbol size={17} />
                {String(label)}
              </span>
              <b>{String(value)}</b>
              <small>{String(detail)}</small>
            </section>
          );
        })}
      </div>
      <div className="ret-panel">
        {disk?.free != null && (
          <details open>
            <summary>
              Storage and recovery · {size(disk.free)} free of {size(disk.volume)}
            </summary>
            <p>
              {disk.free < 6.5 * 2 ** 30
                ? 'Use a separate build volume · storage below 6.5 GiB'
                : disk.free < 30 * 2 ** 30
                  ? 'Low space · below 30 GiB'
                  : 'Capacity OK'}{' '}
              ·{' '}
              {disk.archive
                ? 'Offsite verification required before retirement'
                : 'Offsite verification disabled'}
            </p>
            <p>
              Reserve target · 30 GiB · {size(Math.max(0, 30 * 2 ** 30 - disk.free))} additional
              space needed
            </p>
            <p>
              {loss === undefined
                ? 'Forecast requires two daily readings'
                : loss <= 0
                  ? 'No net storage growth'
                  : size(loss) +
                    ' used per day · ' +
                    Math.floor(disk.free / loss) +
                    ' days to exhaustion at this rate'}{' '}
              · Scheduled recovery excluded
            </p>
            <section aria-label="Cleanup forecast">
              <h3>Upcoming storage recovery</h3>
              <p>
                {next
                  ? 'Next eligibility · ' + accessDate(new Date(next.due!).toISOString())
                  : 'No future retirements scheduled'}
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Eligible by</th>
                    <th>Files</th>
                    <th>Potential recovery</th>
                    <th>Remaining to reach 30 GiB</th>
                  </tr>
                </thead>
                <tbody>
                  {[0, 6, 24, 48].map((hours) => {
                    const files = dueBy(hours),
                      bytes = files.reduce((n, f) => n + f.recoverable, 0);
                    return (
                      <tr key={hours}>
                        <th>{hours ? hours + ' hours' : 'Now'}</th>
                        <td>{files.length}</td>
                        <td>{size(bytes)}</td>
                        <td>{size(Math.max(0, 30 * 2 ** 30 - disk.free! - bytes))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <small>
                Cumulative estimates assume no new writes. Protection checks run again before
                removal.
              </small>
            </section>
            <table>
              <thead>
                <tr>
                  <th>Edition</th>
                  <th>Stored</th>
                  <th>Scheduled recovery</th>
                  <th>Warning budget (GiB)</th>
                </tr>
              </thead>
              <tbody>
                {['standard', 'legacy', 'setup'].map((k) => {
                  const items = rows.filter((r) => r.kind === k);
                  const b = budgets[k] ?? '10';
                  return (
                    <tr key={k}>
                      <th>{k}</th>
                      <td>
                        {total(items, 'bytes')}{' '}
                        {Number(b) > 0 &&
                        items.reduce((n, r) => n + r.bytes, 0) > Number(b) * 2 ** 30
                          ? '· Over budget'
                          : ''}
                      </td>
                      <td>
                        {total(
                          scheduled.filter((r) => r.kind === k),
                          'recoverable',
                        )}
                      </td>
                      <td>
                        <input
                          aria-label={k + ' budget'}
                          type="number"
                          min="0"
                          step="0.5"
                          value={b}
                          onChange={(e) => {
                            const v = { ...budgets, [k]: e.target.value };
                            setBudgets(v);
                            localStorage.setItem('release-budgets', JSON.stringify(v));
                          }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <small>
              Warnings apply to this browser. Zero disables a warning. Retention rules protect
              active versions.
            </small>
            <details>
              <summary>Daily free space · last 90 samples</summary>
              {disk.history
                .slice()
                .reverse()
                .map((r) => (
                  <div key={r.day}>
                    {new Date(r.day * 86400000).toISOString().slice(0, 10)}{' '}
                    <meter min={0} max={disk.volume} value={r.free} /> {size(r.free)}
                  </div>
                ))}
            </details>
            <details>
              <summary>Archive setup and recovery</summary>
              <p>
                Configure the host archive destination and pinned host key in the storage service.
                Confirm a verified remote copy before retiring releases. For offline recovery mount
                an encrypted volume, run vault.py with the edition, file and quota, then restore
                into a new directory and compare the SHA-256 with the signed release.
              </p>
            </details>
          </details>
        )}
        <div className="ret-tools ret-recovered">
          <strong>{size(d.recovered)} recovered to date</strong>
          <small>
            Only space freed by removing the last copy is counted. See Activity for each run.
          </small>
        </div>
        <div className="ret-tools">
          {['Packages', 'Settings', 'Activity'].map((x) => (
            <button key={x} aria-pressed={tab === x} onClick={() => choose(x)}>
              {x}
            </button>
          ))}
        </div>
        {tab === 'Settings' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (window.confirm('Save this policy and restart pending grace periods?'))
                send('save', { settings });
            }}
          >
            <h3>Automatic checks</h3>
            <div className="ret-grid">
              {(
                [
                  ['enabled', 'Enable automatic cleanup'],
                  ['postPublish', 'After publication'],
                  ['daily', 'Daily inventory and cleanup'],
                ] as const
              ).map(([k, label]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={settings[k]}
                    onChange={(e) => update({ [k]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
            </div>
            <h3>Retention limits</h3>
            <p>
              Keep at least three releases per edition. Legacy Update and Auto Setup stay together
              using the larger limit.
            </p>
            <div className="ret-grid">
              {(['standard', 'legacy', 'setup', 'grace'] as const).map((k) => (
                <label key={k}>
                  {k === 'grace' ? 'Grace period (hours)' : names[k]}
                  <input
                    type="number"
                    required
                    min={k === 'grace' ? 1 : 3}
                    max={k === 'grace' ? 720 : 100}
                    value={settings[k] || ''}
                    onChange={(e) => update({ [k]: +e.target.value })}
                  />
                </label>
              ))}
              <label>
                Emergency disk threshold
                <select
                  value={settings.threshold}
                  onChange={(e) => update({ threshold: +e.target.value })}
                >
                  {[0, 80, 85, 90, 95].map((n) => (
                    <option key={n} value={n}>
                      {n ? n + '%' : 'Disabled'}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p>
              Installed, assigned, rollback and manually protected releases always stay available.
              This includes paused jobs and blocked PCs until decommissioned. Emergency checks
              respect the grace period.
            </p>
            <div className="ret-tools">
              <button type="submit" className="ret-primary" disabled={!edit || busy}>
                Save settings
              </button>
              <button type="button" disabled={!edit || busy} onClick={() => setEdit(null)}>
                Discard changes
              </button>
            </div>
          </form>
        ) : tab === 'Activity' ? (
          <div className="ret-scroll">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Operator</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {d.history.map((h, i) => (
                  <tr key={i}>
                    <td>{accessDate(h.at)}</td>
                    <td>{h.action}</td>
                    <td>{h.actor}</td>
                    <td>
                      <details>
                        <summary>
                          {h.action === 'cleaned'
                            ? size(Number(h.details.bytes)) +
                              ' recovered' +
                              (h.details.freeAfter != null
                                ? ' · ' +
                                  size(Number(h.details.freeBefore)) +
                                  ' → ' +
                                  size(Number(h.details.freeAfter)) +
                                  ' free'
                                : '')
                            : String(h.details.version ?? 'View details')}
                        </summary>
                        <code>{JSON.stringify(h.details)}</code>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!d.history.length && <p>No activity recorded.</p>}
          </div>
        ) : (
          <>
            <div className="ret-tools">
              <input
                type="search"
                aria-label="Search packages"
                placeholder="Search version, terminal or checksum"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
              <select
                aria-label="Package status"
                value={filter}
                onChange={(e) => filterBy(e.target.value)}
              >
                {['All', 'Protected', 'Eligible', 'Scheduled'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <small>{visible.length} results</small>
            </div>
            <div className="ret-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Release</th>
                    <th>Size</th>
                    <th>Protection or removal date</th>
                    <th>Manual hold</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((f) => {
                    const pin = d.pins.includes(f.version);
                    return (
                      <tr key={f.sha}>
                        <td>
                          <strong>
                            {f.version.replace('1.0.0-rc.', 'RC').replace('-legacy', '')}
                          </strong>
                          <small>{names[f.kind]}</small>
                        </td>
                        <td>{size(f.bytes)}</td>
                        <td>
                          {f.reasons.length ? (
                            <>
                              <span className="ret-safe">Protected</span>
                              <small>{f.reasons.join(' · ')}</small>
                            </>
                          ) : (
                            <>
                              <span className="ret-wait">{f.due ? 'Scheduled' : 'Eligible'}</span>
                              <small>
                                {f.due
                                  ? 'Earliest removal · ' +
                                    accessDate(new Date(f.due).toISOString())
                                  : 'Awaiting cleanup'}{' '}
                                · {size(f.recoverable)} recoverable
                              </small>
                            </>
                          )}
                        </td>
                        <td>
                          {f.kind !== 'repair' && (
                            <button
                              disabled={busy || !!edit}
                              onClick={() => {
                                if (
                                  !pin ||
                                  window.confirm(
                                    'Release the manual hold for ' +
                                      f.version +
                                      '? Required versions stay protected.',
                                  )
                                )
                                  send('pin', { version: f.version, protect: !pin });
                              }}
                            >
                              {pin ? <Unlock size={14} /> : <Lock size={14} />}
                              {pin ? 'Unprotect' : 'Protect'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!visible.length && <p>No matching packages.</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
