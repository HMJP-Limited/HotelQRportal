import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.js';

type Period = {
  name: string;
  from: string;
  to: string;
  day: string;
  source: string;
  start: number;
  end: number;
  endDays?: number;
};
type Schedule = {
  today: string;
  zone: string;
  outlets: {
    id: string;
    name: string;
    periods: Period[];
    current: Period | null;
    previous: Period | null;
    off: string[];
    ambiguous: string[];
  }[];
};
export function useMyShifts(property: string | undefined, user: string) {
  return useQuery({
    queryKey: ['my-shifts', property, user],
    queryFn: () => api<Schedule>('/api/v1/staff/properties/' + property + '/my-shifts'),
    enabled: !!property,
    retry: false,
    refetchInterval: 30000,
    staleTime: 10000,
    gcTime: 0,
  });
}
export function periodLabel(w: Period) {
  const days = w.endDays ?? Number(w.to < w.from);
  return (
    w.name +
    ' · ' +
    w.day +
    ' · ' +
    w.from +
    ' – ' +
    w.to +
    (days ? ' (+' + days + (days === 1 ? ' day)' : ' days)') : '')
  );
}
export function MyShifts({ property, user }: { property: string; user: string }) {
  const q = useMyShifts(property, user);
  const s = q.data;
  return (
    <details style={{ padding: '12px 18px', borderBottom: '1px solid var(--staff-line)' }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
        My shifts {s?.outlets.some((o) => o.current) ? ' · On schedule' : ''}
      </summary>
      {q.isError ? (
        <p>
          Schedule unavailable. <button onClick={() => void q.refetch()}>Retry</button>
        </p>
      ) : !s ? (
        <p>Checking shifts…</p>
      ) : (
        <>
          <p>Next 7 days · {s.zone}</p>
          {!s.outlets.length && <p>No assigned outlets.</p>}
          {s.outlets.map((o) => (
            <details key={o.id} style={{ paddingBlock: 6 }}>
              <summary style={{ cursor: 'pointer' }}>
                <strong>{o.name}</strong>
                <br />
                {o.current
                  ? periodLabel(o.current)
                  : o.off.includes(s.today)
                    ? 'Day off'
                    : 'No current shift'}
              </summary>
              {o.ambiguous.length > 0 && (
                <p>Ask your manager to review the schedule for {o.ambiguous.join(', ')}.</p>
              )}
              {o.periods
                .filter((w) => w.day >= s.today && w.start !== o.current?.start)
                .map((w) => (
                  <p key={w.start}>
                    {periodLabel(w)}
                    <br />
                    <small>{w.source}</small>
                  </p>
                ))}
              {o.off
                .filter((day) => day > s.today)
                .map((day) => (
                  <p key={day}>{day} · Day off</p>
                ))}
            </details>
          ))}
        </>
      )}
    </details>
  );
}
