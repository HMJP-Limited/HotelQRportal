import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { ownerApi } from '../api.js';
import { useAccessMutation } from './access-ui.js';
import { PaymentLinks } from './payment-settings.js';
import { PolicyCard } from './policy-ui.js';
import type { OwnerSection } from './navigation-data.js';

type Row = {
  name: string;
  outletId: string;
  open?: string;
  active: boolean;
  revision: number;
  enabled: boolean;
  startTime: string;
  floatMinor: number;
};
type Plan = { today: string; timeZone: string; currency: string; outlets: Row[] };
export function PosDays({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: (s: OwnerSection) => void;
}) {
  const path = '/api/v1/admin/properties/' + propertyId + '/pos-days';
  const query = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<Plan>(path),
    refetchInterval: 60000,
  });
  const data = query.data;
  const [notice, setNotice] = useState('');
  const save = useAccessMutation(
    async (r: Row) =>
      ownerApi<Plan>(path, {
        method: 'PUT',
        body: JSON.stringify({
          outletId: r.outletId,
          revision: r.revision,
          enabled: r.enabled,
          startTime: r.startTime,
          floatMinor: r.floatMinor,
        }),
      }),
    async () => {
      setNotice('Opening policy saved. The scheduler checks each minute.');
      await query.refetch();
    },
  );
  return (
    <div className="owner-page admin-workspace policy-settings-page">
      <header className="staff-page__header">
        <span className="staff-eyebrow">Payment Settings</span>
        <h1>Business days</h1>
        <p>
          Choose when each outlet starts collecting cash. Cashiers still count their own floats.
        </p>
      </header>
      <div className="policy-settings studio-settings payment-settings">
        <PaymentLinks current="payments/business-days" navigate={navigate} />
        <PolicyCard
          title="Automatic opening"
          icon={Clock}
          description="If the start time has passed, opening can happen today. A previous open day must be reconciled in Finance first. Closed days never reopen automatically."
        >
          {query.isLoading ? (
            <LoadingSkeleton label="Loading schedules" />
          ) : query.isError || !data ? (
            <button onClick={() => void query.refetch()}>Retry schedules</button>
          ) : (
            <>
              <p>
                <strong>
                  {data.today} · {data.timeZone}
                </strong>{' '}
                · {data.outlets.filter((o) => o.enabled).length} of {data.outlets.length} scheduled
              </p>
              <p role="status">{save.error?.message ?? notice}</p>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))',
                  gap: 16,
                }}
              >
                {data.outlets.map((o) => (
                  <form
                    key={o.outletId + '-' + o.revision}
                    className="staff-panel"
                    style={{ padding: 18, display: 'grid', gap: 12 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      const enabled = f.has('enabled'),
                        startTime = String(f.get('startTime')),
                        floatMinor = Math.round(Number(f.get('float')) * 100);
                      if (
                        confirm(
                          enabled
                            ? 'Schedule ' +
                                o.name +
                                ' daily at ' +
                                startTime +
                                ' with ' +
                                data.currency +
                                ' ' +
                                (floatMinor / 100).toFixed(2) +
                                ' opening float? This can open today immediately.'
                            : 'Stop automatic opening for ' +
                                o.name +
                                '? Current business days stay open.',
                        )
                      ) {
                        setNotice('');
                        void save.run({ ...o, enabled, startTime, floatMinor });
                      }
                    }}
                  >
                    <h3>{o.name}</h3>
                    <span>
                      {!o.active
                        ? 'Inactive'
                        : o.open && o.open < data.today
                          ? 'Reconcile ' + o.open + ' in Finance'
                          : o.open
                            ? 'Open · ' + o.open
                            : 'No open day'}
                    </span>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <input
                        style={{ width: 20, height: 20 }}
                        type="checkbox"
                        name="enabled"
                        disabled={!o.active}
                        defaultChecked={o.enabled}
                      />
                      Open daily
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <label>
                        Local time
                        <input
                          style={{ width: '100%' }}
                          type="time"
                          required
                          name="startTime"
                          defaultValue={o.startTime}
                        />
                      </label>
                      <label>
                        Outlet float ({data.currency})
                        <input
                          style={{ width: '100%' }}
                          type="number"
                          step="0.01"
                          min="0"
                          max="21474836.47"
                          name="float"
                          required
                          defaultValue={(o.floatMinor / 100).toFixed(2)}
                        />
                      </label>
                    </div>
                    <button disabled={save.isPending} className="policy-secondary">
                      Save {o.name}
                    </button>
                  </form>
                ))}
              </div>
            </>
          )}
        </PolicyCard>
      </div>
    </div>
  );
}
