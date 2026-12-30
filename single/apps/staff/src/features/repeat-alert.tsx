import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { describeMatch, type Match } from '../lib/repeat-check.js';
import { pos } from '../desktop/bridge.js';
export function RepeatAlert({
  property,
  id,
  number,
}: {
  property: string;
  id: string;
  number: string;
}) {
  const user = currentUser()?.id;
  const [state, set] = useState('');
  const matches = useQuery({
    queryKey: ['related-orders', property, user, id],
    queryFn: () => api<Match[]>('/api/v1/staff/assisted-orders/related/' + encodeURIComponent(id)),
    enabled: !!user && !pos?.practice && navigator.onLine,
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  if (!matches.data?.length) return null;
  const rows = matches.data;
  return (
    <aside
      role="note"
      style={{
        background: '#fff3d8',
        color: '#553500',
        padding: 12,
        borderLeft: '4px solid #ce7800',
        marginBlock: 8,
        borderRadius: 6,
        overflowWrap: 'anywhere',
      }}
    >
      <strong>Possible duplicate · {rows.length} related</strong>
      <p>
        Check the original ticket and payment before collecting. Use the normal payment controls
        only for a verified sale.
      </p>
      {rows.map((row) => (
        <p key={row.id}>{describeMatch(row)}</p>
      ))}
      <button
        type="button"
        className="ops-button"
        disabled={state === 'Sending…' || state === 'Sent for review'}
        onClick={async () => {
          if (
            !window.confirm(
              'Ask a supervisor to review ' +
                number +
                ' as a possible duplicate? This does not void or pay either bill.',
            )
          )
            return;
          set('Sending…');
          try {
            await api('/api/v1/staff/support/' + property + '/requests', {
              method: 'POST',
              body: JSON.stringify({
                kind: 'void',
                orderNumber: number,
                reason: (
                  '[Duplicate] Verify ' +
                  number +
                  ' against ' +
                  rows.map((x) => x.number).join(', ') +
                  ' before any void.'
                ).slice(0, 500),
              }),
            });
            set('Sent for review');
          } catch (e) {
            set(e instanceof Error ? e.message : 'Request failed');
          }
        }}
      >
        Request supervisor review
      </button>{' '}
      <span role="status">{state}</span>
    </aside>
  );
}
