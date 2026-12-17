import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Smartphone, BellRing, RefreshCw } from 'lucide-react';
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
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<MobileSession[]>(path),
    refetchInterval: 30000,
    enabled: !!propertyId,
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
      {!desktop && propertyId && <MobileReleases key={propertyId} path={path + '/releases'} />}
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
                  {desktop && (
                    <TerminalForm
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
        <div className="mobile-session-list">
          {sessions.map((session) => (
            <article key={session.id}>
              <strong>{session.user.name}</strong>
              {desktop && (
                <small>
                  {rows.find((d) => d.id === session.mobileDeviceId)?.terminal?.name ||
                    'Windows till'}{' '}
                  · {session.mobileDeviceId?.slice(0, 8)}
                </small>
              )}
              {desktop && session.pendingPrints != null && (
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
type Terminal = {
  name: string;
  printer: string;
  outletId: string;
  start: string;
  cash: boolean;
  idleLock?: boolean;
  shiftHours?: number;
  station?: string;
  channel?: string;
};
function TerminalForm({
  propertyId,
  id,
  value,
  refresh,
}: {
  propertyId: string;
  id: string;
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
      ownerApi('/api/v1/superadmin/mobile/' + propertyId + '/terminals/' + id, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    async () => {
      note('Terminal approved. Sign in again on the till.');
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
          Terminal name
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
          On a restricted till, all roles on the account must be assigned specifically to the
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
            onChange={(e) => set({ ...draft, station: e.target.value })}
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
          Keep pilot access enabled to test a beta or release candidate. The station filter applies
          to the kitchen display.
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

type MobileRelease = { platform: string; minimum: string; latest: string; url: string };
function MobileReleases({ path }: { path: string }) {
  const [platform, choose] = useState('android');
  const [saved, note] = useState('');
  const query = useQuery({
    queryKey: [path],
    queryFn: () =>
      ownerApi<{
        releases: MobileRelease[];
        failures: {
          createdAt: string;
          after: { platform: string; version: string; kind: string };
        }[];
      }>(path),
  });
  const save = useAccessMutation(
    async (v: MobileRelease) => ownerApi(path, { method: 'POST', body: JSON.stringify(v) }),
    async () => {
      await query.refetch();
      note('Update policy saved.');
    },
  );
  const row = query.data?.releases.find((v) => v.platform === platform);
  return (
    <section className="staff-panel ops-plan">
      <h2>App updates & diagnostics</h2>
      <p>
        Staff below the minimum version must update to continue. Use 0.0.0 to allow all installed
        versions.
      </p>
      {query.isError && (
        <p role="alert">
          Could not load versions. <button onClick={() => void query.refetch()}>Retry</button>
        </p>
      )}
      {query.data && (
        <form
          key={platform}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const minimum = String(data.get('minimum'));
            if (
              minimum !== '0.0.0' &&
              !window.confirm(
                'Block ' + platform + ' versions below ' + minimum + ' on the next access check?',
              )
            )
              return;
            note('');
            void save.run({
              platform,
              minimum,
              latest: String(data.get('latest')),
              url: String(data.get('url')),
            });
          }}
        >
          <fieldset
            disabled={save.isPending}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 190px),1fr))',
              gap: 14,
              border: 0,
              padding: 0,
            }}
          >
            <label>
              Platform
              <select
                value={platform}
                onChange={(e) => {
                  note('');
                  choose(e.target.value);
                }}
              >
                <option value="android">Android</option>
                <option value="ios">iOS</option>
              </select>
            </label>
            <label>
              Minimum version
              <input name="minimum" required defaultValue={row?.minimum ?? '0.0.0'} />
            </label>
            <label>
              Latest version
              <input name="latest" required defaultValue={row?.latest} placeholder="1.0.3" />
            </label>
            <label>
              Approved update link
              <input
                type="url"
                required
                name="url"
                defaultValue={row?.url}
                placeholder="https://…"
              />
            </label>
            <button className="policy-secondary">Save update policy</button>
          </fieldset>
          <p role="status">{save.error?.message ?? saved}</p>
        </form>
      )}
      <details>
        <summary>Recent app failures ({query.data?.failures.length ?? 0})</summary>
        {query.data?.failures.map((f, i) => (
          <p key={i}>
            {accessDate(f.createdAt)} · {f.after.platform} {f.after.version} · {f.after.kind}
          </p>
        ))}
      </details>
    </section>
  );
}
