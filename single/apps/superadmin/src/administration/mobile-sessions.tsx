import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Smartphone, BellRing, RefreshCw } from 'lucide-react';
import { PosHeaderSettings } from './pos-header-settings.js';
import { ownerApi } from '../api.js';
import {
  AccessPage,
  AccessState,
  AccessMetric,
  AccessNotice,
  accessDate,
  useAccessMutation,
  type AccessNavigation,
} from './access-ui.js';

type MobileSession = {
  id: string;
  user: { name: string };
  mobilePlatform: string;
  mobileVersion: string;
  mobileDeviceId?: string;
  pendingPrints?: number | null;
  mobileSeenAt: string;
  notifications: boolean;
  idleUntil: string;
  expiresAt: string;
};

export function MobileSessions({
  desktop = false,
  propertyId,
  navigate,
}: {
  desktop?: boolean;
  propertyId: string;
  navigate: AccessNavigation;
}) {
  const path = '/api/v1/superadmin/mobile/' + propertyId;
  const [filter, show] = useState('all');
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<MobileSession[]>(path),
    refetchInterval: 30000,
    enabled: !!propertyId,
  });
  const [activity, filterActivity] = useState('');
  const history = useQuery({
    queryKey: [path, 'station-history'],
    enabled: !!propertyId && !desktop,
    queryFn: () =>
      ownerApi<
        Array<{
          id: string;
          createdAt: string;
          operator?: string;
          action: string;
          detail: string;
          device?: string;
          outlet?: string;
          test?: string;
        }>
      >(path + '/station-history'),
    refetchInterval: 30000,
  });
  const revoke = useAccessMutation(
    async (id: string) => ownerApi(path + '/' + id + '/revoke', { method: 'POST', body: '{}' }),
    async () => {
      setNotice('Session ended. The staff member must sign in again.');
      await query.refetch();
    },
  );
  const devices = useQuery({
    queryKey: [path, 'devices'],
    queryFn: () =>
      ownerApi<{
        approvedMobileOnly: boolean;
        staffDevices: {
          id: string;
          platform: string;
          terminal?: Terminal | null;
          lastUser: string;
          status: string;
          seenAt: string;
        }[];
      }>(path + '/devices'),
    enabled: !!propertyId,
    refetchInterval: 30000,
  });
  const change = useAccessMutation(
    async (data: { required: boolean } | { id: string; status: string }) =>
      ownerApi(path + '/devices', { method: 'POST', body: JSON.stringify(data) }),
    async () => {
      await devices.refetch();
      await query.refetch();
    },
  );
  const sessions = (query.data ?? []).filter((s) => (s.mobilePlatform === 'windows') === desktop);
  const rows = (devices.data?.staffDevices ?? []).filter(
    (d) => (d.platform === 'windows') === desktop,
  );
  return (
    <AccessPage
      section={desktop ? 'access/terminals' : 'access/mobile'}
      title={desktop ? 'POS Terminals' : 'Staff Mobile'}
      navigate={navigate}
      description={
        desktop
          ? 'Sign in once on the Windows till, match the code here, then approve and sign in again.'
          : 'Review active HotelQR Staff sessions for this property. End a session if a phone or tablet is missing.'
      }
    >
      {!desktop && (
        <div className="access-metrics">
          <AccessMetric
            icon={Smartphone}
            label="Mobile sessions"
            value={sessions.length}
            detail="Active Android and iOS sign-ins"
          />
          <AccessMetric
            icon={BellRing}
            label="Push registered"
            value={sessions.filter((s) => s.notifications).length}
            detail="Sessions with an alert token"
          />
        </div>
      )}
      {!desktop && propertyId && (
        <section className="staff-panel ops-plan">
          <h2>App updates &amp; diagnostics</h2>
          <a href="https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot43-3.4.2.apk">
            Download Android app · Pilot 43
          </a>
          <p>
            Manage release versions, device assignments and update history in Software &amp;
            Devices.
          </p>
          <button className="policy-secondary" onClick={() => navigate('software/mobile')}>
            Mobile updates
          </button>
          <details>
            <summary>Station history and Firebase tests</summary>
            <p>
              Review the latest 150 events. Accepted means Firebase accepted the message. Opened
              means the signed-in operator tapped the test notification. Match the test reference
              across entries.
            </p>
            <input
              type="search"
              aria-label="Filter station history"
              placeholder="Outlet, device, operator or event"
              value={activity}
              onChange={(e) => filterActivity(e.target.value)}
            />
            {history.isLoading && <p>Loading station history…</p>}
            {history.isError && (
              <button onClick={() => void history.refetch()}>Retry station history</button>
            )}
            {history.data?.length === 0 && <p>No events recorded yet.</p>}
            <div style={{ maxHeight: 420, overflow: 'auto' }}>
              <table style={{ width: '100%', textAlign: 'start' }}>
                <thead>
                  <tr>
                    {['Time', 'Outlet', 'Operator', 'Device', 'Activity', 'Result', 'Test'].map(
                      (t) => (
                        <th key={t} scope="col">
                          {t}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {history.data
                    ?.filter((e) =>
                      Object.values(e)
                        .join(' ')
                        .toLowerCase()
                        .includes(activity.trim().toLowerCase()),
                    )
                    .map((e) => (
                      <tr key={e.id}>
                        <td>{new Date(e.createdAt).toLocaleString()}</td>
                        <td>{e.outlet}</td>
                        <td>{e.operator}</td>
                        <td>{e.device?.slice(-8)}</td>
                        <td>{e.action.replace('station.', '')}</td>
                        <td>{e.detail}</td>
                        <td>{e.test?.slice(-8)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      )}
      {desktop && propertyId && (
        <PosHeaderSettings
          key={propertyId}
          propertyId={propertyId}
          terminals={
            devices.isSuccess ? rows.filter((row) => row.status === 'approved') : undefined
          }
        />
      )}
      <section className="staff-panel ops-plan">
        <h2>Device approval</h2>
        <p>
          {desktop
            ? 'Match the code displayed on the physical till before approving.'
            : 'Match the device code with the person signing in.'}{' '}
          Approval applies to this installation. Blocking ends its staff sessions. Web sign-in is
          separate.
        </p>
        <AccessState
          error={devices.error}
          loading={devices.isPending}
          retry={() => void devices.refetch()}
        />
        {devices.data && (
          <>
            {!desktop && (
              <button
                className="policy-secondary"
                disabled={change.isPending}
                onClick={() => {
                  const required = !devices.data.approvedMobileOnly;
                  if (
                    window.confirm(
                      required
                        ? 'End unapproved sessions and require device approval for mobile sign-in?'
                        : 'Allow new installations to sign in without approval?',
                    )
                  )
                    void change.run({ required });
                }}
              >
                {devices.data.approvedMobileOnly
                  ? 'Allow new devices'
                  : 'Require approved devices only'}
              </button>
            )}
            <p role="status">
              {desktop || devices.data.approvedMobileOnly
                ? 'Approval required'
                : 'New devices allowed'}{' '}
              · {change.error?.message}
            </p>
            <div className="mobile-session-list">
              {desktop && !rows.length && <p>No terminals have requested access.</p>}
              {rows.map((d) => (
                <article key={d.id}>
                  <strong>
                    {d.platform} · {d.id.slice(0, 8)}
                  </strong>
                  <span>{d.lastUser}</span>
                  <small>
                    {accessDate(d.seenAt)} · {d.status}
                  </small>
                  {(desktop || d.platform === 'android') && (
                    <TerminalForm
                      android={!desktop}
                      templates={rows
                        .filter((v) => v.platform === 'android' && v.id !== d.id && v.terminal)
                        .map((v) => v.terminal!)}
                      key={d.id + JSON.stringify(d.terminal)}
                      id={d.id}
                      value={d.terminal}
                      propertyId={propertyId}
                      refresh={async () => {
                        await devices.refetch();
                        await query.refetch();
                      }}
                    />
                  )}
                  {(desktop ? ['blocked'] : ['approved', 'blocked'])
                    .filter((status) => d.status !== status)
                    .map((status) => (
                      <button
                        key={status}
                        className="policy-secondary"
                        disabled={change.isPending}
                        onClick={() => {
                          if (
                            window.confirm('Set device ' + d.id.slice(0, 8) + ' to ' + status + '?')
                          )
                            void change.run({ id: d.id, status });
                        }}
                      >
                        {status === 'approved' ? 'Approve' : 'Block'}
                      </button>
                    ))}
                </article>
              ))}
            </div>
          </>
        )}
      </section>
      <section className="staff-panel ops-plan">
        <h2>Signed-in devices</h2>
        <p>
          Updates every 30 seconds. Ending a session also stops its order alerts. Staff permissions
          and other sessions stay unchanged.
        </p>
        <button
          className="policy-secondary"
          disabled={query.isFetching}
          onClick={() => {
            void query.refetch();
            void devices.refetch();
          }}
        >
          <RefreshCw size={15} /> Refresh
        </button>
        <AccessNotice notice={notice} error={revoke.error?.message} />
        <AccessState
          error={query.error}
          loading={query.isPending}
          retry={() => void query.refetch()}
        />
        {query.isSuccess && !sessions.length && (
          <AccessState>No staff sessions are active.</AccessState>
        )}
        {!desktop && (
          <label>
            Station health
            <small aria-live="polite">
              {sessions.length} signed in ·{' '}
              {sessions.filter((s) => (s.pendingPrints ?? 0) > 0).length} with pending prints ·{' '}
              {sessions.filter((s) => !s.notifications).length} without alerts ·{' '}
              {sessions.filter((s) => Date.now() - Date.parse(s.mobileSeenAt) > 900000).length}{' '}
              overdue
            </small>
            <select value={filter} onChange={(e) => show(e.target.value)}>
              <option value="all">All active sessions</option>
              <option value="queue">Print queue needs review</option>
              <option value="push">Notifications unavailable</option>
              <option value="old">Last contact over 15 minutes ago</option>
            </select>
            <small>
              Counts include queued prints and work awaiting confirmation at last check-in. Verify
              at the station before restarting or updating.
            </small>
          </label>
        )}
        <div className="mobile-session-list">
          {sessions
            .filter(
              (s) =>
                desktop ||
                filter === 'all' ||
                (filter === 'queue'
                  ? (s.pendingPrints ?? 0) > 0
                  : filter === 'push'
                    ? !s.notifications
                    : Date.now() - Date.parse(s.mobileSeenAt) > 900000),
            )
            .map((session) => (
              <article key={session.id}>
                <strong>{session.user.name}</strong>
                {desktop && (
                  <small>
                    {rows.find((d) => d.id === session.mobileDeviceId)?.terminal?.name ||
                      'Windows till'}{' '}
                    · {session.mobileDeviceId?.slice(0, 8)}
                  </small>
                )}
                {session.pendingPrints != null && (
                  <small>Prints to check · {session.pendingPrints}</small>
                )}
                <span>
                  {desktop ? 'Windows' : session.mobilePlatform === 'ios' ? 'iOS' : 'Android'} · v
                  {session.mobileVersion}
                </span>
                {!desktop && (
                  <small>{session.notifications ? 'Alerts registered' : 'Alerts off'}</small>
                )}
                <small>Last sync · {accessDate(session.mobileSeenAt)}</small>
                <small>Idle lock · {accessDate(session.idleUntil)}</small>
                <small>Sign-in ends · {accessDate(session.expiresAt)}</small>
                <button
                  className="policy-secondary"
                  disabled={revoke.isPending}
                  onClick={() => {
                    if (window.confirm('End this session for ' + session.user.name + '?')) {
                      setNotice('');
                      void revoke.run(session.id);
                    }
                  }}
                >
                  End session
                </button>
              </article>
            ))}
        </div>
      </section>
    </AccessPage>
  );
}
type PrintRoute = {
  outletId: string;
  route: string;
  address: string;
  backup: string;
  model: string;
  silent: boolean;
  prep?: boolean;
  calibration?: { dots: number; density: number; feed: number; cut: boolean };
};
type Terminal = {
  routes?: PrintRoute[];
  kiosk?: boolean;
  operations?: {
    layout: 'auto' | 'mobile' | 'tablet' | 'pos';
    retrySeconds: number;
    attempts: number;
    orderHours: number;
    printMinutes: number;
    delayMinutes: number;
  };
  name: string;
  printer: string;
  outletId: string;
  start: string;
  cash: boolean;
  idleLock?: boolean;
  shiftHours?: number;
  station?: string;
  rescue?: { target: string; version: string; pilot: number; sha: string };
  lockStation?: boolean;
  channel?: string;
};
function TerminalForm({
  android,
  templates,
  propertyId,
  id,
  value,
  refresh,
}: {
  propertyId: string;
  id: string;
  android: boolean;
  templates: Terminal[];
  value?: Terminal | null;
  refresh: () => Promise<void>;
}) {
  const [draft, set] = useState<Terminal>(
    value ?? { name: '', printer: '', outletId: '', start: '', cash: false },
  );
  const [saved, note] = useState('');
  const outlets = useQuery({
    queryKey: ['terminal-outlets', propertyId],
    queryFn: () =>
      ownerApi<{ id: string; name: string }[]>(
        '/api/v1/superadmin/properties/' + propertyId + '/equipment',
      ),
  });
  const save = useAccessMutation(
    async (data: Terminal) =>
      ownerApi(
        '/api/v1/superadmin/mobile/' + propertyId + (android ? '/android/' : '/terminals/') + id,
        {
          method: 'POST',
          body: JSON.stringify(
            android
              ? {
                  name: data.name,
                  outletId: data.outletId,
                  start: data.start,
                  station: data.station,
                  lockStation: data.lockStation,
                  rescue: data.rescue,
                  cash: data.cash,
                  kiosk: !!data.kiosk,
                  operations: data.operations,
                  routes: data.routes ?? [],
                }
              : data,
          ),
        },
      ),
    async () => {
      note('Approved. Sign in again on the device.');
      await refresh();
    },
  );
  return (
    <details className="terminal-form">
      <summary>{value?.name || 'Configure and approve'}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (confirm('Approve this terminal and end its current sessions?')) {
            note('');
            void save.run(draft);
          }
        }}
      >
        <label>
          Device name
          <input
            required
            value={draft.name}
            maxLength={50}
            onChange={(e) => set({ ...draft, name: e.target.value })}
          />
        </label>
        <label>
          Outlet restriction
          <select
            value={draft.outletId}
            onChange={(e) => set({ ...draft, outletId: e.target.value })}
          >
            <option value="">Use staff assignments</option>
            {outlets.data?.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <small>
          On a restricted device, all roles on the account must be assigned specifically to the
          selected outlet.
        </small>
        <label>
          Start workspace
          <select value={draft.start} onChange={(e) => set({ ...draft, start: e.target.value })}>
            {Object.entries({
              '': 'Automatic',
              '/': 'Overview',
              '/assisted-orders': 'Order',
              '/assisted-orders/table-checks': 'Tables',
              '/assisted-orders/cashier': 'Cashier',
              '/runner': 'Runner',
              '/kds': 'Kitchen or bar',
              '/finance': 'Finance',
              '/reports': 'Reports',
              '/manager': 'Manager',
            }).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Kitchen display station
          <select
            value={draft.station ?? 'all'}
            onChange={(e) =>
              set({
                ...draft,
                station: e.target.value,
                lockStation: e.target.value === 'all' ? false : draft.lockStation,
              })
            }
          >
            {Object.entries({
              all: 'All stations',
              general: 'General',
              hot: 'Hot kitchen',
              cold: 'Cold kitchen',
              bar: 'Bar',
              pastry: 'Pastry',
            }).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {android ? (
          <>
            <label>
              <input
                type="checkbox"
                checked={!!draft.lockStation}
                disabled={
                  !draft.lockStation &&
                  (!draft.outletId || !draft.station || draft.station === 'all')
                }
                onChange={(e) => set({ ...draft, lockStation: e.target.checked })}
              />{' '}
              Lock preparation to this station · Pilot 25
              <small>
                Select an outlet and one station. Use only its matching kitchen or bar route. Each
                station receives its own ticket. A supervisor handles whole orders shared across
                stations.
              </small>
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!draft.kiosk}
                onChange={(e) => set({ ...draft, kiosk: e.target.checked })}
              />
              Request Android screen pinning at sign-in
            </label>
            <small>
              Requires Pilot 13 or later. Staff must approve pinning unless managed by the hotel.
              The starting station is a filter unless locked.
            </small>
            <fieldset style={{ minWidth: 0, gridColumn: '1/-1' }}>
              <legend>Forward recovery · HotelQR Station 1.2</legend>
              <label>
                <input
                  type="checkbox"
                  checked={!!draft.rescue}
                  onChange={(e) =>
                    set({
                      ...draft,
                      rescue: e.target.checked
                        ? { target: '', version: '', pilot: 25, sha: '' }
                        : undefined,
                    })
                  }
                />{' '}
                Pre-stage a replacement for a managed update
              </label>
              {draft.rescue && (
                <>
                  <small>
                    Use only a tested higher build in Staff downloads. If the target fails two
                    startup checks, Station attempts the replacement once. This does not downgrade
                    or erase data.
                  </small>
                  {(['target', 'version', 'pilot', 'sha'] as const).map((k) => (
                    <label key={k}>
                      {
                        {
                          target: 'Update being protected (x.y.z)',
                          version: 'Replacement version (x.y.z)',
                          pilot: 'Replacement pilot number',
                          sha: 'Replacement SHA-256',
                        }[k]
                      }
                      <input
                        required
                        type={k === 'pilot' ? 'number' : 'text'}
                        value={draft.rescue![k]}
                        onChange={(e) =>
                          set({
                            ...draft,
                            rescue: {
                              ...draft.rescue!,
                              [k]:
                                k === 'pilot'
                                  ? Number(e.target.value)
                                  : e.target.value.trim().toLowerCase(),
                            },
                          })
                        }
                      />
                    </label>
                  ))}
                </>
              )}
            </fieldset>
            <fieldset style={{ minWidth: 0, gridColumn: '1/-1' }}>
              <legend>Android workspace and queue limits</legend>
              <label>
                <input
                  type="checkbox"
                  checked={!!draft.operations}
                  onChange={(e) =>
                    set({
                      ...draft,
                      operations: e.target.checked
                        ? {
                            layout: 'auto',
                            retrySeconds: 30,
                            attempts: 3,
                            orderHours: 8,
                            printMinutes: 5,
                            delayMinutes: 15,
                          }
                        : undefined,
                    })
                  }
                />
                Manage operations on this device
              </label>
              <small>
                Upgrade to Pilot 17 first. Earlier versions cannot sign in with these limits.
                Automatic retries apply only before a document reaches a printer.
              </small>
              {draft.operations && (
                <div
                  style={{
                    display: 'grid',
                    gap: 12,
                    gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,190px),1fr))',
                  }}
                >
                  <label>
                    Order workspace
                    <select
                      value={draft.operations.layout}
                      onChange={(e) =>
                        set({
                          ...draft,
                          operations: {
                            ...draft.operations!,
                            layout: e.target.value as NonNullable<Terminal['operations']>['layout'],
                          },
                        })
                      }
                    >
                      <option value="auto">Automatic</option>
                      <option value="mobile">Phone</option>
                      <option value="tablet">Tablet</option>
                      <option value="pos">Compact POS</option>
                    </select>
                  </label>
                  {(
                    [
                      ['retrySeconds', 'Initial print retry in seconds', 10, 120],
                      ['attempts', 'Print attempts', 1, 5],
                      ['printMinutes', 'Resume printing within minutes', 1, 15],
                      ['orderHours', 'Offline order lifetime in hours', 1, 8],
                      ['delayMinutes', 'Order alert after minutes', 1, 90],
                    ] as const
                  ).map(([field, label, min, max]) => (
                    <label key={field}>
                      {label}
                      <input
                        type="number"
                        required
                        min={min}
                        max={max}
                        step="1"
                        value={draft.operations![field] || ''}
                        onChange={(e) =>
                          set({
                            ...draft,
                            operations: { ...draft.operations!, [field]: Number(e.target.value) },
                          })
                        }
                      />
                      <small>
                        {min}–{max}
                      </small>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            {templates.length > 0 && (
              <label>
                Copy settings from another device
                <select
                  value=""
                  onChange={(e) => {
                    const src = templates[Number(e.target.value)];
                    if (
                      e.target.value &&
                      src &&
                      confirm(
                        'Replace this draft with the selected settings? The original device remains active.',
                      )
                    )
                      set({ ...src, name: draft.name });
                  }}
                >
                  <option value="">Select a profile</option>
                  {templates.map((v, i) => (
                    <option key={i} value={i}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <h3>Outlet printers</h3>
            <small>
              Use a private LAN address and port such as 192.168.1.30:9100. Pilot 14 also accepts a
              paired Bluetooth ID (bt:01:23:45:67:89:AB), a USB ID (usb:123:456) or sunmi. Find the
              ID in Print centre → Printers on the tablet. Unassigned routes use this device’s local
              settings. Match backup paper and model. Local backup IDs require Pilot 15.
            </small>
            {draft.routes?.map((row, i) => {
              const width = row.model === '58' ? 384 : row.model === '76' ? 512 : 576;
              const c = row.calibration;
              const change = (patch: Partial<PrintRoute>) =>
                set({
                  ...draft,
                  routes: draft.routes!.map((v, n) => (n === i ? { ...v, ...patch } : v)),
                });
              return (
                <fieldset key={i}>
                  <legend>Printer {i + 1}</legend>
                  <label>
                    Outlet
                    <select
                      required
                      value={row.outletId}
                      onChange={(e) => change({ outletId: e.target.value })}
                    >
                      <option value="">Choose outlet</option>
                      {outlets.data
                        ?.filter((o) => !draft.outletId || o.id === draft.outletId)
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Route
                    <select value={row.route} onChange={(e) => change({ route: e.target.value })}>
                      <option value="receipt">Receipt</option>
                      <option value="kitchen">Kitchen</option>
                      <option value="bar">Bar</option>
                    </select>
                  </label>
                  <label>
                    Printer preset
                    <select
                      value={row.model}
                      onChange={(e) => change({ model: e.target.value, calibration: undefined })}
                    >
                      {['58', '76', '80', 'xp80'].map((k) => (
                        <option key={k} value={k}>
                          {k === 'xp80' ? 'Xprinter XP-80' : 'ESC/POS ' + k + ' mm'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Primary printer address or ID
                    <input
                      required
                      value={row.address}
                      onChange={(e) => change({ address: e.target.value.trim() })}
                    />
                  </label>
                  <label>
                    Backup printer address or ID (optional)
                    <input
                      value={row.backup}
                      onChange={(e) => change({ backup: e.target.value.trim() })}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={row.silent}
                      onChange={(e) =>
                        change({
                          silent: e.target.checked,
                          prep: e.target.checked ? row.prep : false,
                        })
                      }
                    />
                    Send without a prompt after testing both printers
                  </label>
                  {row.route !== 'receipt' && (
                    <label>
                      <input
                        type="checkbox"
                        checked={!!row.prep && row.silent}
                        disabled={!row.silent}
                        onChange={(e) => change({ prep: e.target.checked })}
                      />
                      Automatic preparation tickets on Pilot 25. Dedicated kiosk tills can opt into
                      background printing while signed in and unlocked. Use the server gateway for
                      unattended printing. Confirm test tickets on each printer every eight hours.
                      Only new or released orders from the last ten minutes qualify. Keep Kitchen
                      open and the device unlocked. Uses the hotel’s automatic rules and stops when
                      a server printer gateway is configured.
                    </label>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      checked={!!c}
                      onChange={(e) =>
                        change({
                          calibration: e.target.checked
                            ? { dots: width, density: 160, feed: 3, cut: true }
                            : undefined,
                        })
                      }
                    />
                    Manage calibration · Pilot 16+
                  </label>
                  {c && (
                    <fieldset>
                      <legend>Thermal output</legend>
                      <label>
                        Printable dots
                        <select
                          value={c.dots}
                          onChange={(e) =>
                            change({ calibration: { ...c, dots: Number(e.target.value) } })
                          }
                        >
                          {Array.from(
                            { length: 1 + (width - 320) / 8 },
                            (_, n) => width - 8 * n,
                          ).map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Density · {c.density}
                        <input
                          type="range"
                          min={110}
                          max={210}
                          value={c.density}
                          onChange={(e) =>
                            change({ calibration: { ...c, density: Number(e.target.value) } })
                          }
                        />
                      </label>
                      <label>
                        Feed lines · {c.feed}
                        <input
                          type="range"
                          min={1}
                          max={10}
                          value={c.feed}
                          onChange={(e) =>
                            change({ calibration: { ...c, feed: Number(e.target.value) } })
                          }
                        />
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={c.cut}
                          onChange={(e) => change({ calibration: { ...c, cut: e.target.checked } })}
                        />
                        Automatic cutter
                      </label>
                      <small>
                        Applied at next sign-in. Test both rolls before service. Changing this
                        profile resets the local adjustment.
                      </small>
                    </fieldset>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      set({ ...draft, routes: draft.routes!.filter((_, n) => n !== i) })
                    }
                  >
                    Remove route
                  </button>
                </fieldset>
              );
            })}
            <button
              type="button"
              onClick={() =>
                set({
                  ...draft,
                  routes: [
                    ...(draft.routes ?? []),
                    {
                      outletId: draft.outletId,
                      route: 'receipt',
                      address: '',
                      backup: '',
                      model: '80',
                      silent: false,
                    },
                  ],
                })
              }
            >
              Add printer
            </button>
          </>
        ) : (
          <>
            {' '}
            <label>
              Allowed desktop builds
              <select
                value={draft.channel ?? 'pilot'}
                onChange={(e) => set({ ...draft, channel: e.target.value })}
              >
                <option value="pilot">Pilot and stable</option>
                <option value="stable">Stable only</option>
              </select>
            </label>
            <small>
              Keep pilot access enabled to test a beta or release candidate. The station filter
              applies to the kitchen display.
            </small>
            <label>
              Security &amp; sessions
              <select
                value={draft.idleLock ? 'portal' : 'shift'}
                onChange={(e) => set({ ...draft, idleLock: e.target.value === 'portal' })}
              >
                <option value="shift">Manual lock during shift</option>
                <option value="portal">Use staff portal idle and login limits</option>
              </select>
            </label>
            {!draft.idleLock && (
              <label>
                Maximum shift session (hours)
                <input
                  type="number"
                  min={1}
                  max={24}
                  required
                  value={draft.shiftHours ?? 24}
                  onChange={(e) => set({ ...draft, shiftHours: Number(e.target.value) })}
                />
              </label>
            )}
            <small>
              Manual lock keeps this approved Windows till signed in during quiet periods. Press F12
              before leaving it. Each operator signs in separately. Changes end current sessions.
            </small>
            <label>
              Windows receipt printer
              <input
                placeholder="Default: Xprinter XP-80"
                maxLength={220}
                value={draft.printer}
                onChange={(e) => set({ ...draft, printer: e.target.value })}
              />
            </label>
          </>
        )}{' '}
        <label>
          <input
            type="checkbox"
            checked={draft.cash}
            onChange={(e) => set({ ...draft, cash: e.target.checked })}
          />{' '}
          Allow offline cash order queue
        </label>
        <small>Queued orders require a server confirmation before preparation or settlement.</small>
        <button disabled={save.isPending || !outlets.isSuccess} className="policy-secondary">
          Save and approve
        </button>
        <AccessNotice error={save.error?.message || outlets.error?.message} notice={saved} />
      </form>
    </details>
  );
}
