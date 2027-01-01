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
    ['accepted', 'preparing'].includes(t.status) &&
    Date.parse(t.acceptedAt ?? '') >= start &&
    t.items.some((i) => i.outletMenuItem.kitchenStation !== 'bar')
  );
}
export function KitchenAuto({
  outlet,
  tickets,
  autoStart,
  online,
}: {
  outlet: string;
  tickets?: Ticket[];
  autoStart: boolean;
  online: boolean;
}) {
  const available = !!pos && !pos.practice;
  const policy = useQuery({
    queryKey: ['kds-printing', outlet, currentUser()?.id],
    refetchOnMount: 'always',
    refetchIntervalInBackground: true,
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
  const stopped = useRef(false);
  useEffect(
    () => () => {
      session.current = null;
    },
    [],
  );
  const allowed = available && online && policy.data?.enabled && !policy.isError;
  // Server time separates newly accepted work from the backlog, even on a PC with clock drift.
  function start(operator: string, now: number) {
    session.current = { operator, start: now, seen: new Set(), chain: Promise.resolve() };
    set(true);
    show('Automatic printing on. Accepted tickets print here. Keep Kitchen open.');
  }
  useEffect(() => {
    const operator = currentUser()?.id;
    if (
      autoStart &&
      allowed &&
      operator &&
      !stopped.current &&
      !session.current &&
      policy.isFetchedAfterMount &&
      policy.data
    )
      start(operator, policy.data.now);
  }, [autoStart, allowed, policy.isFetchedAfterMount, policy.data]);

  useEffect(() => {
    const run = session.current;
    if (!active || !run) return;
    if (!allowed || currentUser()?.id !== run.operator) {
      stopped.current = true;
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
            stopped.current = true;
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
              stopped.current = true;
              session.current = null;
              set(false);
              show('Automatic printing stopped.');
              return;
            }
            const operator = currentUser()?.id,
              check = await policy.refetch();
            if (!operator || !check.data?.enabled || check.isError) return;
            if (operator === currentUser()?.id) start(operator, check.data.now);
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
