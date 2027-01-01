import { incidents } from './recovery364';
import { useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Database,
  KeyRound,
  Cloud,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  CalendarClock,
} from 'lucide-react';
import { ownerApi } from '../api.js';
import { useSettingsGuard } from './settings-studio.js';
import './backup-settings.css';

const names: Record<string, string> = {
  local: 'Local only',
  hetzner: 'Hetzner Storage Box',
  'hetzner-object': 'Hetzner Object Storage',
  onedrive: 'Microsoft OneDrive',
  'google-drive': 'Google Drive',
  dropbox: 'Dropbox',
  sftp: 'SFTP',
  ftp: 'FTP over TLS',
};
const labels: Record<string, string> = {
  run: 'Manual backup',
  scheduled: 'Scheduled backup',
  activate: 'Change destination',
  save: 'Save settings',
  schedule: 'Change schedule',
  test: 'Connection test',
  remove: 'Remove settings',
};
type Config = Record<string, string>;
type Plan = { frequency: string; day: number; time: string; enabled: boolean };
type Job = { action: string; provider: string; actor: string; started: string };
type Entry = { config: Config; tested: string | null };
type DbPlan = Plan & { retention: number; weeks?: number; months?: number };
type Copy = { at: string; name: string; sha256: string; bytes: number; key: string };
type DbStatus = {
  rehearsal?: { at: string; passed: boolean; seconds?: number; snapshot?: string } | null;
  plan: DbPlan;
  revision: number;
  next: string | null;
  retry: { at: string } | null;
  job: { started?: string; kind: string } | null;
  ready: boolean;
  escrow: { at: string; key: string } | null;
  key: string | null;
  restore: { key: string; at: string; tables: number } | null;
  count: number;
  removed: number;
  latest: Copy | null;
  history: ({
    event: string;
    at: string;
    ok?: boolean;
    actor: string;
    plan?: DbPlan;
  } & Partial<Copy>)[];
};
type State = {
  database?: DbStatus;
  replica?: string;
  mirrorVerified?: boolean;
  providers: Record<string, Entry>;
  active: string;
  busy: Job | null;
  revision: number;
  schedule: Plan;
  next: string | null;
  zone: string;
  history: (Job & { at: string; ok: boolean; message: string; digest?: string })[];
};
type Submit = (body: Record<string, unknown>) => Promise<boolean>;
const oauth: Record<string, string> = {
  'google-drive': 'drive',
  onedrive: 'onedrive',
  dropbox: 'dropbox',
};
const defaults: Config = {
  folder: 'HotelQR/Signing',
  region: 'fsn1',
  type: 'personal',
  tls: 'explicit',
};
const stamp = (date: string | null) =>
  date
    ? new Date(date).toLocaleString('en-GB', {
        timeZone: 'Africa/Lagos',
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '—';

function Connection({
  name,
  entry,
  submit,
  blocked,
  active,
}: {
  name: string;
  entry?: Entry;
  submit: Submit;
  blocked: boolean;
  active: boolean;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [dirty, edit] = useState(false);
  const saved = entry?.config || {};
  const local = name === 'local',
    ssh = name === 'sftp' || name === 'hetzner',
    object = name === 'hetzner-object';
  useSettingsGuard(dirty, false);
  function field(key: string, title: string, choices?: string[]) {
    const value = saved[key] ?? defaults[key] ?? '';
    return (
      <label>
        {title}
        {choices ? (
          <select name={key} defaultValue={value}>
            {choices.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        ) : (
          <input name={key} defaultValue={value} required spellCheck={false} autoComplete="off" />
        )}
      </label>
    );
  }
  async function save() {
    const config = Object.fromEntries(new FormData(ref.current!));
    if (await submit({ action: 'save', provider: name, config })) {
      ref.current?.reset();
      edit(false);
    }
  }
  return (
    <div className="bk-editor">
      <div className="sw-line">
        <h3>{names[name]}</h3>
        <span>
          {active
            ? 'Active'
            : entry?.tested
              ? 'Verified ' + stamp(entry.tested)
              : entry
                ? 'Test required'
                : 'Not configured'}
        </span>
      </div>
      {local ? (
        <p>
          The server keeps an encrypted copy and checks that it can restore the signing keys. Store
          the recovery passphrase separately with hotel IT. Local backups alone cannot protect
          against loss of the server.
        </p>
      ) : (
        <>
          {active ? (
            <p>
              Backups go to <b>{saved.folder}</b>. To change these settings, activate another
              destination first. The existing remote files will stay in place.
            </p>
          ) : (
            <form
              ref={ref}
              autoComplete="off"
              onChange={() => edit(true)}
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <fieldset disabled={blocked}>
                {(ssh || name === 'ftp') && (
                  <>
                    <small>
                      {ssh
                        ? 'Use the server’s verified public host key, including the algorithm and base64 key. Port ' +
                          (name === 'hetzner' ? '23 · Enable SSH on the Storage Box.' : '22.')
                        : 'Use a public FTPS server with a trusted certificate. Explicit TLS uses port 21 and implicit TLS uses port 990.'}
                    </small>
                    <div className="bk-pair">
                      {field('host', 'Server hostname')}
                      {field('user', 'Username')}
                    </div>
                    {ssh
                      ? field('hostKey', 'SSH host key')
                      : field('tls', 'TLS mode', ['explicit', 'implicit'])}
                  </>
                )}
                {object && (
                  <>
                    <small>
                      Use an existing bucket. Select the location that matches its Hetzner endpoint.
                    </small>
                    <div className="bk-pair">
                      {field('region', 'Location', ['fsn1', 'nbg1', 'hel1'])}
                      {field('bucket', 'Bucket name')}
                    </div>
                    {field('access', 'Access key ID')}
                  </>
                )}
                {oauth[name] && (
                  <small>
                    On a trusted computer with rclone, run{' '}
                    <code>rclone authorize "{oauth[name]}"</code>. Sign in to the hotel storage
                    account and paste only the returned JSON below.{' '}
                    {name === 'onedrive'
                      ? 'Use the drive ID and type from your rclone OneDrive configuration.'
                      : ''}
                  </small>
                )}
                {name === 'onedrive' && (
                  <div className="bk-pair">
                    {field('drive', 'Drive ID')}
                    {field('type', 'Drive type', ['personal', 'business', 'documentLibrary'])}
                  </div>
                )}
                {field('folder', 'Backup folder')}
                <label>
                  {oauth[name] ? 'OAuth token JSON' : object ? 'Secret access key' : 'Password'}
                  <input
                    type="password"
                    autoComplete="new-password"
                    name="secret"
                    required={!entry}
                    maxLength={16000}
                    placeholder={entry ? 'Leave blank to keep stored credentials' : ''}
                  />
                </label>
                <small>
                  Credentials are encrypted on the server. Re-enter them when changing the account
                  or server.
                </small>
                <div className="bk-actions">
                  <button disabled={!dirty}>Save settings</button>
                  {dirty && (
                    <button
                      type="button"
                      onClick={() => {
                        ref.current?.reset();
                        edit(false);
                      }}
                    >
                      Discard
                    </button>
                  )}
                </div>
              </fieldset>
            </form>
          )}
          <small>
            Connection tests write, read and remove a temporary file. Activation verifies an
            encrypted backup at this destination before switching.
          </small>
        </>
      )}
      <div className="bk-actions">
        {!local && (
          <button
            disabled={blocked || dirty || !entry}
            onClick={() => submit({ action: 'test', provider: name })}
          >
            Test connection
          </button>
        )}
        {!active && (
          <button
            className="bk-primary"
            disabled={blocked || dirty || (!local && !entry?.tested)}
            onClick={() => {
              if (
                confirm(
                  local
                    ? 'Stop remote backups and keep only local verification?'
                    : 'Send the encrypted signing backup to ' +
                        names[name] +
                        ' and activate after verification?',
                )
              )
                void submit({ action: 'activate', provider: name });
            }}
          >
            Make active
          </button>
        )}
        {!active && entry && (
          <button
            disabled={blocked || dirty}
            onClick={() => {
              if (
                confirm('Remove saved credentials and settings? Existing backup files will remain.')
              )
                void submit({ action: 'remove', provider: name });
            }}
          >
            Remove
          </button>
        )}
      </div>
    </div>
  );
}

function Schedule({ value, submit, blocked }: { value: Plan; submit: Submit; blocked: boolean }) {
  const [p, set] = useState(value);
  const dirty = JSON.stringify(value) !== JSON.stringify(p);
  useSettingsGuard(dirty, false);
  return (
    <section className="sw-box">
      <div className="sw-line">
        <h3>Backup schedule</h3>
        <label>
          <input
            type="checkbox"
            checked={p.enabled}
            onChange={(e) => set({ ...p, enabled: e.target.checked })}
          />{' '}
          Enabled
        </label>
      </div>
      <div className="bk-pair">
        <label>
          Repeat
          <select
            value={p.frequency}
            onChange={(e) => set({ ...p, frequency: e.target.value, day: 1 })}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>
        <label>
          Time in Lagos
          <input
            required
            type="time"
            value={p.time}
            onChange={(e) => set({ ...p, time: e.target.value })}
          />
        </label>
      </div>
      {p.frequency !== 'daily' && (
        <label>
          {p.frequency === 'weekly' ? 'Day of week' : 'Day of month · 1–28'}
          <select value={p.day} onChange={(e) => set({ ...p, day: Number(e.target.value) })}>
            {(p.frequency === 'weekly'
              ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
              : Array.from({ length: 28 }, (_, i) => String(i + 1))
            ).map((d, i) => (
              <option key={d} value={i + 1}>
                {d}
              </option>
            ))}
          </select>
        </label>
      )}
      <small>
        The next run uses the active destination. Pausing also stops scheduled local checks.
      </small>
      <button
        disabled={blocked || !dirty || !p.time}
        onClick={() => submit({ action: 'schedule', schedule: p })}
      >
        Save schedule
      </button>
    </section>
  );
}

function DatabasePanel({
  db,
  submit,
  blocked,
  refresh,
}: {
  db: DbStatus;
  submit: Submit;
  blocked: boolean;
  refresh: () => void;
}) {
  const [draft, edit] = useState<DbPlan>();
  const [message, tell] = useState('');
  const p = draft ?? db.plan;
  const dirty = JSON.stringify(db.plan) !== JSON.stringify(p);
  const locked = blocked || !!db.job;
  useSettingsGuard(dirty, !!db.job && !!draft);
  const update = (patch: Partial<DbPlan>) => {
    edit({ ...p, ...patch });
    tell('');
  };
  const latest = db.latest;
  const stale =
    !latest ||
    Date.now() - Date.parse(latest.at) >
      ({ daily: 26, weekly: 170, monthly: 770 }[db.plan.frequency] ?? 26) * 3600000;
  const tested = db.rehearsal?.passed && Date.now() - Date.parse(db.rehearsal.at) < 8 * 86400000;
  const failed = db.history.find((event) => event.ok !== undefined);
  return (
    <section className="bk-db" aria-label="Database backups">
      <div className="sw-line">
        <div>
          <h2>
            <Database size={20} /> Database backups
          </h2>
          <p>Hotel records · PostgreSQL · Hetzner Storage Box</p>
          <details>
            <summary>Server loss rehearsal and recovery checklist</summary>
            <p>
              Last isolated database restore ·{' '}
              {db.rehearsal?.seconds != null
                ? db.rehearsal.seconds + ' seconds'
                : 'Awaiting timing'}{' '}
              · Latest offsite snapshot age ·{' '}
              {latest
                ? Math.floor((Date.now() - Date.parse(latest.at)) / 60000) + ' minutes'
                : 'Unknown'}
            </p>
            <ol>
              <li>Notify the recovery lead and freeze dispatch, transfers and webhook retries.</li>
              <li>
                Record the last verified snapshot time and independent key custodian. Restore the
                encrypted copy on an isolated replacement host.
              </li>
              <li>
                Verify image IDs and configuration against the recovery inventory. Keep outbound
                providers disabled.
              </li>
              <li>
                Compare order IDs, payment amounts and statuses, cash totals and pending queues.
                Reconcile external settlements before replay.
              </li>
              <li>
                Test staff access and receipts. Record independent approval, actual downtime and the
                last recovered transaction before switching traffic.
              </li>
            </ol>
            <p>
              Automated rehearsal covers an isolated database copy. Whole-host failover requires
              independent evidence.
            </p>
          </details>
          <p role={stale || !tested ? 'alert' : 'status'}>
            {stale ? 'Backup overdue' : 'Backup within schedule'} ·{' '}
            {tested ? 'Local restore verified' : 'Local restore needs review'} ·{' '}
            {db.rehearsal?.at ?? 'No rehearsal recorded'}
          </p>
          <button
            type="button"
            onClick={() => {
              const a = document.createElement('a');
              a.href = URL.createObjectURL(
                new Blob(
                  [
                    JSON.stringify(
                      {
                        report: 'LadyLynx POS database recovery',
                        generated: new Date(),
                        latestOffsite: latest,
                        escrowTest: db.restore,
                        localRehearsal: db.rehearsal,
                        overdue: stale,
                        plan: db.plan,
                      },
                      null,
                      2,
                    ),
                  ],
                  { type: 'application/json' },
                ),
              );
              a.download = 'LadyLynx-recovery-evidence.json';
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            }}
          >
            Download recovery evidence
          </button>
        </div>
        <div className="bk-actions">
          <button onClick={refresh} disabled={blocked} aria-label="Refresh database backups">
            <RefreshCw size={16} />
          </button>
          <button
            className="bk-primary"
            disabled={locked || dirty || !db.ready}
            onClick={async () => {
              if (await submit({ action: 'database_run', dbRevision: db.revision })) tell('');
            }}
          >
            <Cloud size={16} />
            Back up database now
          </button>
        </div>
      </div>
      <div className="sw-grid">
        <div className="sw-tile">
          <span>
            <ShieldCheck size={16} />
            Last verified upload
          </span>
          <b>{latest ? stamp(latest.at) : 'No verified upload'}</b>
          <small>
            {latest
              ? (latest.bytes / 1048576).toFixed(1) + ' MB · SHA-256 matched'
              : 'Awaiting first backup'}
          </small>
        </div>
        <div className="sw-tile">
          <span>
            <CalendarClock size={16} />
            Next run · Lagos
          </span>
          <b>{db.next ? stamp(db.next) : 'Paused'}</b>
          <small>
            {db.retry
              ? 'Retry due ' + stamp(db.retry.at)
              : db.plan.enabled
                ? 'Automatic backups enabled'
                : 'Automatic backups disabled'}
          </small>
        </div>
        <div className="sw-tile">
          <span>
            <Archive size={16} />
            Retained backups
          </span>
          <b>{db.count} on Hetzner</b>
          <small>
            {db.plan.retention} day retention · {db.removed} expired copies removed
          </small>
        </div>
      </div>
      {failed?.ok === false && (
        <p role="alert">
          {failed.event} · {stamp(failed.at)}
        </p>
      )}
      <div role="status">
        {db.job
          ? db.job.kind +
            ' backup ' +
            (db.job.started
              ? 'running since ' + stamp(db.job.started)
              : 'queued for the next worker check')
          : message}
      </div>
      <div className="bk-db-settings">
        <form
          className="sw-box"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              (p.retention < db.plan.retention ||
                (p.weeks ?? 0) < (db.plan.weeks ?? 0) ||
                (p.months ?? 0) < (db.plan.months ?? 0)) &&
              !confirm(
                'Shorten retention? Older copies may be deleted after the next verified upload.',
              )
            )
              return;
            if (await submit({ action: 'database_schedule', dbRevision: db.revision, plan: p })) {
              edit(undefined);
              tell('Database schedule saved.');
            }
          }}
        >
          <div className="sw-line">
            <h3>Schedule & retention</h3>
            <label>
              <input
                type="checkbox"
                checked={p.enabled}
                disabled={locked || (!db.ready && !p.enabled)}
                onChange={(e) => update({ enabled: e.target.checked })}
              />{' '}
              Enabled
            </label>
          </div>
          <div className="bk-db-fields">
            <label>
              Frequency
              <select
                value={p.frequency}
                disabled={locked}
                onChange={(e) => update({ frequency: e.target.value, day: 1 })}
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </label>
            {p.frequency !== 'daily' && (
              <label>
                {p.frequency === 'weekly' ? 'Day of week' : 'Day of month'}
                <select
                  value={p.day}
                  disabled={locked}
                  onChange={(e) => update({ day: Number(e.target.value) })}
                >
                  {(p.frequency === 'weekly'
                    ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
                    : Array.from({ length: 28 }, (_, i) => String(i + 1))
                  ).map((label, index) => (
                    <option key={label} value={index + 1}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Time · Lagos
              <input
                type="time"
                required
                disabled={locked}
                value={p.time}
                onChange={(e) => update({ time: e.target.value })}
              />
            </label>
            <label>
              Keep for (days)
              <input
                type="number"
                min={3}
                max={3650}
                step={1}
                required
                disabled={locked}
                value={p.retention || ''}
                onChange={(e) => update({ retention: Number(e.target.value) })}
              />
            </label>
          </div>
          <small>
            Keep the latest available copy per week or month beyond normal retention. Zero disables
            that tier.
          </small>
          <div className="bk-db-fields">
            {(['weeks', 'months'] as const).map((k) => (
              <label key={k}>
                Additional {k}
                <input
                  type="number"
                  min={0}
                  max={k === 'weeks' ? 104 : 120}
                  disabled={locked}
                  value={p[k] ?? 0}
                  onChange={(e) => update({ [k]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          <small>
            Cleanup follows a verified upload and keeps at least three copies. It leaves manual
            recovery archives and signing backups untouched.
          </small>
          <div className="bk-actions">
            <button disabled={!dirty || locked} className="bk-primary">
              Save database schedule
            </button>
            <button type="button" disabled={!dirty || locked} onClick={() => edit(undefined)}>
              Discard
            </button>
          </div>
        </form>
        <div className="sw-box bk-custody">
          <h3>
            <KeyRound size={17} /> Recovery key
          </h3>
          <b className={db.ready && db.escrow ? '' : 'bk-warn'}>
            {!db.ready
              ? 'Setup incomplete'
              : db.escrow
                ? 'Private Dropbox copy verified'
                : 'Dropbox verification pending'}
          </b>
          <p>
            {!db.ready
              ? 'Complete a full restore test before running backups.'
              : db.escrow
                ? 'Key retrieval verified on ' +
                  stamp(db.escrow.at) +
                  '. Scheduled backups use the public key only.'
                : 'The recovery key is still on this server. If the server is lost, backups may be unreadable.'}
          </p>
          {db.key && (
            <small>
              Key fingerprint · <code>{db.key}</code>
            </small>
          )}
          {db.restore && (
            <small>
              Last restore test · {stamp(db.restore.at)} · {db.restore.tables} tables
            </small>
          )}
        </div>
      </div>
      <section className="sw-box">
        <div className="sw-line">
          <h3>Database history</h3>
          <small>Latest 25 events · Lagos time</small>
        </div>
        {db.history.length ? (
          <div className="sw-table">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Event</th>
                  <th>Size</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {db.history.map((event, i) => (
                  <tr key={event.at + i}>
                    <td>{stamp(event.at)}</td>
                    <td className={event.ok === false ? 'bk-warn' : ''}>{event.event}</td>
                    <td>{event.bytes ? (event.bytes / 1048576).toFixed(1) + ' MB' : '—'}</td>
                    <td>
                      <details>
                        <summary>View details</summary>
                        <small>{event.actor}</small>
                        {event.plan && (
                          <p>
                            {event.plan.frequency} · {event.plan.time} · {event.plan.retention} days
                          </p>
                        )}
                        {event.name && <p>{event.name}</p>}
                        {event.sha256 && <p>SHA-256 · {event.sha256}</p>}
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <small>No database jobs yet.</small>
        )}
      </section>
    </section>
  );
}

export function BackupSettings({
  propertyId,
  transfersOnly = false,
}: {
  propertyId: string;
  transfersOnly?: boolean;
}) {
  const path = '/api/v1/superadmin/backup-settings/' + propertyId;
  const cache = useQueryClient();
  const q = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<State>(path),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.busy || query.state.data?.database?.job ? 2000 : 30000,
  });
  const [sel, select] = useState(transfersOnly ? 'sftp' : ''),
    [pending, setPending] = useState(false),
    [error, tell] = useState('');
  const lock = useRef(false);
  const [page, show] = useState(0);
  useSettingsGuard(false, pending);
  const data = q.data;
  if (!data)
    return q.isPending ? (
      <div className="sw-loading" aria-label="Loading backup settings" role="status" />
    ) : (
      <p role="alert">
        Backup settings are unavailable for this property.{' '}
        <button onClick={() => q.refetch()}>Retry</button>
      </p>
    );
  const name = sel || data.active;
  const blocked = !!data.busy || pending || q.isError;
  const last = data.history.find((j) => j.ok && j.digest);
  const latest = data.history[0];
  const submit: Submit = async (body) => {
    if (lock.current || blocked) return false;
    lock.current = true;
    setPending(true);
    tell('');
    try {
      await cache.cancelQueries({ queryKey: [path] });
      const result = await ownerApi<State>(path, {
        method: 'POST',
        body: JSON.stringify({ ...body, revision: data.revision }),
      });
      cache.setQueryData([path], result);
      show(0);
      return true;
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Could not save settings.');
      void q.refetch();
      return false;
    } finally {
      lock.current = false;
      setPending(false);
    }
  };
  const providers = (
    <section className="sw-box">
      <h3>Storage providers</h3>
      <div className="bk-providers">
        <div className="bk-list">
          {Object.entries(names)
            .filter(([v]) => !transfersOnly || v === 'ftp' || v === 'sftp')
            .map(([v, label]) => (
              <button
                key={v}
                disabled={pending}
                aria-current={name === v ? 'true' : undefined}
                onClick={() => {
                  if (
                    v !== name &&
                    window.dispatchEvent(
                      new Event('hotelqr:before-admin-navigation', { cancelable: true }),
                    )
                  ) {
                    select(v);
                    tell('');
                  }
                }}
              >
                {v === 'local' ? <HardDrive size={17} /> : <Cloud size={17} />}
                <span>
                  {label}
                  {data.active === v
                    ? ' · Active'
                    : data.providers[v]?.tested
                      ? ' · Verified'
                      : data.providers[v]
                        ? ' · Saved'
                        : ''}
                </span>
              </button>
            ))}
        </div>
        <Connection
          key={name + JSON.stringify(data.providers[name]?.config)}
          name={name}
          entry={data.providers[name]}
          active={data.active === name}
          submit={submit}
          blocked={blocked}
        />
      </div>
    </section>
  );
  if (transfersOnly)
    return (
      <div className="bk">
        {(error || q.isError) && <p role="alert">{error || 'Refresh to reconnect.'}</p>}
        <p>
          Current destination · {names[data.active]}. Test the connection before activating a new
          destination. Manage schedules in Backup Settings.
        </p>
        {providers}
      </div>
    );
  return (
    <div className="bk">
      {(error || q.isError) && (
        <p role="alert">{error || 'Connection lost. Refresh to see the latest settings.'}</p>
      )}
      {data.database && (
        <DatabasePanel
          db={data.database}
          submit={submit}
          blocked={blocked}
          refresh={() => void q.refetch()}
        />
      )}
      {data.database && (
        <section>
          <h2>Recovery follow-up</h2>
          <ul>
            {incidents(data.database, !!(data.replica && data.mirrorVerified)).map((x) => (
              <li role={x.startsWith('Critical') ? 'alert' : undefined} key={x}>
                {x}
              </li>
            ))}
          </ul>
          <p>
            After an incident, verify the backup checksum, rehearse restoration in isolation,
            reconcile order and payment counts, and obtain an independent signature.
          </p>
          <h2>Secondary database copy</h2>
          <button
            type="button"
            onClick={() => {
              const db = data.database!;
              const rows = [
                'LadyLynx POS · Recovery evidence',
                new Date().toISOString(),
                'Primary snapshot ' + (db.latest?.at ?? 'Missing'),
                'Snapshot SHA-256 ' + (db.latest?.sha256 ?? 'Unknown'),
                'Secondary copy ' +
                  (data.replica && data.mirrorVerified ? 'Verified' : 'Unverified'),
                'Restore drill ' + (db.rehearsal?.at ?? 'Missing'),
                'Drill result ' + (db.rehearsal?.passed ? 'Passed' : 'Unverified or failed'),
                'Restore seconds ' + (db.rehearsal?.seconds ?? 'Unknown'),
                'Restored tables on last recorded restore ' + (db.restore?.tables ?? 'Unknown'),
                ...incidents(db, !!(data.replica && data.mirrorVerified)),
                'Incident owner __________ Due __________ Evidence __________',
                'Restore start __________ Finish __________ Orders checked ______ Payments checked ______',
                'Independent reviewer ___________________  Date ___________',
              ];
              const a = document.createElement('a');
              a.download = 'recovery-evidence.txt';
              a.href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(rows.join('\n'));
              a.click();
            }}
          >
            Download recovery verification record
          </button>
          <p>
            Save and test Hetzner Object Storage below. Keep Storage Box active for signing. Every
            15 minutes the worker checks for an encrypted database snapshot to copy, newest first.
            Copies remain in the bucket until removed by its lifecycle policy.
          </p>
          <p role="status">
            {data.replica
              ? data.mirrorVerified
                ? 'Latest snapshot verified'
                : 'Enabled · latest copy awaiting verification'
              : 'Replication off'}
          </p>
          <button
            disabled={blocked || (!data.replica && !data.providers['hetzner-object']?.tested)}
            onClick={() => void submit({ action: 'database_replica', enabled: !data.replica })}
          >
            {data.replica ? 'Pause database replication' : 'Enable database replication'}
          </button>
        </section>
      )}
      <div>
        <h2>Windows signing backups</h2>
        <p>
          Object Storage can also receive encrypted database copies when separately enabled above.
        </p>
      </div>
      <div className="sw-grid">
        {(
          [
            [HardDrive, 'Active destination', names[data.active]],
            [
              ShieldCheck,
              'Last verified backup',
              last ? stamp(last.at) + ' · ' + names[last.provider] : 'No verified runs yet',
            ],
            [CalendarClock, 'Next run · Lagos', data.next ? stamp(data.next) : 'Paused'],
          ] as const
        ).map(([Icon, title, value]) => (
          <div className="sw-tile" key={title}>
            <span>
              <Icon size={16} /> {title}
            </span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <div className="sw-line">
        <div role="status">
          {data.busy ? (
            labels[data.busy.action] + ' in progress · ' + names[data.busy.provider]
          ) : pending ? (
            'Saving…'
          ) : latest ? (
            <span className={latest.ok ? '' : 'bk-warn'}>
              {names[latest.provider]} · {latest.message}
            </span>
          ) : (
            'Choose a provider to get started.'
          )}
        </div>
        <div className="bk-actions">
          <button
            onClick={() => {
              tell('');
              void q.refetch();
            }}
            disabled={pending}
          >
            <RefreshCw size={15} /> Refresh
          </button>
          <button
            className="bk-primary"
            disabled={blocked}
            onClick={() => submit({ action: 'run' })}
          >
            <Archive size={16} /> Back up now
          </button>
        </div>
      </div>

      <div className="bk-layout">
        {providers}
        <Schedule
          key={JSON.stringify(data.schedule)}
          value={data.schedule}
          blocked={blocked}
          submit={submit}
        />
      </div>
      <section className="sw-box">
        <div className="sw-line">
          <h3>Backup history</h3>
          <small>Latest 250 events · Lagos time</small>
        </div>
        <div className="sw-table">
          <table>
            <thead>
              <tr>
                {['Completed', 'Operation', 'Destination', 'Result', 'Details'].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.history.slice(page * 10, page * 10 + 10).map((j) => (
                <tr key={j.started}>
                  <td>{stamp(j.at)}</td>
                  <td>{labels[j.action]}</td>
                  <td>{names[j.provider]}</td>
                  <td className={j.ok ? '' : 'bk-warn'}>{j.ok ? 'Success' : 'Failed'}</td>
                  <td>
                    {j.message}
                    <details>
                      <summary>Run details</summary>Started {stamp(j.started)} · {j.actor}
                      {j.digest && <small>Archive SHA-256 · {j.digest}</small>}
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data.history.length && <small>No backup activity yet.</small>}
        {data.history.length > 10 && (
          <div className="bk-actions">
            <button disabled={!page} onClick={() => show(page - 1)}>
              Previous
            </button>
            Page {page + 1}
            <button
              disabled={data.history.length <= (page + 1) * 10}
              onClick={() => show(page + 1)}
            >
              Next
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
