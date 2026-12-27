import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Store, CalendarCheck, CalendarDays, AlertTriangle, WifiOff } from 'lucide-react';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { ownerApi } from '../api.js';
import { useAccessMutation } from './access-ui.js';
import { PaymentTop } from './payment-settings.js';
import { Metric } from './paystack-workspace.js';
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
  const queries = useQueryClient();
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
    <div className="owner-page admin-workspace policy-settings-page payment-surface">
      <div className="policy-settings studio-settings payment-settings">
        <PaymentTop
          current="payments/business-days"
          navigate={navigate}
          title="Business days"
          description="Schedule cash collection by outlet and reconcile uploaded shifts."
          status={data ? data.today + ' · ' + data.timeZone : 'Schedules'}
          enabled={!!data}
          fetching={query.isFetching || save.isPending}
          refresh={() => {
            void query.refetch();
            void queries.invalidateQueries({ queryKey: [path + '/offline'] });
          }}
        >
          {data && (
            <div className="collection-stats">
              <Metric
                icon={Store}
                name="Outlets"
                value={data.outlets.length}
                hint="At this hotel"
                open={() => document.getElementById('day-schedules')?.scrollIntoView()}
              />
              <Metric
                icon={CalendarDays}
                name="Scheduled"
                value={data.outlets.filter((o) => o.enabled).length}
                hint="Automatic opening"
                open={() => document.getElementById('day-schedules')?.scrollIntoView()}
              />
              <Metric
                icon={CalendarCheck}
                name="Open today"
                value={data.outlets.filter((o) => o.open === data.today).length}
                hint="Current business day"
                open={() =>
                  (
                    document.querySelector('.day-open') ?? document.getElementById('day-schedules')
                  )?.scrollIntoView()
                }
              />
              <Metric
                icon={AlertTriangle}
                name="Overdue"
                value={data.outlets.filter((o) => o.open && o.open < data.today).length}
                hint="Prior days still open"
                open={() =>
                  (
                    document.querySelector('.day-overdue') ??
                    document.getElementById('day-schedules')
                  )?.scrollIntoView()
                }
              />
            </div>
          )}
        </PaymentTop>
        {data && <OfflineReviews key={path} path={path + '/offline'} outlets={data.outlets} />}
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
              {(save.error || notice) && (
                <p role={save.error ? 'alert' : 'status'}>{save.error?.message ?? notice}</p>
              )}
              <div id="day-schedules" className="day-schedules">
                {data.outlets.map((o) => (
                  <form
                    key={o.outletId + '-' + o.revision}
                    className={
                      o.open && o.open < data.today
                        ? 'day-overdue'
                        : o.open === data.today
                          ? 'day-open'
                          : ''
                    }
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
                    <span className="day-status">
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

type OfflineReview = {
  id: string;
  outletId: string;
  day: string;
  cashier: string;
  terminal: string | null;
  expected: number;
  counted: number;
  status: string;
  reason?: string;
  rejected: number;
  entries: { number: string; method: string; amount: number; suffix?: string }[];
};
const naira = (v: number) =>
  '₦' + (v / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function OfflineReviews({ path, outlets }: { path: string; outlets: Row[] }) {
  const query = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<OfflineReview[]>(path),
    refetchInterval: 60000,
  });
  const [notice, setNotice] = useState('');
  const review = useAccessMutation(
    async (body: { batch: string; reason: string; reviewed: boolean }) =>
      ownerApi(path, { method: 'PUT', body: JSON.stringify(body) }),
    async () => {
      setNotice('Review recorded. No payments or cash movements were posted.');
      await query.refetch();
    },
  );
  return (
    <PolicyCard
      title="Offline shift reconciliation"
      icon={WifiOff}
      description="Up to 100 uploaded shifts, pending first. Cashiers verify payments on the originating POS. Check all terminals before closing the day. Disconnected tills may still have unsent records."
    >
      <p role="status">{review.error?.message ?? notice}</p>
      {query.isError ? (
        <button onClick={() => void query.refetch()}>Retry offline shifts</button>
      ) : !query.data ? (
        <LoadingSkeleton label="Loading shifts" />
      ) : !query.data.length ? (
        <p className="day-empty">No shifts uploaded yet.</p>
      ) : (
        query.data.map((row) => (
          <details
            key={row.id + row.status}
            style={{ padding: '14px 0', borderTop: '1px solid var(--staff-line)' }}
          >
            <summary style={{ cursor: 'pointer' }}>
              <strong>{row.status}</strong> · {row.day} ·{' '}
              {outlets.find((o) => o.outletId === row.outletId)?.name ?? 'Archived outlet'} ·{' '}
              {row.terminal || 'POS'} · {row.cashier} · {row.entries.length} entries
            </summary>
            <p>
              Expected cash {naira(row.expected)} · Counted {naira(row.counted)} · Variance{' '}
              {naira(row.counted - row.expected)} · Rejected {row.rejected}
            </p>
            {row.reason && <p>{row.reason}</p>}
            <table style={{ width: '100%', textAlign: 'left' }}>
              <thead>
                <tr>
                  <th>Bill</th>
                  <th>Method</th>
                  <th>Reference</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {row.entries.map((e, i) => (
                  <tr key={i}>
                    <td>{e.number}</td>
                    <td>{e.method}</td>
                    <td>{e.suffix ? '…' + e.suffix : '—'}</td>
                    <td>{naira(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {row.status === 'Pending' && (
              <details>
                <summary style={{ cursor: 'pointer', marginTop: 12 }}>
                  Resolve a duplicate or exception
                </summary>
                <form
                  style={{ display: 'grid', gap: 12, padding: 12 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const reason = String(new FormData(e.currentTarget).get('reason')).trim();
                    if (
                      confirm(
                        'Finish this shift without posting any payments? This cannot be undone.',
                      )
                    )
                      void review.run({ batch: row.id, reviewed: true, reason });
                  }}
                >
                  <p>
                    Only use after Finance has accounted for every payment separately. This
                    permanently prevents the entire batch from posting. It does not close a separate
                    online till.
                  </p>
                  <label>
                    Finance review notes
                    <input
                      required
                      name="reason"
                      minLength={10}
                      maxLength={200}
                      placeholder="How each payment was accounted for"
                    />
                  </label>
                  <label>
                    <input type="checkbox" required /> I checked all entries and the cash count with
                    Finance.
                  </label>
                  <button className="policy-secondary" disabled={review.isPending}>
                    Resolve without posting
                  </button>
                </form>
              </details>
            )}
          </details>
        ))
      )}
    </PolicyCard>
  );
}
