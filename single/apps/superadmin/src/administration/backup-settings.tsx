import { useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Cloud, HardDrive, RefreshCw, ShieldCheck, CalendarClock } from 'lucide-react';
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
type State = {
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

export function BackupSettings({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/superadmin/backup-settings/' + propertyId;
  const cache = useQueryClient();
  const q = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<State>(path),
    retry: false,
    refetchInterval: (query) => (query.state.data?.busy ? 2000 : 30000),
  });
  const [sel, select] = useState(''),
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
  return (
    <div className="bk">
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
      {(error || q.isError) && (
        <p role="alert">{error || 'Connection lost. Refresh to see the latest settings.'}</p>
      )}
      <div className="bk-layout">
        <section className="sw-box">
          <h3>Storage providers</h3>
          <div className="bk-providers">
            <div className="bk-list">
              {Object.entries(names).map(([v, label]) => (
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
