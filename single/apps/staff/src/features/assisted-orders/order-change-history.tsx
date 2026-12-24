import './order-actions.css';
import { useInfiniteQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import './order-change-history.css';

export function ModifiedOrderLabel({ modified }: { modified?: boolean }) {
  return modified ? <span className="order-modified-label">Modified</span> : null;
}

type Entry = {
  id: string;
  title: string;
  at: string;
  by: string;
  reason?: string | null;
  revision?: number;
  changes: { label: string; before?: string; after?: string }[];
};

export function OrderChangeHistory({
  propertyId,
  orderId,
  view,
  zone,
}: {
  propertyId: string;
  orderId: string;
  view: 'all' | 'history' | 'till';
  zone: string;
}) {
  const [open, show] = useState(false);
  const query = useInfiniteQuery({
    queryKey: ['order-changes', currentUser()?.id, view, propertyId, orderId],
    enabled: open,
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api<{ entries: Entry[]; next?: number }>(
        '/api/v1/staff/assisted-orders/' +
          view +
          '/' +
          propertyId +
          '/' +
          orderId +
          '/changes?page=' +
          pageParam,
        { signal },
      ),
    getNextPageParam: (page) => page.next,
    retry: false,
  });
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const entries = query.data?.pages.flatMap(({ entries }) => entries) ?? [];
  return (
    <details className="order-change-history" onToggle={(event) => show(event.currentTarget.open)}>
      <summary>
        <History size={16} aria-hidden /> Change history
      </summary>
      {open && query.isPending && <p role="status">Loading change history…</p>}
      {query.isError && (
        <p role="alert">
          Change history could not be loaded.{' '}
          <button type="button" className="ops-button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </p>
      )}
      {query.isSuccess && !entries.length && <p>No changes have been recorded for this order.</p>}
      {entries.map((entry) => (
        <article key={entry.id} className="order-change-entry">
          <header>
            <strong>{entry.title}</strong>
            {entry.revision !== undefined && <small>Revision {entry.revision}</small>}
          </header>
          <small className="order-change-who">
            {entry.by} · <time dateTime={entry.at}>{time.format(new Date(entry.at))}</time>
          </small>
          {entry.reason && (
            <p>
              <strong>Reason</strong> {entry.reason}
            </p>
          )}
          {entry.changes.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th scope="col">Change</th>
                  <th scope="col">Before</th>
                  <th scope="col">After</th>
                </tr>
              </thead>
              <tbody>
                {entry.changes.map((change, index) => (
                  <tr key={index}>
                    <th scope="row">{change.label}</th>
                    <td>{change.before ?? '—'}</td>
                    <td>{change.after ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </article>
      ))}
      {query.hasNextPage && (
        <button
          type="button"
          className="ops-button"
          disabled={query.isFetching}
          onClick={() => void query.fetchNextPage()}
        >
          Older changes
        </button>
      )}
    </details>
  );
}
