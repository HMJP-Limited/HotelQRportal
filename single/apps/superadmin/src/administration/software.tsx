import { CloudflareSettings } from './cloudflare-settings.js';
import { HotelSkuDownload } from './hotel-sku-download.js';
import { HotelView } from './hotel-view.js';
import { RepairDownload, TerminalLog } from './pos-diagnostics.js';
import { ReleaseRetention } from './release-retention.js';
import { Resources } from './resources.js';
import { BackupSettings } from './backup-settings.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, RefreshCw, History } from 'lucide-react';
import { deploymentStatus } from './deployment-status.js';
import { ownerApi } from '../api.js';
import { StudioPage, useSettingsGuard } from './settings-studio.js';
import { accessDate, useAccessMutation, type AccessNavigation } from './access-ui.js';
import { adminPages, type OwnerSection } from './navigation-data.js';
import { available, installerName, windowsInstallers } from './windows-installers.js';
import './software.css';

type Policy = { rapid?: boolean; enabled: boolean; minutes: number; start: string; end: string };
type Device = {
  id: string;
  name: string;
  channel: string;
  version: string | null;
  status: string | null;
  percent?: number;
  blocker?: string;
  listening?: boolean;
  hold?: string;
  paused: boolean;
  target: string | null;
  previous: string | null;
  seenAt: string | null;
  changedAt?: string | null;
  force?: boolean;
  immediate: boolean;
  requested?: string;
  reason?: string;
};
type Fleet = {
  archived?: { version: string; sha: string; notes: string; kind: string; retiredAt: string }[];
  policy: Policy;
  timeZone: string;
  publisher: string;
  certExpires: string;
  devices: Device[];
  releases: {
    version: string;
    notes: string;
    channel: string;
    sha256: string;
    size: number;
    expires: number;
  }[];
  history: {
    createdAt: string;
    action: string;
    after: {
      reason?: string;
      name?: string;
      version?: string;
      target?: string;
      start?: string;
      end?: string;
    };
  }[];
};
function InstallerLink({
  release,
  label,
}: {
  release: Parameters<typeof available>[0];
  label: string;
}) {
  const filename = installerName(release);
  if (!available(release) || !filename) return null;
  return (
    <div className="sw-file">
      <span className="sw-filename">{filename}</span>
      <a
        className="sw-installer"
        href={`https://updates.ternopildew.com/downloads/${release.sha256}.exe`}
        download={filename}
        referrerPolicy="no-referrer"
      >
        <Download size={17} aria-hidden="true" />
        {label}
      </a>
    </div>
  );
}

function WindowsDownloads({ releases }: { releases: Fleet['releases'] }) {
  const installers = windowsInstallers(releases);
  return (
    <section className="sw-downloads" aria-label="Windows POS installers">
      <h2>Download LadyLynx POS</h2>
      <p>
        Use Standard on 64-bit Windows 10 or Windows 11. Publishing a release leaves all existing
        terminal assignments unchanged.
      </p>
      {!installers.length && <p>No current Windows installers are available.</p>}
      <div className="sw-editions">
        {installers.map((item) => (
          <section className="sw-download" key={item.version}>
            <div className="sw-edition-title">
              <h3>{item.title}</h3>
              <small>
                {item.version} · {(item.size / 1048576).toFixed(1)} MB
              </small>
            </div>
            <strong>{item.os}</strong>
            <p>{item.description}</p>
            <InstallerLink release={item} label={'Download ' + item.title} />
            <details>
              <summary>Verify file · SHA-256</summary>
              <code>{item.sha256}</code>
            </details>
          </section>
        ))}
      </div>
      <details className="sw-troubleshoot">
        <summary>Repair an existing Windows updater</summary>
        <RepairDownload />
      </details>
      <p>
        Close POS in every session, verify the download and run as administrator. Windows 7 Auto
        Setup has been retired.
      </p>
    </section>
  );
}

