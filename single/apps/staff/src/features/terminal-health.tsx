import { useOnline } from './operations/ui.js';
import { useQuery } from '@tanstack/react-query';
import { pos } from '../desktop/bridge.js';
import { read } from '../lib/order-outbox.js';
export async function terminalStatus(user: string) {
  const pending = read(user).filter((x) => !x.archived).length;
  const finance = pos
    ? (await import('../desktop/offline-ledger.js'))
        .shifts(user)
        .filter(
          (s) =>
            !s.result ||
            (!s.result.resolved && (s.result.rejected.length > 0 || s.result.variance !== 0)),
        ).length
    : 0;
  const jobs = pos ? await pos.jobs(user) : [];
  const errors = jobs.filter((x) => x.state === 'check output');
  return { pending, finance, errors };
}
export async function requireSync(user: string) {
  const { pending, finance, errors } = await terminalStatus(user);
  if (!navigator.onLine || pending || finance || errors.length)
    throw new Error(
      'Reconnect, sync outstanding orders and tills and check printer output before signing off.',
    );
}
export function Health({ user, at }: { user: string; at: number }) {
  const q = useQuery({
    queryKey: ['local-status', user],
    queryFn: () => terminalStatus(user),
    networkMode: 'always',
    refetchInterval: 5000,
    retry: false,
  });
  const online = useOnline();
  const stale = !online || Math.max(q.dataUpdatedAt, Date.now()) - at > 90000 || q.isError;
  return (
    <aside
      className="sv-health"
      role="status"
      data-alert={!!(stale || q.data?.pending || q.data?.finance || q.data?.errors.length)}
    >
      <strong>
        {stale ? 'Stale or offline · refresh before sign-off' : 'Dashboard synced'} ·{' '}
        {new Date(at).toLocaleTimeString()}
      </strong>
      {q.data && !q.isError ? (
        <>
          <span>This session · {q.data.pending} orders pending</span>
          {pos && (
            <span>
              {q.data.finance} offline tills to review · {q.data.errors.length} prints to check{' '}
              {q.data.errors
                .slice(0, 3)
                .map((x) => [x.printer, x.ref, x.reason].join(' '))
                .join(' · ')}
            </span>
          )}
        </>
      ) : (
        <span>Local queue unknown</span>
      )}
    </aside>
  );
}
