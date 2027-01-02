import { useKitchenFeed } from './feed.js';
import { useRef, useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { pos } from '../../desktop/bridge.js';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { printPosOrder } from '../assisted-orders/order-document.js';
import type { Ticket } from './types.js';
import { endpoint, change, preflight, type Notice } from './centre.js';
const sessionKey = 'kitchen.auto.operator';
export function KitchenBackground({ operator }: { operator: string }) {
  const [id, site] = (sessionStorage.getItem(sessionKey) ?? '').split('|');
  if (!pos || pos.practice || id !== operator || !site) return null;
  return <Background site={site} key={site} />;
}
function Background({ site }: { site: string }) {
  useKitchenFeed(site, ['kds', site]);
  const q = useQuery({
    queryKey: ['kds', site],
    queryFn: () => api<Ticket[]>('/api/v1/staff/outlet/' + site + '/kds?routed=1'),
    refetchInterval: 4000,
    refetchIntervalInBackground: true,
  });
  return (
    <div hidden>
      <KitchenAuto
        outlet={site}
        tickets={q.data}
        autoStart
        online={!q.isError && navigator.onLine}
      />
    </div>
  );
}
export function eligible(t: Ticket, start: number) {
  return (
    !t.route &&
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
    issued: Set<string>;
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
  const updates = useQuery({
    queryKey: ['kitchen-notices', outlet, currentUser()?.id],
    enabled: active,
    queryFn: () => api<{ notices: Notice[] }>(endpoint(outlet) + '?view=prints'),
    refetchInterval: 9000,
    refetchIntervalInBackground: true,
  });
  const allowed = available && online && policy.data?.enabled && !policy.isError;
  // Server time separates newly accepted work from the backlog, even on a PC with clock drift.
  function start(operator: string, now: number) {
    const [id, site, at] = (sessionStorage.getItem(sessionKey) ?? '').split('|');
    if (id === operator && site === outlet && Number(at) > 0) now = Number(at);
    sessionStorage.setItem(sessionKey, [operator, outlet, now].join('|'));
    const issued = JSON.parse(sessionStorage.getItem(sessionKey + '.issued') || '{}') as {
      start: number;
      ids: string[];
    };
    session.current = {
      operator,
      start: now,
      issued: new Set(issued.start === now ? issued.ids : []),
      seen: new Set(issued.start === now ? issued.ids : []),
      chain: Promise.resolve(),
    };
    set(true);
    show('Automatic printing on. Accepted tickets print here. Keep Desktop signed in.');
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
      sessionStorage.removeItem(sessionKey);
      stopped.current = true;
      session.current = null;
      set(false);
      show('Printing paused. Review missed orders manually.');
      return;
    }
    for (const n of updates.data?.notices ?? []) {
      if (
        (n.state && n.state !== 'retry') ||
        Date.parse(n.created) < run.start ||
        run.seen.has(n.id)
      )
        continue;
      run.seen.add(n.id);
      run.chain = run.chain
        .then(async () => {
          if (session.current === run && currentUser()?.id === run.operator)
            await change(outlet, n);
        })
        .catch(() => show('Check amendment in Print centre.'));
    }
    for (const t of tickets ?? []) {
      if (run.seen.has(t.id) || !eligible(t, run.start)) continue;
      run.seen.add(t.id);
      run.chain = run.chain
        .then(async () => {
          if (session.current !== run || currentUser()?.id !== run.operator) return;
          let rules;
          for (let count = 0; count < 3; count++) {
            try {
              rules = await preflight(outlet);
              break;
            } catch (err) {
              if (count === 2) throw err;
              await new Promise((resolve) => setTimeout(resolve, 3500));
            }
          }
          if (session.current !== run || currentUser()?.id !== run.operator) return;
          const result = await printPosOrder(outlet, t.number, 'document=kot&autoKitchen=1', rules);
          if (!result?.startsWith('Submitted to Windows')) throw Error();
          run.issued.add(t.id);
          sessionStorage.setItem(
            sessionKey + '.issued',
            JSON.stringify({ start: run.start, ids: [...run.issued] }),
          );
          if (session.current === run) show('#' + t.number + ' submitted to Windows.');
        })
        .catch(() => {
          if (session.current === run) {
            sessionStorage.removeItem(sessionKey);
            stopped.current = true;
            session.current = null;
            set(false);
            show('Paused at #' + t.number + '. Check the printer and queue before manual reprint.');
          }
        });
    }
  }, [tickets, allowed, active, outlet, updates.data]);
  if (!available || (!allowed && !message)) return null;
  return (
    <div className="kitchen-auto-status">
      {allowed && (
        <button
          className="kitchen-button"
          type="button"
          disabled={!tickets || policy.isFetching}
          onClick={async () => {
            if (active) {
              sessionStorage.removeItem(sessionKey);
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
