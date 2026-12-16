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
  mobileSeenAt: string;
  notifications: boolean;
  idleUntil: string;
  expiresAt: string;
};

export function MobileSessions({
  propertyId,
  navigate,
}: {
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
      setNotice('Mobile session ended. The staff member must sign in again.');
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
  const sessions = query.data ?? [];
  return (
    <AccessPage
      section="access/mobile"
      title="Staff mobile"
      navigate={navigate}
      description="Review active HotelQR Staff sessions for this property. End a session if a phone or tablet is missing."
    >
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
      <section className="staff-panel ops-plan">
        <h2>Device approval</h2>
        <p>
          Match the device code with the person signing in. Approval applies to this installation.
          Blocking ends its mobile sessions. Web sign-in is separate.
        </p>
        <AccessState
          error={devices.error}
          loading={devices.isPending}
          retry={() => void devices.refetch()}
        />
        {devices.data && (
          <>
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
            <p role="status">
              {devices.data.approvedMobileOnly ? 'Approval required' : 'New devices allowed'} ·{' '}
              {change.error?.message}
            </p>
            <div className="mobile-session-list">
              {devices.data.staffDevices.map((d) => (
                <article key={d.id}>
                  <strong>
                    {d.platform} · {d.id.slice(0, 8)}
                  </strong>
                  <span>{d.lastUser}</span>
                  <small>
                    {accessDate(d.seenAt)} · {d.status}
                  </small>
                  {['approved', 'blocked']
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
          onClick={() => void query.refetch()}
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
          <AccessState>No staff mobile sessions are active.</AccessState>
        )}
        <div className="mobile-session-list">
          {sessions.map((session) => (
            <article key={session.id}>
              <strong>{session.user.name}</strong>
              <span>
                {session.mobilePlatform === 'ios' ? 'iOS' : 'Android'} · v{session.mobileVersion}
              </span>
              <small>{session.notifications ? 'Alerts registered' : 'Alerts off'}</small>
              <small>Last sync · {accessDate(session.mobileSeenAt)}</small>
              <small>Idle lock · {accessDate(session.idleUntil)}</small>
              <small>Sign-in ends · {accessDate(session.expiresAt)}</small>
              <button
                className="policy-secondary"
                disabled={revoke.isPending}
                onClick={() => {
                  if (window.confirm('End this mobile session for ' + session.user.name + '?')) {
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