const tabs = [
  'software/updates',
  'software/mobile',
  'software/hotel-view',
  'software/hotel-sku',
  'software/releases',
  'software/retention',
  'software/policy',
  'software/history',
  'software/signing',
] as const;
const updateFailure: Record<string, string> = {
  network: 'Windows could not reach the download service. Check the connection and firewall.',
  timeout: 'The connection timed out. Check connectivity and retry.',
  tls: 'Windows could not establish a trusted connection. Check the clock and TLS certificates.',
  publisher: 'Windows could not verify the publisher or timestamp. Check the hotel certificates.',
  integrity:
    'The package did not match the signed release. Check the download path before retrying.',
  storage: 'Windows could not read or write the update. Check free space and permissions.',
  service: 'The Windows service could not prepare the update. Review the terminal log.',
};
const explain: Record<string, string> = {
  open_shift: 'Waiting for shift close',
  printing: 'Finishing active printing',
  waiting: 'Waiting for POS to close or sync',
  running: 'Waiting for POS to be idle in all Windows sessions',
  sync: 'Sync pending orders, payments and offline actions',
  review: 'Older POS reports print review. Upgrade to preserve reviews without a hold.',
  draft: 'Finish the current task or return to Home',
  busy: 'Waiting for two minutes of inactivity',
  countdown: 'Closing soon · Staff can postpone',
  postponed: 'Staff postponed for 30 minutes',
  staged: 'Download verified',
  scheduled: 'Scheduled',
  dispatching: 'Immediate · Awaiting Windows updater',
  installed: 'Installed',
  rolled_back: 'Rolled back',
  recovered: 'Recovered after failure',
  idle: 'Ready',
  failed: 'Failed',
  downloading: 'Downloading',
  installing: 'Installing',
};
function PolicyEditor({
  value,
  onSave,
  pending,
}: {
  value: Policy;
  onSave: (p: Policy) => Promise<boolean>;
  pending: boolean;
}) {
  const [p, set] = useState(value);
  const dirty = JSON.stringify(value) !== JSON.stringify(p);
  useSettingsGuard(dirty, pending);
  return (
    <form
      className="sw-box"
      onSubmit={async (e) => {
        e.preventDefault();
        await onSave(p);
      }}
    >
      <h2>Maintenance window</h2>
      <p>
        The maintenance window applies to scheduled installs. Turning updates off pauses all
        scheduled work. An installation already underway will finish.
      </p>
      <label>
        <input
          type="checkbox"
          checked={p.enabled}
          onChange={(e) => set({ ...p, enabled: e.target.checked })}
        />{' '}
        Enable automatic updates
      </label>
      <label>
        <input
          type="checkbox"
          checked={p.rapid !== false}
          onChange={(e) => set({ ...p, rapid: e.target.checked })}
        />{' '}
        Keep Windows updaters connected for immediate delivery
      </label>
      <p>
        Connected updaters wait for approvals and reconnect after 15 seconds. When this is off, the
        regular check interval applies. A PC already waiting for its next check will join then.
      </p>
      <div className="sw-grid">
        <label>
          Start time
          <input
            type="time"
            required
            value={p.start}
            onChange={(e) => set({ ...p, start: e.target.value })}
          />
        </label>
        <label>
          End time
          <input
            type="time"
            required
            value={p.end}
            onChange={(e) => set({ ...p, end: e.target.value })}
          />
        </label>
        <label>
          Regular check interval in minutes
          <input
            type="number"
            min={1}
            max={120}
            required
            value={p.minutes || ''}
            onChange={(e) => set({ ...p, minutes: Number(e.target.value) })}
          />
        </label>
      </div>
      <p>
        Leave Windows on and connected. RC30 or later can close an idle sign-in screen, Home or an
        empty order after a 60-second countdown. Staff can postpone for 30 minutes. Finish shifts,
        sync pending work and finish active printing first. Exit older POS versions in all Windows
        sessions.
      </p>
      {p.start === p.end && <p role="alert">Choose different start and end times.</p>}
      <button disabled={pending || !dirty || p.start === p.end}>Save update policy</button>
    </form>
  );
}
function SoftwareTabs({ page, navigate }: { page: OwnerSection; navigate: AccessNavigation }) {
  return (
    <div className="sw-tabs">
      {tabs.map((t) => (
        <button key={t} aria-current={page === t ? 'page' : undefined} onClick={() => navigate(t)}>
          {adminPages[t]}
        </button>
      ))}
    </div>
  );
}
export function Software(props: Parameters<typeof SoftwarePanel>[0]) {
  if (props.page === 'software/hotel-sku')
    return (
      <StudioPage
        eyebrow="Software & Devices"
        title="Hotel SKU"
        description="Install the Android app, control device access and review active sign-ins."
        className="sw-page"
      >
        <SoftwareTabs page={props.page} navigate={props.navigate} />
        <HotelSkuDownload key={props.propertyId} propertyId={props.propertyId} />
      </StudioPage>
    );
  if (props.page === 'software/hotel-view')
    return (
      <StudioPage
        eyebrow="Software & Devices"
        title="Hotel View"
        description="Manage the owner app, registered devices and executive alerts."
        className="sw-page"
      >
        <SoftwareTabs page={props.page} navigate={props.navigate} />
        <HotelView key={props.propertyId} propertyId={props.propertyId} />
      </StudioPage>
    );
  if (props.page === 'software/retention')
    return (
      <StudioPage
        eyebrow="Software & Devices"
        title="Release Retention"
        description="Keep Windows updates and recovery packages available while managing disk space."
        className="sw-page"
      >
        <SoftwareTabs page={props.page} navigate={props.navigate} />
        <ReleaseRetention key={props.propertyId} propertyId={props.propertyId} />
      </StudioPage>
    );
  if (props.page === 'infrastructure/cloudflare')
    return (
      <StudioPage
        eyebrow="Infrastructure"
        title="Cloudflare"
        description="Manage cache access for the LadyLynx POS download site."
        className="sw-page"
      >
        <CloudflareSettings propertyId={props.propertyId} />
      </StudioPage>
    );
  if (props.page === 'infrastructure/ftp')
    return (
      <StudioPage
        eyebrow="Infrastructure"
        title="FTP & SFTP"
        description="Configure secure file transfers for Windows signing backups."
        className="sw-page"
      >
        <BackupSettings propertyId={props.propertyId} transfersOnly />
      </StudioPage>
    );
  if (props.page === 'infrastructure/resources')
    return <Resources key={props.propertyId} propertyId={props.propertyId} />;
  if (props.page === 'infrastructure/backups')
    return (
      <StudioPage
        eyebrow="Infrastructure"
        title="Backup Settings"
        description="Manage database recovery and Windows signing backups on independent schedules."
        className="sw-page"
      >
        <BackupSettings key={props.propertyId} propertyId={props.propertyId} />
      </StudioPage>
    );
  return <SoftwarePanel {...props} />;
}
function SoftwarePanel({
  propertyId,
  page,
  navigate,
}: {
  propertyId: string;
  page: OwnerSection;
  navigate: AccessNavigation;
}) {
  const mobile = page === 'software/mobile';
  const path = '/api/v1/superadmin/pos-updates/' + propertyId;
  const q = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<Fleet>(path),
    enabled: !mobile,
    refetchInterval: (query) =>
      query.state.data?.devices.some((d) =>
        ['dispatching', 'scheduled', 'downloading', 'installing', 'waiting', 'staged'].includes(
          d.status ?? '',
        ),
      )
        ? 5000
        : 15000,
  });
  const [message, note] = useState(''),
    [target, choose] = useState(''),
    [timing, setTiming] = useState('window'),
    [selected, select] = useState<string[]>([]);
  const change = useAccessMutation(
    async (body: Record<string, unknown>) =>
      ownerApi(path, { method: 'POST', body: JSON.stringify(body) }),
    async () => {
      await q.refetch();
      select([]);
      note('Saved. Track delivery and installation below.');
    },
  );
  function send(data: Record<string, unknown>, text: string) {
    note('');
    if (!window.confirm(text)) return Promise.resolve(false);
    return change.run(data);
  }
  const f = q.data,
    devices = f?.devices ?? [],
    failed = devices.filter((d) => ['failed', 'recovered'].includes(d.status ?? ''));
  const offline = (d: Device) =>
    !d.listening &&
    (!d.seenAt || Date.now() - Date.parse(d.seenAt) > ((f?.policy.minutes ?? 30) * 2 + 2) * 60000);
  const [term, search] = useState('');
  const [filter, filterBy] = useState('All');
  const assess = deploymentStatus(f?.releases ?? []);
  const summary = devices.map((d) => ({ d, ...assess(d, offline(d)) }));
  const categories = [
    'All',
    'Current',
    'Other version',
    'Pending',
    'Review',
    'Paused',
    'Awaiting setup',
    'Offline',
    'Pending over 1 hour',
  ];
  const matches = (row: (typeof summary)[number], id: string) =>
    id === 'All' ||
    (id === 'Pending over 1 hour' ? row.stale : id === 'Offline' ? row.offline : row.state === id);
  const visible = summary.filter(
    (row) =>
      matches(row, filter) &&
      [row.d.name, row.d.version, row.d.target, row.d.previous, row.d.channel]
        .join(' ')
        .toLowerCase()
        .includes(term.toLowerCase().trim()),
  );
  const [inspected, inspect] = useState('');
  const device = devices.find((d) => d.id === inspected);
  const eligible = devices.filter(
    (d) =>
      d.version &&
      d.version !== target &&
      d.version.endsWith('-legacy') === target.endsWith('-legacy') &&
      d.status !== 'installing' &&
      (timing !== 'push' ||
        !['downloading', 'staged', 'waiting', 'open_shift', 'printing'].includes(d.status ?? '')) &&
      f?.releases.some(
        (r) => r.version === target && (r.channel !== 'pilot' || d.channel === 'pilot'),
      ) &&
      f.releases.findIndex((r) => r.version === target) <
        f.releases.findIndex((r) => r.version === d.version),
  );
  const visibleIds = new Set(visible.map((row) => row.d.id));
  const options = eligible.filter((d) => visibleIds.has(d.id));
  const title = adminPages[page as keyof typeof adminPages];
  return (
    <StudioPage
      eyebrow="Software & Devices"
      title={title}
      description={
        mobile
          ? 'Manage Android and iOS releases for this hotel.'
          : 'Manage Windows POS releases and monitor installations across this hotel.'
      }
      className="sw-page"
    >
      <SoftwareTabs page={page} navigate={navigate} />
      {mobile ? (
        <MobileUpdates key={propertyId} propertyId={propertyId} navigate={navigate} />
      ) : q.isPending ? (
        <div className="sw-loading" aria-label="Loading devices" role="status" />
      ) : !f ? (
        <p role="alert">
          Unable to load updates. <button onClick={() => q.refetch()}>Try again</button>
        </p>
      ) : (
        <>
          <div className="sw-line">
            <span>
              {f.policy.enabled ? 'Automatic updates enabled' : 'Automatic updates paused'} ·{' '}
              {f.policy.start} – {f.policy.end} · {f.timeZone} ·{' '}
              {f.policy.rapid === false
                ? 'Every ' + f.policy.minutes + ' min'
                : 'Immediate delivery enabled'}
            </span>
            <button onClick={() => q.refetch()}>
              <RefreshCw size={15} /> Refresh
            </button>
          </div>
          {message && <p role="status">{message}</p>}
          {change.error &&
            (change.error.message === 'Verify your identity to manage updates.' ? (
              <div role="alert" className="sw-box">
                <strong>Identity verification was not completed</strong>
                Review the selection and repeat the action with a fresh verification code. The
                request was refused.
                <div className="sw-line">
                  <button onClick={() => navigate('access/security')}>Account security</button>
                  <button onClick={() => change.reset()}>Dismiss</button>
                </div>
              </div>
            ) : (
              <p role="alert">{change.error.message}</p>
            ))}
          {q.isRefetchError && (
            <p role="alert">
              Refresh failed. Last known terminal status is shown. Refresh before approving updates.
            </p>
          )}
          {page === 'software/updates' && (
            <section className="sw-box sw-control">
              <div className="sw-line">
                <h2>Deployment overview</h2>
                <span>Checked {accessDate(new Date(q.dataUpdatedAt).toISOString())}</span>
              </div>
              <div className="sw-summary">
                {categories.map((id) => (
                  <button
                    key={id}
                    aria-pressed={filter === id}
                    onClick={() => {
                      select([]);
                      filterBy(id);
                    }}
                  >
                    {id}
                    <strong>{summary.filter((row) => matches(row, id)).length}</strong>
                  </button>
                ))}
              </div>
              <p>
                Current means the latest signed release for this edition and channel. Offline can
                overlap other groups. The one-hour flag uses the last update change and excludes
                known holds and pauses. Rollback checks use the signed catalogue. Verify the local
                copy on the PC before recovery.
              </p>
              <div className="sw-line">
                <input
                  type="search"
                  aria-label="Find a terminal or version"
                  placeholder="Find a terminal or version"
                  value={term}
                  onChange={(e) => {
                    search(e.target.value);
                    select([]);
                  }}
                />
                <span>
                  {visible.length} of {devices.length} terminals ·{' '}
                  {summary.filter((row) => row.rollback && !row.problem).length} with a signed
                  previous version
                </span>
                <button
                  onClick={() => {
                    select([]);
                    filterBy('All');
                    search('');
                  }}
                >
                  Reset filters
                </button>
              </div>
              {visible.length ? (
                <div className="sw-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Terminal</th>
                        <th>Installed</th>
                        <th>Assigned</th>
                        <th>Latest eligible</th>
                        <th>Previous version</th>
                        <th>Next step</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map(
                        ({
                          d,
                          state,
                          next,
                          advice,
                          problem,
                          rollback,
                          stale,
                          minutes,
                          recovery,
                        }) => (
                          <tr key={d.id}>
                            <td>
                              <strong>{d.name}</strong>
                              <small>
                                {state} · {d.channel}
                              </small>
                            </td>
                            <td>{d.version || 'Unknown'}</td>
                            <td>
                              {d.target || 'Unassigned'}
                              {d.force && <small>Force Update</small>}
                            </td>
                            <td>{next || '—'}</td>
                            <td>
                              {rollback || 'None reported'}
                              <small>
                                {problem ? 'Unavailable · ' : ''}
                                {recovery}
                              </small>
                            </td>
                            <td>
                              <strong>{advice}</strong>
                              <small>
                                {minutes === null
                                  ? 'No updater check recorded'
                                  : minutes < 60
                                    ? minutes + ' min since last check'
                                    : 'Last check ' + accessDate(d.seenAt)}
                              </small>
                              {d.target && d.target !== d.version && (
                                <small>
                                  {explain[d.status ?? ''] ?? 'No report'}
                                  {d.status === 'downloading' && d.percent != null
                                    ? ' · ' + d.percent + '%'
                                    : ''}
                                  {stale ? ' · Pending for at least an hour' : ''}
                                </small>
                              )}
                              {d.blocker && d.blocker !== 'idle' && (
                                <small>{explain[d.blocker] ?? 'Check terminal'}</small>
                              )}
                              <button type="button" onClick={() => inspect(d.id)}>
                                View diagnostics
                              </button>
                            </td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No matching terminals.</p>
              )}
              <div className="sw-line">
                <a href="#windows-actions">Manage filtered terminals ↓</a>
                <button onClick={() => navigate('software/retention')}>
                  Check release retention
                </button>
              </div>
            </section>
          )}
          {failed.length > 0 && (
            <p role="alert">
              {failed.length} terminal(s) need attention. Select View failure log beside a terminal.
              Correct the issue before retrying.
            </p>
          )}
          {(page === 'software/updates' || page === 'software/releases') && (
            <WindowsDownloads releases={f.releases} />
          )}
          {page === 'software/updates' && (
            <>
              {device && (
                <TerminalLog
                  key={path + device.id}
                  path={path + '/' + device.id + '/diagnostics'}
                  name={device.name}
                  busy={change.isPending || device.status === 'installing' || !device.version}
                  status={
                    (explain[device.status ?? ''] ?? 'No report') +
                    ' · ' +
                    (device.version ?? 'Awaiting setup') +
                    (device.percent != null ? ' · ' + device.percent + '%' : '')
                  }
                  problem={device.reason ? updateFailure[device.reason] : undefined}
                  close={() => inspect('')}
                  request={() =>
                    send(
                      { action: 'diagnose', id: device.id },
                      'Check the certificate stores and cached update files on ' +
                        device.name +
                        ' at its next poll?',
                    )
                  }
                />
              )}
              <section className="sw-box">
                <div className="sw-line">
                  <h2 id="windows-actions">
                    Windows terminals · {filter} ({visible.length})
                  </h2>
                  <button onClick={() => navigate('access/terminals')}>Manage terminals</button>
                </div>
                <p>
                  Select a signed release, choose when to install and approve the selected
                  computers. Windows verifies both the update and rollback package. No staff login
                  is required.
                </p>
                <div className="sw-grid">
                  <label>
                    Signed release
                    <select
                      value={target}
                      onChange={(e) => {
                        choose(e.target.value);
                        select([]);
                      }}
                    >
                      <option value="">Choose version</option>
                      {f.releases.map((r) => (
                        <option key={r.version} value={r.version}>
                          {r.version} · {r.channel}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Install
                    <select
                      value={timing}
                      onChange={(e) => {
                        setTiming(e.target.value);
                        select([]);
                      }}
                    >
                      <option value="window">During maintenance</option>
                      <option value="now">As soon as safe</option>
                      <option value="push" disabled={f.policy.rapid === false}>
                        Immediate
                      </option>
                      <option value="force" disabled={f.policy.rapid === false}>
                        Force Update
                      </option>
                    </select>
                  </label>
                  <button
                    disabled={
                      q.isRefetchError ||
                      !selected.length ||
                      change.isPending ||
                      !f.policy.enabled ||
                      (['push', 'force'].includes(timing) && f.policy.rapid === false) ||
                      selected.some((id) => !options.some((d) => d.id === id))
                    }
                    onClick={() =>
                      send(
                        {
                          action: 'assign',
                          devices: selected,
                          target,
                          immediate: timing !== 'window',
                          ...(timing === 'push' ? { dispatch: true } : {}),
                          ...(timing === 'force' ? { dispatch: true, force: true } : {}),
                        },
                        'Approve ' +
                          target +
                          ' for ' +
                          selected.length +
                          ' terminal(s) ' +
                          (timing === 'force'
                            ? 'with Force Update? This replaces previous assignments. RC48.95 and newer skip the idle wait after a 60-second warning. Earlier versions still need idle time.'
                            : timing === 'push'
                              ? 'immediately? Windows will install automatically when safe, without staff confirmation.'
                              : timing === 'now'
                                ? 'as soon as safe?'
                                : 'during maintenance?'),
                      )
                    }
                  >
                    {timing === 'force'
                      ? 'Force Update'
                      : timing === 'push'
                        ? 'Approve now'
                        : 'Approve update'}{' '}
                    ({selected.length})
                  </button>
                </div>
                {f.policy.rapid === false ? (
                  <p>Enable immediate delivery in Update Policies to use Immediate.</p>
                ) : timing === 'force' ? (
                  <p className="sw-dispatch" role="status">
                    <strong>Required update · 60-second warning</strong>
                    PCs running RC48.95 or newer skip the idle wait. Earlier versions still need an
                    idle screen or a normal POS close. Open tills, unfinished orders, payments,
                    syncing and printing still block installation. Offline PCs receive the
                    assignment when they reconnect.
                  </p>
                ) : timing === 'push' ? (
                  <p className="sw-dispatch" role="status">
                    <strong>Automatic installation · No staff confirmation required</strong>
                    Connected PCs receive the update now. Others collect it when they reconnect.
                    Windows waits for shifts to close, orders to sync and printing to finish. POS
                    closes automatically from a safe idle screen.
                  </p>
                ) : (
                  <p>
                    {timing === 'window'
                      ? 'Install during the maintenance window.'
                      : 'Install at the next check when safe.'}{' '}
                    Choose Immediate to send approval to connected updaters now.
                  </p>
                )}
                {visible.length ? (
                  <div className="sw-table">
                    <table>
                      <thead>
                        <tr>
                          <th>
                            <input
                              type="checkbox"
                              aria-label="Select eligible terminals"
                              disabled={!options.length}
                              checked={
                                !!options.length && options.every((d) => selected.includes(d.id))
                              }
                              onChange={(e) =>
                                select(e.target.checked ? options.map((d) => d.id) : [])
                              }
                            />
                          </th>
                          <th>Terminal</th>
                          <th>Installed</th>
                          <th>Target</th>
                          <th>Update status</th>
                          <th>Last check</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map(({ d }) => (
                          <tr key={d.id}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={d.name}
                                disabled={!eligible.includes(d)}
                                checked={selected.includes(d.id)}
                                onChange={(e) =>
                                  select(
                                    e.target.checked
                                      ? [...selected, d.id]
                                      : selected.filter((i) => i !== d.id),
                                  )
                                }
                              />
                            </td>
                            <td>
                              <strong>{d.name}</strong>
                              <small>
                                {d.channel}
                                {d.listening ? ' · Connected' : ''}
                              </small>
                              {d.requested && (
                                <strong>
                                  {failed.includes(d) ? 'Retry requested' : 'Update requested'} ·{' '}
                                  {d.requested}
                                </strong>
                              )}
                            </td>
                            <td>{d.version || 'Awaiting setup'}</td>
                            <td>{d.target || '—'}</td>
                            <td>
                              <b>
                                {d.paused ? 'Paused' : (explain[d.status ?? ''] ?? 'No report')}
                              </b>
                              {!d.paused && d.status === 'downloading' && (
                                <small>
                                  <progress
                                    style={{ width: '100%' }}
                                    aria-label="Update download"
                                    max={100}
                                    value={d.percent}
                                  />
                                  {d.percent === 100
                                    ? 'Checking recovery copy'
                                    : d.percent != null
                                      ? d.percent + '% downloaded'
                                      : 'Waiting for progress'}
                                </small>
                              )}
                              {!d.paused && d.hold && d.hold !== d.status && (
                                <small>{explain[d.hold]}</small>
                              )}
                              {!d.paused &&
                                d.status === 'waiting' &&
                                d.blocker &&
                                d.blocker !== 'idle' && <small>{explain[d.blocker]}</small>}
                              {d.status === 'failed' && (
                                <small>
                                  {updateFailure[d.reason ?? ''] ??
                                    'This updater did not report a cause. Check update.log on the PC.'}
                                </small>
                              )}
                              {d.status === 'scheduled' && !d.paused && (
                                <small>
                                  {d.immediate ? 'As soon as safe' : 'Maintenance window'} ·
                                  Automatic at next eligible check
                                </small>
                              )}
                              {d.force && <small>Force Update assigned</small>}
                              {offline(d) && (
                                <small>Offline or overdue · Waiting for connection</small>
                              )}
                            </td>
                            <td>{accessDate(d.seenAt)}</td>
                            <td>
                              <button onClick={() => inspect(d.id)}>
                                {failed.includes(d) ? 'View failure log' : 'Diagnostics'}
                              </button>
                              {d.version &&
                                [
                                  d.paused ? 'resume' : 'pause',
                                  ...(failed.includes(d) ? ['retry'] : []),
                                  ...(d.previous &&
                                  d.version.endsWith('-legacy') ===
                                    d.previous.endsWith('-legacy') &&
                                  d.version !== d.previous
                                    ? ['rollback']
                                    : []),
                                ].map((action) => (
                                  <button
                                    key={action}
                                    disabled={change.isPending || d.status === 'installing'}
                                    onClick={() =>
                                      send(
                                        { action, id: d.id },
                                        action === 'rollback'
                                          ? 'Restore ' +
                                              d.previous +
                                              ' on ' +
                                              d.name +
                                              ' as soon as safe?'
                                          : action + ' updates for ' + d.name + '?',
                                      )
                                    }
                                  >
                                    {action === 'rollback' ? 'Roll back' : action}
                                  </button>
                                ))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p>No terminals in this view. Reset filters to see all approved PCs.</p>
                )}
              </section>
            </>
          )}
          {page === 'software/releases' && (
            <section className="sw-box">
              <div className="sw-line">
                <h2>Signed update packages</h2>
                <button onClick={() => navigate('software/retention')}>Release retention</button>
              </div>
              <p>
                For manual installation, use the downloads above. The Legacy update package below
                requires a prepared PC. Choose eligible terminals in Software Updates to approve
                deployment. Pilot builds are restricted to pilot computers.
              </p>
              {f.releases.map((r) => (
                <article key={r.version}>
                  <strong>
                    {r.version} · {r.channel}
                  </strong>
                  <p>{r.notes}</p>
                  <small>
                    {(r.size / 1048576).toFixed(1)} MB · Manifest expires{' '}
                    {accessDate(new Date(r.expires * 1000).toISOString())}
                  </small>
                  <code>SHA-256 {r.sha256}</code>
                  <InstallerLink
                    release={r}
                    label={`Download ${r.version.endsWith('-legacy') ? 'Legacy' : 'Standard'} update package · ${r.version}`}
                  />
                </article>
              ))}
              {!f.releases.length && <p>No verified releases available.</p>}
              {!!f.archived?.length && (
                <details>
                  <summary>Archived packages ({f.archived.length})</summary>
                  {f.archived.map((a) => (
                    <article key={a.sha}>
                      <strong>
                        {a.version} · {a.kind} · ARCHIVED
                      </strong>
                      <small>{accessDate(a.retiredAt)}</small>
                      <p>{a.notes}</p>
                      <code>SHA-256 {a.sha}</code>
                    </article>
                  ))}
                </details>
              )}
              <button onClick={() => navigate('software/updates')}>Select computers</button>
            </section>
          )}
          {page === 'software/policy' && (
            <PolicyEditor
              value={f.policy}
              pending={change.isPending}
              onSave={(policy) =>
                send({ action: 'policy', policy }, 'Save this hotel’s update policy?')
              }
            />
          )}
          {page === 'software/history' && (
            <section className="sw-box">
              <h2>
                <History size={18} /> Recent activity
              </h2>
              {!f.history.length && <p>No update activity yet.</p>}
              {f.history.map((h, i) => (
                <article key={i} className="sw-line">
                  <strong>
                    {h.after.name || 'Hotel policy'} · {h.action.slice(11).replaceAll('_', ' ')}
                  </strong>
                  <span>
                    {h.after.start
                      ? h.after.start + ' – ' + h.after.end
                      : [h.after.version, h.after.target].filter(Boolean).join(' → ')}
                  </span>
                  {h.after.reason && <small>{updateFailure[h.after.reason]}</small>}
                  <small>{accessDate(h.createdAt)}</small>
                </article>
              ))}
            </section>
          )}
          {page === 'software/signing' && (
            <section className="sw-box">
              <h2>Windows code signing</h2>
              <p>Ternopil Dew Hotel and Suite · Internal software publisher</p>
              <p>
                Current certificate expires {accessDate(f.certExpires)}. IT must distribute the new
                trust chain and updater pins before rotation.
              </p>
              <code>Publisher SHA-256 {f.publisher}</code>
              <p>
                Install the verified hotel trust package once per computer. Only public certificates
                belong on the terminal. The Windows service checks the release signature, file
                digest, publisher and timestamp before installation.
              </p>
            </section>
          )}
        </>
      )}
    </StudioPage>
  );
}

type Rollout = {
  sha256?: string;
  audience: 'all' | 'selected';
  devices: string[];
  policy: Policy;
  notes: string;
  immediate: boolean;
};
type MobileRelease = {
  platform: string;
  minimum: string;
  latest: string;
  url: string;
  rollout?: Rollout | null;
};
type MobileFleet = {
  timeZone: string;
  releases: MobileRelease[];
  devices: {
    id: string;
    health?: {
      batteryPct?: number;
      powerSave?: boolean;
      blockedChannels?: number;
      lastPushAt?: number;
      lastOpenedAt?: number;
      printReview?: number;
      signalMs?: number;
      lastExit?: string;
      exitAt?: number;
      incident?: string;
      incidentAt?: number;
      probe?: { id: string; result: string };
      freeMB: number;
      notifications: boolean;
      printMs?: number;
      startupMs?: number;
      station?: string;
      unresolved?: number;
      acknowledgedAt?: number;
      p95Ms?: number;
      routes?: {
        route: string;
        primary: string;
        backup: string;
        confirmed?: boolean;
        checkedAt: number;
      }[];
      waiting: number;
      installation: string;
    } | null;
    platform: string;
    approval: string;
    status: string | null;
    version: string | null;
    target: string | null;
    seenAt: string | null;
  }[];
  history: { createdAt: string; after: MobileRelease }[];
  failures: { createdAt: string; after: { platform: string; version: string; kind: string } }[];
};
function MobileUpdates({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: AccessNavigation;
}) {
  const path = '/api/v1/superadmin/mobile/' + propertyId + '/releases';
  const [platform, setPlatform] = useState('android');
  const [dirty, edit] = useState(false);
  const [notice, note] = useState('');
  const [incident, filterIncident] = useState('');
  const [restore, load] = useState<MobileRelease>();
  const [revision, increase] = useState(0);
  const q = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<MobileFleet>(path),
    refetchInterval: dirty ? false : 30000,
    refetchOnWindowFocus: !dirty,
    refetchOnReconnect: !dirty,
  });
  const save = useAccessMutation(
    async (v: MobileRelease) => ownerApi(path, { method: 'POST', body: JSON.stringify(v) }),
    async () => {
      await q.refetch();
      edit(false);
      load(undefined);
      increase((n) => n + 1);
      note('Update policy saved. Devices check for changes while the app is open.');
    },
  );
  const probe = useAccessMutation(
    async ({ id, check }: { id: string; check: 'routes' | 'restart' }) =>
      ownerApi(path + '/' + id + '/probe', { method: 'POST', body: JSON.stringify({ check }) }),
    async () => {
      note('Requested. Open the Android app and check for updates within one hour.');
      await q.refetch();
    },
  );
  useSettingsGuard(dirty, save.isPending);
  if (!q.data)
    return q.isPending ? (
      <div className="sw-loading" role="status" aria-label="Loading mobile updates" />
    ) : (
      <p role="alert">
        Could not load mobile updates. <button onClick={() => void q.refetch()}>Retry</button>
      </p>
    );
  const fleet = q.data;
  const devices = fleet.devices.filter((d) => d.platform === platform);
  function symptoms(d: MobileFleet['devices'][number]) {
    const h = d.health;
    return [
      d.approval === 'approved' &&
        (!d.seenAt || Date.now() - Date.parse(d.seenAt) > 900000) &&
        'No check-in for 15 minutes',
      h?.incident && h.incident !== 'resolved' && h.incident,
      h?.routes?.some((r) => r.primary === 'check' || r.backup === 'check') &&
        'Printer needs attention',
      h && h.waiting > 0 && 'Pending work',
      h?.printReview && 'Review print outcome',
      h && h.freeMB < 256 && 'Low storage',
      h && (!h.notifications || h.blockedChannels) && 'Notifications blocked',
      h && (h.batteryPct ?? 100) < 20 && 'Low battery',
      h && (h.signalMs ?? 0) > 3000 && 'Slow network',
    ].filter(Boolean) as string[];
  }
  const problems = devices.filter((d) => symptoms(d).length > 0);
  const categories = [...new Set(problems.flatMap(symptoms))];
  const visibleDevices = incident
    ? problems.filter((d) => incident === '*' || symptoms(d).includes(incident))
    : devices;
  const approved = devices.filter((d) => d.approval === 'approved');
  const current = fleet.releases.find((v) => v.platform === platform);
  const draft = restore ?? current;
  const options = draft?.rollout;
  const history = fleet.history.filter((h) => h.after.platform === platform);
  const status: Record<string, string> = {
    ...explain,
    current: 'Up to date',
    pending: 'Work pending',
    ready: 'Update available',
    unassigned: 'No offer',
  };
  const canLeave = () =>
    !save.isPending && (!dirty || window.confirm('Discard unsaved release settings?'));
  return (
    <>
      <div className="sw-line">
        <div className="sw-tabs">
          {['android', 'ios'].map((os) => (
            <button
              key={os}
              disabled={save.isPending}
              aria-current={platform === os ? 'page' : undefined}
              onClick={() => {
                if (platform !== os && canLeave()) {
                  load(undefined);
                  edit(false);
                  note('');
                  setPlatform(os);
                  filterIncident('');
                  save.reset();
                }
              }}
            >
              {os === 'android' ? 'Android' : 'iOS'}
            </button>
          ))}
        </div>
        <strong>{problems.length} devices need attention</strong>
        {probe.error && <p role="alert">{probe.error.message}</p>}
        <button onClick={() => navigate('access/mobile')}>Manage mobile devices</button>
      </div>
      <div className="sw-grid">
        <div className="sw-tile">
          Approved devices<strong>{approved.length}</strong>
        </div>
        <div className="sw-tile">
          Latest version<strong>{current?.latest ?? '—'}</strong>
        </div>
        <div className="sw-tile">
          At latest version
          <strong>{devices.filter((d) => !!current && d.version === current.latest).length}</strong>
        </div>
        <div className="sw-tile">
          Waiting for work to finish
          <strong>
            {
              devices.filter((d) => ['printing', 'pending', 'open_shift'].includes(d.status ?? ''))
                .length
            }
          </strong>
        </div>
      </div>

      {platform === 'android' && (
        <section className="sw-box">
          <h2>HotelQR Staff for Android</h2>
          <p>
            Native app · Pilot 42 · 3.4.1 (49). Sync pending orders and close the till before
            installing over the existing pilot. This manual download is independent of scheduled
            rollouts.
          </p>
          <div className="sw-actions">
            <a
              className="policy-secondary"
              href="https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot42-3.4.1.apk"
            >
              Download Android APK
            </a>
            <a href="https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot42-3.4.1.apk.sha256">
              View SHA-256
            </a>
          </div>
          <details>
            <summary>Managed Android tills and recovery</summary>
            <p>
              Use the staff APK on personal phones. For dedicated tills, provision HotelQR Station
              1.2 or later as device owner during enrolment on a test device. This helper requires
              separate IT setup and the same signing identity. Allow Station notifications on the
              device. Keep a recovery APK with a higher version code available.
            </p>
            <p>
              Assign the signed release with its SHA-256 and maintenance window below. Close the
              shift and clear pending work. Leave Home idle for two minutes with at least 40%
              battery and 512 MB free. Staff can defer the 60-second countdown. Verify sign-in,
              printer status and pending work after restart. If startup is unconfirmed, Station
              attempts one relaunch. If startup is still unconfirmed, it uses the approved higher
              build staged via the Android device profile, or flags the device for review.
            </p>
            <a href="https://staff.ternopildew.ltd.ng/downloads/HotelQR-Station-1.3.0.apk">
              Station installer for IT
            </a>
          </details>
        </section>
      )}
      <form
        key={platform + revision + JSON.stringify(draft)}
        className="sw-box"
        onChange={() => {
          edit(true);
          note('');
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const text = (key: string) => String(data.get(key) ?? '').trim();
          const audience = text('audience') === 'selected' ? 'selected' : 'all';
          const ids = audience === 'all' ? [] : data.getAll('device').map(String);
          if (audience === 'selected' && !ids.length) {
            note('Select an approved device for this pilot.');
            return;
          }
          if (text('start') === text('end')) {
            note('Choose different start and end times.');
            return;
          }
          const minimum = text('minimum');
          if (data.has('recovery')) {
            const newer = (version: string | null) => {
              if (
                !version ||
                !/^\d+\.\d+\.\d+$/.test(version) ||
                !/^\d+\.\d+\.\d+$/.test(text('latest'))
              )
                return false;
              const parts = version.split('.').map(Number);
              return (
                (text('latest')
                  .split('.')
                  .map((v, i) => Number(v) - parts[i]!)
                  .find((n) => n !== 0) ?? 0) > 0
              );
            };
            if (
              audience !== 'selected' ||
              minimum !== (current?.minimum ?? '0.0.0') ||
              !text('notes') ||
              !text('sha256') ||
              ids.some((id) => !newer(approved.find((d) => d.id === id)?.version ?? null))
            ) {
              note(
                'Recovery requires selected approved devices with known older versions, an unchanged hotel minimum, notes and the replacement SHA-256.',
              );
              return;
            }
          }
          if (
            !window.confirm(
              'Save ' +
                platform +
                ' policy for this hotel? The minimum version ' +
                minimum +
                ' applies to everyone on this platform, including devices outside the pilot.',
            )
          )
            return;
          void save.run({
            platform,
            minimum,
            latest: text('latest'),
            url: text('url'),
            rollout: {
              audience,
              devices: ids,
              ...(platform === 'android' && text('sha256')
                ? { sha256: text('sha256').toLowerCase() }
                : {}),
              notes: text('notes'),
              immediate: text('timing') === 'now',
              policy: {
                enabled: data.has('enabled'),
                minutes: Number(text('minutes')),
                start: text('start'),
                end: text('end'),
              },
            },
          });
        }}
      >
        <h2>Release and installation</h2>
        <p>
          The minimum version applies hotel-wide, even when offers are paused. Keep it at 0.0.0
          during a pilot. Allow staff to sync work before raising it.
        </p>
        <fieldset className="sw-mobile-fields" disabled={save.isPending}>
          <div className="sw-grid">
            <label>
              Minimum version
              <input name="minimum" required defaultValue={draft?.minimum ?? '0.0.0'} />
            </label>
            <label>
              Latest version
              <input name="latest" required defaultValue={draft?.latest} placeholder="1.1.0" />
            </label>
            {platform === 'android' && (
              <label>
                APK SHA-256
                <input
                  name="sha256"
                  placeholder="Optional for store links"
                  pattern="[a-fA-F0-9]{64}"
                  defaultValue={options?.sha256}
                />
                <small>
                  For Pilot 12 and later, use a direct HTTPS APK link with its checksum. The device
                  checks the package, version and signer before saving.
                </small>
                <input
                  aria-label="Calculate APK checksum locally"
                  type="file"
                  accept=".apk"
                  onChange={async (e) => {
                    const file = e.currentTarget.files?.[0],
                      field = e.currentTarget.form?.elements.namedItem('sha256');
                    if (file && field instanceof HTMLInputElement) {
                      field.value = '';
                      if (file.size > 200 * 1024 * 1024) {
                        note('Select an APK under 200 MB.');
                        return;
                      }
                      const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
                      field.value = Array.from(new Uint8Array(hash), (x) =>
                        x.toString(16).padStart(2, '0'),
                      ).join('');
                      note(
                        'Checksum calculated locally. Publish this same APK at the release URL.',
                      );
                    }
                  }}
                />
              </label>
            )}
            <label>
              Offer updates to
              <select
                name="audience"
                defaultValue={options?.audience ?? (current ? 'all' : 'selected')}
              >
                <option value="selected">Selected approved devices</option>
                <option value="all">All eligible devices</option>
              </select>
            </label>
          </div>
          <label>
            Approved update link
            <input
              type="url"
              required
              name="url"
              placeholder="https://…"
              defaultValue={draft?.url}
            />
          </label>
          <label>
            Release notes
            <input name="notes" maxLength={500} defaultValue={options?.notes} />
          </label>
          <div className="sw-grid">
            <label>
              Offer timing
              <select name="timing" defaultValue={options?.immediate === false ? 'window' : 'now'}>
                <option value="now">As soon as safe</option>
                <option value="window">Hotel time window</option>
              </select>
            </label>
            <label>
              Start ({fleet.timeZone})
              <input
                type="time"
                required
                name="start"
                defaultValue={options?.policy.start ?? '02:00'}
              />
            </label>
            <label>
              End ({fleet.timeZone})
              <input
                type="time"
                required
                name="end"
                defaultValue={options?.policy.end ?? '05:00'}
              />
            </label>
            <label>
              Check interval in minutes
              <input
                type="number"
                required
                min={1}
                max={120}
                name="minutes"
                defaultValue={options?.policy.minutes ?? 30}
              />
            </label>
          </div>
          <label>
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={options?.policy.enabled ?? true}
            />{' '}
            Enable optional update offers
          </label>
          <h3>Device assignments</h3>
          <p>
            Selections apply to targeted offers only. Staff confirm installation on their phone.
            Managed offers require Staff 1.0.9 or later.
          </p>
          <div className="sw-grid">
            {approved.map((d) => (
              <label key={d.id}>
                <input
                  type="checkbox"
                  name="device"
                  value={d.id}
                  defaultChecked={options?.devices.includes(d.id)}
                />{' '}
                {d.id.slice(0, 8)} · {d.version ?? 'Awaiting check-in'}
              </label>
            ))}
          </div>
          {!approved.length && <p>No approved devices for this platform.</p>}
          <div>
            {platform === 'android' && (
              <label>
                <input type="checkbox" name="recovery" /> Recovery rollout · Use a higher version
                and build number signed with the same key. Select affected devices, leave the hotel
                minimum unchanged and record the fix in release notes. Check pending work before
                installation.
              </label>
            )}
            <button type="submit">Save mobile policy</button>
          </div>
        </fieldset>
        <p role="status">{save.error?.message ?? notice}</p>
      </form>
      <section className="sw-box">
        <h2>Device check-ins</h2>
        <label>
          Incident filter{' '}
          <select value={incident} onChange={(e) => filterIncident(e.target.value)}>
            <option value="">All devices ({devices.length})</option>
            <option value="*">Needs attention ({problems.length})</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c} ({problems.filter((d) => symptoms(d).includes(c)).length})
              </option>
            ))}
          </select>
        </label>
        {platform === 'android' && (
          <details>
            <summary>Printer fleet · {visibleDevices.length} devices</summary>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', textAlign: 'left' }}>
                <thead>
                  <tr>
                    {[
                      'Device',
                      'Station',
                      'Route',
                      'Primary / backup',
                      'Paper test',
                      'Waiting',
                      'Last probe',
                    ].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleDevices.map((d) =>
                    d.health?.routes?.length ? (
                      d.health.routes.map((r) => (
                        <tr key={d.id + r.route}>
                          <td>{d.id.slice(0, 8)}</td>
                          <td>{d.health?.station ?? '—'}</td>
                          <td>{r.route}</td>
                          <td>
                            {r.primary} / {r.backup}
                          </td>
                          <td>
                            {r.confirmed == null ? '—' : r.confirmed ? 'Confirmed' : 'Required'}
                          </td>
                          <td>{d.health?.waiting}</td>
                          <td>
                            {Date.now() - r.checkedAt > 300000 ? 'Stale · ' : ''}
                            {new Date(r.checkedAt).toLocaleString()}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr key={d.id}>
                        <td>{d.id.slice(0, 8)}</td>
                        <td colSpan={6}>No recent printer probe</td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </details>
        )}
        {!visibleDevices.length ? (
          <p>{devices.length ? 'No matching incidents.' : 'No devices registered.'}</p>
        ) : (
          <div className="sw-grid">
            {visibleDevices.map((d) => (
              <article key={d.id}>
                {symptoms(d).length > 0 && <p>{symptoms(d).join(' · ')}</p>}
                <strong>
                  {d.id.slice(0, 8)} · {d.approval}
                </strong>
                <p>
                  {d.version ?? 'Unknown version'} · {status[d.status ?? ''] ?? 'Awaiting check-in'}
                </p>
                <small>
                  Target {d.target ?? '—'} · {accessDate(d.seenAt)}
                </small>
                {d.health && (
                  <>
                    <p>
                      {d.health.installation} · {d.health.freeMB} MB free · {d.health.waiting}{' '}
                      pending
                    </p>
                    <small>
                      {d.health.printReview != null && (
                        <span style={{ display: 'block' }}>
                          Battery{' '}
                          {d.health.batteryPct == null ? 'unknown' : d.health.batteryPct + '%'}{' '}
                          {d.health.powerSave ? '· Power saving' : ''} · Blocked channels{' '}
                          {d.health.blockedChannels ?? '—'} · Review prints {d.health.printReview}
                        </span>
                      )}
                      {d.health.printReview ||
                      d.health.blockedChannels ||
                      (d.health.batteryPct ?? 100) < 15 ||
                      d.health.freeMB < 256 ||
                      !d.health.notifications ? (
                        <strong style={{ display: 'block' }}>
                          Check device ·{' '}
                          {[
                            d.health.printReview ? 'Confirm paper output before reprinting' : '',
                            (d.health.batteryPct ?? 100) < 15 ? 'Connect charger' : '',
                            d.health.freeMB < 256 ? 'Low storage' : '',
                            d.health.blockedChannels || !d.health.notifications
                              ? 'Check Android notification settings'
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </strong>
                      ) : null}
                      {d.health.incident && (
                        <strong style={{ display: 'block' }}>
                          Incident · {d.health.incident} ·{' '}
                          {new Date(d.health.incidentAt!).toLocaleString()}
                        </strong>
                      )}
                      <span style={{ display: 'block' }}>
                        Server {d.health.signalMs ?? '—'} ms · Last exit {d.health.lastExit ?? '—'}{' '}
                        · Last check {d.health.probe?.result ?? '—'}
                      </span>
                      Notifications {d.health.notifications ? 'allowed' : 'off'} · Last print{' '}
                      {d.health.printMs == null ? '—' : d.health.printMs + ' ms'}
                      {d.health.p95Ms != null && <> · P95 {d.health.p95Ms} ms</>}
                      <span style={{ display: 'block' }}>
                        Last in-app push ·{' '}
                        {d.health.lastPushAt ? new Date(d.health.lastPushAt).toLocaleString() : '—'}{' '}
                        · Last opened here ·{' '}
                        {d.health.lastOpenedAt
                          ? new Date(d.health.lastOpenedAt).toLocaleString()
                          : '—'}
                      </span>
                      <span style={{ display: 'block' }}>
                        Startup {d.health.startupMs ?? '—'} ms · Unresolved{' '}
                        {d.health.unresolved ?? '—'} · Test acknowledged{' '}
                        {d.health.acknowledgedAt
                          ? new Date(d.health.acknowledgedAt).toLocaleString()
                          : '—'}
                      </span>
                      {d.health.routes?.map((r) => (
                        <span style={{ display: 'block' }} key={r.route}>
                          {r.route} · {r.primary} · Backup {r.backup} ·{' '}
                          {r.confirmed == null
                            ? ''
                            : r.confirmed
                              ? 'Paper confirmed · '
                              : 'Test required · '}
                          {new Date(r.checkedAt).toLocaleString()}
                        </span>
                      ))}
                    </small>
                  </>
                )}
                {d.approval === 'approved' && d.platform === 'android' && (
                  <>
                    <button
                      type="button"
                      disabled={probe.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            'Ask this device to reload Staff after local confirmation? Finish all sales and close the shift first.',
                          )
                        )
                          void probe.run({ id: d.id, check: 'restart' });
                      }}
                    >
                      Request safe reload
                    </button>
                    <button
                      type="button"
                      disabled={probe.isPending}
                      onClick={() => void probe.run({ id: d.id, check: 'routes' })}
                    >
                      Check printer routes
                    </button>
                  </>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
      <section className="sw-box">
        <h2>Policy history</h2>
        <p>
          Load a prior policy to review it before saving. Installed apps keep their version. Use a
          newer signed build to deliver a corrective release.
        </p>
        {!history.length && <small>No saved policies.</small>}
        {history.map((h, i) => (
          <article className="sw-line" key={h.createdAt + i}>
            <span>
              {accessDate(h.createdAt)} · {h.after.latest} · Minimum {h.after.minimum} ·{' '}
              {h.after.rollout?.policy.enabled === false
                ? 'Paused'
                : h.after.rollout?.audience === 'selected'
                  ? h.after.rollout.devices.length + ' selected'
                  : 'All eligible devices'}
            </span>
            <button
              disabled={save.isPending}
              onClick={() => {
                if (canLeave()) {
                  load(h.after);
                  increase((n) => n + 1);
                  edit(true);
                  note('Review this policy and save to apply it.');
                  document.querySelector('.sw-mobile-fields')?.scrollIntoView({ block: 'center' });
                }
              }}
            >
              Load policy
            </button>
          </article>
        ))}
        <details>
          <summary>Recent app failures</summary>
          {fleet.failures
            .filter((f) => f.after.platform === platform)
            .map((f, i) => (
              <p key={i}>
                {accessDate(f.createdAt)} · {f.after.version} · {f.after.kind}
              </p>
            ))}
        </details>
      </section>
    </>
  );
}
