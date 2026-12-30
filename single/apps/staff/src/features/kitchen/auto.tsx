import { useRef, useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { pos } from '../../desktop/bridge.js';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { printPosOrder } from '../assisted-orders/order-document.js';
import type { Ticket } from './types.js';
export function eligible(t: Ticket, start: number) {
  return (
    !t.printJob &&
    ['placed', 'accepted', 'preparing'].includes(t.status) &&
    Date.parse(t.releaseAt ?? t.placedAt) >= start &&
    t.items.some((i) => i.outletMenuItem.kitchenStation !== 'bar')
  );
}
export function KitchenAuto({
  outlet,
  tickets,
  online,
}: {
  outlet: string;
  tickets?: Ticket[];
  online: boolean;
}) {
  const available = !!pos && !pos.practice;
  const policy = useQuery({
    queryKey: ['kds-printing', outlet],
    enabled: available,
    queryFn: () =>
      api<{ enabled: boolean; now: number }>(`/api/v1/staff/outlet/${outlet}/kds-printing`),
    refetchInterval: 15000,
  });
  const [active, set] = useState(false),
    [message, show] = useState('');
  const session = useRef<{
    start: number;
    seen: Set<string>;
    operator: string;
    chain: Promise<void>;
  } | null>(null);
  useEffect(
    () => () => {
      session.current = null;
    },
    [],
  );
  const allowed = online && policy.data?.enabled && !policy.isError;
  useEffect(() => {
    const run = session.current;
    if (!active || !run) return;
    if (!allowed || currentUser()?.id !== run.operator) {
      session.current = null;
      set(false);
      show('Printing paused. Review missed orders manually.');
      return;
    }
    for (const t of tickets ?? []) {
      if (run.seen.has(t.id) || !eligible(t, run.start)) continue;
      run.seen.add(t.id);
      run.chain = run.chain
        .then(async () => {
          if (session.current !== run || currentUser()?.id !== run.operator) return;
          const result = await printPosOrder(outlet, t.number, 'document=kot&autoKitchen=1');
          if (!result?.startsWith('Submitted to Windows')) throw Error();
          if (session.current === run) show('#' + t.number + ' submitted to Windows.');
        })
        .catch(() => {
          if (session.current === run) {
            session.current = null;
            set(false);
            show('Paused at #' + t.number + '. Check the printer and queue before manual reprint.');
          }
        });
    }
  }, [tickets, allowed, active, outlet]);
  if (!available || (!allowed && !message)) return null;
  return (
    <div>
      {allowed && (
        <button
          className="kitchen-button"
          type="button"
          disabled={!tickets || policy.isFetching}
          onClick={async () => {
            if (active) {
              session.current = null;
              set(false);
              show('Automatic printing stopped.');
              return;
            }
            const operator = currentUser()?.id,
              check = await policy.refetch();
            if (!operator || !check.data?.enabled || check.isError) return;
            session.current = {
              operator,
              start: check.data.now,
              seen: new Set(tickets?.map((t) => t.id)),
              chain: Promise.resolve(),
            };
            set(true);
            show('New tickets only. Keep Kitchen open on this PC.');
          }}
        >
          {active
            ? 'Stop automatic kitchen printing'
            : 'Start automatic kitchen printing on this PC'}
        </button>
      )}
      <span role="status">{message}</span>
    </div>
  );
}
