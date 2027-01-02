import { SplitHistory } from './split-history.js';
import { Labels, labelMatch, type Flags } from './kitchen/labels.js';
import { useKitchenFeed } from './kitchen/feed.js';
import { OrderTimes } from '../features/order-times';
import { elapsed } from './shared-bill.js';
import { canSee } from '../lib/portal-policy.js';
import { currentUser } from '../lib/auth.js';
import { ReasonField } from '@hotelqr/report-ui';
import { SplitSales } from './split-sales.js';
import { useNavigate, useRouterState, useRouter } from '@tanstack/react-router';
import { useSplitStation } from './split-receiver.js';
import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { List, LayoutGrid, ChefHat, ArrowRight, Wine, RotateCw, ArrowLeft } from 'lucide-react';
import { api } from '../lib/api.js';
import { pos } from '../desktop/bridge.js';
import './preparation.css';
export type Ticket = Flags & {
  transaction?: {
    currency: import('@hotelqr/contracts').CurrencyCode;
    rate?: string | null;
    items: number;
    vat: number;
    service: number;
    tip: number;
    credit: number;
    total: number;
    due: number;
  };
  level: number;
  managedPrint?: boolean;
  seconds: number;
  archived_at: string | null;
  waiting_since: string | null;
  accepted_at: string | null;
  ready_at: string | null;
  source: string;
  order_id: string;
  orderStatus: string;
  delta?: string[];
  late?: boolean;
  id: string;
  destination: string;
  origin: string;
  receiving: string;
  number: string;
  dailyNumber?: string;
  section: 'food' | 'drinks';
  stage: string;
  incoming?: boolean;
  work: boolean;
  auto: boolean;
  manage: boolean;
  issue: string | null;
  change: string;
  print_state: string;
  revision: number;
  location: string;
  placedAt: string;
  paidAt?: string | null;
  clockState?: string;
  postedAt?: string | null;
  lines: {
    qty: number;
    amount?: number;
    options: string[];
    notes: string;
    name: string;
    allergens: string[];
  }[];
};
const next: Record<string, string> = { waiting: 'accept', accepted: 'prepare', preparing: 'ready' };
export async function renderPortion(t: Ticket, operator: string, repeat: boolean) {
  const { receiptMoney } = await import('../../../api/src/order/receipt-pdf.js');
  const { renderLocal, templateFor } = await import('../desktop/print-template.js');
  const { api } = await import('../lib/api.js');
  const template = await api<import('../desktop/print-template.js').Templates>(
    '/api/v1/staff/mobile/printing/' + t.destination + '/templates',
  );
  const kind = t.section === 'food' ? 'kot' : 'bot';
  const o = { id: t.destination, propertyId: template.propertyId, nameI18n: { en: t.receiving } };
  const style = templateFor(template, o, kind);
  const share = kind === 'kot' ? t.transaction : undefined;
  const bytes = (
    await renderLocal(template, o, currentUser()?.name ?? '', {
      kind,
      number: t.number,
      ...(share && {
        currency: share.currency,
        vatRate: share.rate,
        adjustedMinor: share.credit ? String(share.credit) : undefined,
        totals: {
          itemsSubtotal: String(share.items),
          ofWhichVat: String(share.vat),
          serviceCharge: String(share.service),
          gratuity: String(share.tip),
          total: String(share.total + share.credit),
        },
      }),
      dailyNumber: t.dailyNumber,
      badge: t.change + ' / v' + t.revision,
      copy: repeat,
      at: t.executiveRequestedAt ?? t.placedAt,
      paidAt: t.paidAt,
      paymentStatus: t.postedAt
        ? 'Room posting'
        : t.clockState === 'Paid'
          ? 'Unavailable'
          : t.clockState,
      destination: t.location,
      notices: [
        'From ' + t.origin,
        ...(t.delta?.length ? ['CHANGES', ...t.delta, 'CURRENT TOTAL ITEMS'] : []),
      ],
      items: t.lines.map((l) => ({ ...l, qty: l.qty })),
      lines: share
        ? [
            ...(t.clockState !== 'Executive' && share.total > share.due
              ? ['Settled ' + receiptMoney(String(share.total - share.due), share.currency)]
              : []),
            ...(share.due > 0
              ? ['Balance outstanding ' + receiptMoney(String(share.due), share.currency)]
              : []),
          ]
        : [],
    })
  ).slice().buffer as ArrayBuffer;
  if (currentUser()?.id !== operator) throw Error('Sign in before printing.');
  return { bytes, style, template, kind };
}
export async function printTicket(t: Ticket, operator: string, repeat: boolean, auto: boolean) {
  const { bytes, style, template, kind } = await renderPortion(t, operator, repeat);
  if (!pos) throw Error('Open this queue on the receiving desktop to print.');
  const ref = t.number + '-' + (t.section === 'food' ? 'KOT' : 'BOT') + '-v' + t.revision;
  const result = await pos.print(
    bytes,
    ref,
    t.destination,
    operator,
    repeat ? undefined : 'ticket:' + t.id + ':' + t.revision,
    template.zone,
    { kind, repeat, manual: !auto, embedded: repeat ? 1 : style.copies, rules: template.rules },
  );
  if (!result || /cancel|already sent|failed/i.test(result))
    throw Error('Print unconfirmed. Check the printer before reprinting.');
}
export function Preparation({
  property,
  user,
  playOnce,
  page = false,
  initialMode = 'all',
}: {
  property: string;
  user: string;
  playOnce?: (key: string) => void;
  page?: boolean;
  initialMode?: string;
}) {
  const [history, showHistory] = useState(initialMode === 'all');
  const viewer = currentUser();
  const showSales = !!viewer && canSee(viewer, '/split-actions', property);
  const navigate = useNavigate();
  const router = useRouter();
  const onPage = useRouterState({ select: (s) => s.location.pathname.startsWith('/split-') });
  const { fixed, station, choose, auto, printAt } = useSplitStation(property, user);
  const viewKey = 'hotelqr.split.view.' + property + '.' + user;
  const [layout, setLayout] = useState(() => {
    try {
      return localStorage.getItem(viewKey) === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const [mode, changeMode] = useState(initialMode),
    [search, find] = useState(''),
    [day, date] = useState('');
  const path = '/api/v1/staff/pos-operations/' + property + '/tickets';
  const params = new URLSearchParams();
  if (station) params.set('receiver', station);
  if (day) params.set('day', day);
  const board = useQuery({
    queryKey: ['preparation', property, user, station, day],
    refetchIntervalInBackground: true,
    queryFn: ({ signal }) =>
      api<{
        enabled: boolean;
        bound?: string;
        tickets: Ticket[];
        outlets: { id: string; name: string }[];
      }>(path + '?' + params, { signal }),
    refetchInterval: (q) => (day ? false : q.state.data?.enabled ? 5000 : 45000),
    retry: false,
    gcTime: 0,
  });
  const sites = board.data?.outlets ?? [];
  const bound = board.data?.bound;
  const target = bound || station || (sites.length === 1 ? sites[0]?.id : '');
  const configured = sites.some((s) => s.id === target);
  const [operator, activeSite, printStart] = (
    sessionStorage.getItem('kitchen.auto.operator') ?? ''
  ).split('|');
  const kitchenSite =
    operator === user && sites.some((s) => s.id === activeSite) ? activeSite : undefined;
  const receiver =
    bound || (auto === target ? auto : '') || (!page ? kitchenSite : undefined) || '';
  useKitchenFeed(day ? '' : receiver, ['preparation', property, user, station, day]);
  const [message, tell] = useState(''),
    [busy, lock] = useState(false),
    working = useRef(false);
  const [reasons, write] = useState<Record<string, string>>({});
  const tickets = board.data?.tickets ?? [];
  const cross = tickets.filter((t) => t.source !== t.destination);
  const arrivals = cross.filter(
    (t) =>
      ((configured && t.destination === target && t.incoming) || (t.manage && t.level >= 2)) &&
      (t.stage === 'waiting' || t.stage === 'cancelled'),
  );
  const [dismissed, dismiss] = useState('');
  const levelText = [
    'Incoming split order',
    'Still waiting',
    'Supervisor review',
    'Manager review',
    'Management escalation',
  ];
  const identity = arrivals
    .map((t) => t.id + ':' + t.revision + ':' + t.stage + ':' + t.level)
    .sort()
    .join('|');
  const latest = arrivals
    .slice()
    .sort((a, b) => a.level - b.level)
    .at(-1);
  useEffect(() => {
    if (!page && !board.error && board.isFetchedAfterMount && playOnce)
      for (const t of arrivals)
        playOnce('prep:' + t.id + ':' + t.revision + ':' + t.stage + ':' + t.level);
  }, [identity, board.error, board.isFetchedAfterMount, playOnce, page]);
  const view = () => {
    dismiss(identity);
    void navigate({ to: '/split-orders', search: { propertyId: property } });
  };
  const ListBox = layout === 'list' ? 'tbody' : 'div',
    Entry = layout === 'list' ? 'tr' : 'article',
    Cell = layout === 'list' ? 'td' : 'div',
    Presentation = layout === 'list' ? 'table' : 'div';
  const [stage, setStage] = useState('all');
  const [oldest, sortOldest] = useState(true);
  const matches = tickets
    .filter((t) => {
      if (mode === 'local') return t.source === t.destination;
      if (t.source === t.destination) return false;
      if (mode === 'incoming') return t.destination === target;
      if (mode === 'outgoing') return t.source === target;
      return true;
    })
    .filter(
      (t) =>
        labelMatch(search, { ...t, split: t.source !== t.destination, status: t.stage }) ??
        [
          t.number,
          t.dailyNumber,
          t.location,
          t.origin,
          t.receiving,
          t.stage,
          ...t.lines.map((l) => l.name),
        ]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => (oldest ? 1 : -1) * (Date.parse(a.placedAt) - Date.parse(b.placedAt)));
  const stages = ['all', 'waiting', 'accepted', 'preparing', 'ready', 'issue', 'cancelled'];
  const escalated = (t: Ticket) =>
    t.level >= 2 && !t.archived_at && !['ready', 'cancelled'].includes(t.stage);
  const priority = matches
    .filter(escalated)
    .sort((a, b) => b.level - a.level || b.seconds - a.seconds);
  const shown =
    stage === 'priority' ? priority : matches.filter((t) => stage === 'all' || t.stage === stage);
  async function act(t: Ticket, action: string, reason?: string) {
    if (working.current) return;
    if (['reprint', 'reset', 'issue'].includes(action)) {
      reason = reasons[t.id]?.trim();
      if (!reason || reason.length < 5) {
        tell('Enter a reason of at least 5 characters first.');
        return;
      }
    }
    working.current = true;
    lock(true);
    tell('');
    const send = (type: string) =>
      api(path + '/' + t.id, {
        method: 'POST',
        body: JSON.stringify({ action: type, revision: t.revision, reason }),
      });
    try {
      await send(action);
      if (reason) write((prev) => ({ ...prev, [t.id]: '' }));
      if (action === 'claim' || action === 'auto_claim' || action === 'reprint') {
        try {
          await printTicket(t, user, action === 'reprint', action === 'auto_claim');
        } catch (e) {
          await send('failed');
          throw e;
        }
        await send('sent');
        tell('Submitted to Windows. Check printed output.');
      }
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Refresh before retrying.');
    } finally {
      await board.refetch();
      working.current = false;
      lock(false);
    }
  }
  useEffect(() => {
    if (
      page ||
      !pos ||
      pos.practice ||
      !receiver ||
      busy ||
      board.isError ||
      (message && !message.startsWith('Submitted'))
    )
      return;
    const t = cross.find(
      (t) =>
        t.work &&
        t.auto &&
        (bound ||
          auto === receiver ||
          (t.section === 'food' && Date.parse(t.accepted_at ?? '') >= Number(printStart))) &&
        t.destination === receiver &&
        t.print_state === 'pending' &&
        (t.section !== 'food' || ['accepted', 'preparing'].includes(t.stage)),
    );
    if (t) void act(t, 'auto_claim');
  }, [receiver, board.dataUpdatedAt, busy, page]);
  if (!page) {
    if (!board.data?.enabled) return null;
    return (
      <>
        {!onPage &&
          latest &&
          identity !== dismissed &&
          !board.error &&
          createPortal(
            <aside className="prep-arrival" role="status">
              <button onClick={view}>
                <b>
                  {latest.stage === 'cancelled'
                    ? 'Split ticket cancelled'
                    : levelText[latest.level || 0]}{' '}
                  · {latest.receiving}
                </b>
                <span>
                  #{latest.number} · {latest.origin} · {latest.location}
                </span>
                <strong>View split orders ({arrivals.length}) →</strong>
              </button>
              <button aria-label="Dismiss ticket alert" onClick={() => dismiss(identity)}>
                ×
              </button>
            </aside>,
            document.body,
          )}
        <button
          type="button"
          className="staff-shell-icon prep-trigger"
          aria-label={'Split orders · ' + arrivals.length + ' alerts'}
          title={
            configured
              ? 'Split orders · ' + sites.find((s) => s.id === target)?.name
              : 'Split orders · Choose a receiving outlet'
          }
          onClick={view}
        >
          <ChefHat size={20} />
          {!!arrivals.length && <b>{arrivals.length}</b>}
        </button>
      </>
    );
  }
  if (history)
    return (
      <SplitHistory
        path={path}
        user={user}
        sites={sites}
        bound={bound}
        preferred={kitchenSite || target}
        error={board.error}
        loading={board.isLoading}
        queue={() => showHistory(false)}
      />
    );
  return (
    <main className="prep-board" aria-label="Split orders">
      <header>
        {initialMode === 'all' && <button onClick={() => showHistory(true)}>Split report</button>}
        <ChefHat />
        <h2>
          {mode === 'incoming'
            ? 'Incoming orders'
            : mode === 'outgoing'
              ? 'Outgoing orders'
              : 'Preparation queue'}
        </h2>
        {showSales && <SplitSales property={property} initialDay={day} />}
        <span className="split-tag">{day ? 'History · Read only' : 'Live queue'}</span>
        <div className="ticket-display" role="group" aria-label="Ticket layout">
          {(['list', 'grid'] as const).map((view) => (
            <button
              type="button"
              key={view}
              aria-pressed={view === layout}
              onClick={() => {
                setLayout(view);
                try {
                  localStorage.setItem(viewKey, view);
                } catch {
                  /* Keep this session's choice. */
                }
              }}
            >
              {view === 'list' ? <List size={16} /> : <LayoutGrid size={16} />}
              {view === 'list' ? 'List' : 'Grid'}
            </button>
          ))}
        </div>
        <button onClick={() => void board.refetch()}>
          <RotateCw size={15} /> Refresh
        </button>
        <button
          onClick={() =>
            router.history.canGoBack() ? router.history.back() : void navigate({ to: '/' })
          }
        >
          <ArrowLeft size={15} /> Back
        </button>
      </header>
      <div className="queue-guide">
        <strong>
          {day
            ? 'Viewing history'
            : mode === 'outgoing'
              ? 'Track orders sent to another outlet'
              : mode === 'incoming'
                ? 'Orders to prepare here'
                : 'Preparation tickets'}
        </strong>
        <span>
          {day
            ? 'Clear the date to return to live orders.'
            : mode === 'outgoing'
              ? 'Check the receiving outlet and preparation status.'
              : 'Check the items and notes. Use the next action on each ticket when available.'}
        </span>
        <button onClick={() => sortOldest(!oldest)}>
          {oldest ? 'Oldest first' : 'Newest first'}
        </button>
      </div>
      <div className="split-controls">
        <label>
          Alert outlet
          <select
            disabled={!!bound || !!fixed || sites.length < 2}
            value={configured ? target : ''}
            onChange={(e) => {
              choose(e.target.value);
              setStage('all');
              tell('');
            }}
          >
            <option value="" disabled>
              Choose an outlet
            </option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Order route
          <select
            value={mode}
            onChange={(e) => {
              changeMode(e.target.value);
              setStage('all');
            }}
          >
            <option value="all">All splits ({cross.length})</option>
            <option disabled={!configured} value="incoming">
              Received here
            </option>
            <option disabled={!configured} value="outgoing">
              Sent from here
            </option>
            <option value="local">Local preparation</option>
          </select>
        </label>
        <label>
          Find a ticket
          <input
            type="search"
            placeholder="Order, ID, room or item"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        <label>
          History date
          <input
            type="date"
            value={day}
            onChange={(e) => {
              date(e.target.value);
              setStage('all');
            }}
          />
        </label>
        {day && (
          <button
            onClick={() => {
              date('');
              setStage('all');
            }}
          >
            Live queue
          </button>
        )}
      </div>
      {board.isPending ? (
        <p>Loading tickets…</p>
      ) : board.isError ? (
        <p role="alert">Queue unavailable. Refresh before preparing food or drinks.</p>
      ) : (
        <>
          {!configured && sites.length > 0 && (
            <p className="split-notice">
              Choose the receiving outlet for this device to enable alerts. Viewing other outlets
              does not change where alerts go.
            </p>
          )}
          <nav className="ticket-stages" aria-label="Filter by ticket status">
            {(priority.length > 0 || stage === 'priority') && (
              <button
                className="ticket-priority"
                aria-pressed={stage === 'priority'}
                onClick={() => setStage(stage === 'priority' ? 'all' : 'priority')}
              >
                Attention required <strong>{priority.length}</strong>
              </button>
            )}
            {stages.map((key) => (
              <button key={key} aria-pressed={stage === key} onClick={() => setStage(key)}>
                {
                  {
                    all: 'All orders',
                    waiting: 'New',
                    accepted: 'Accepted',
                    preparing: 'In progress',
                    ready: 'Ready',
                    issue: 'Issues',
                    cancelled: 'Cancelled',
                  }[key]
                }{' '}
                <strong>
                  {key === 'all' ? matches.length : matches.filter((t) => t.stage === key).length}
                </strong>
              </button>
            ))}
          </nav>
          {pos &&
            !day &&
            configured &&
            !bound &&
            (receiver || cross.some((t) => t.work && t.auto && t.destination === target)) && (
              <label className="ticket-auto-print">
                <input
                  type="checkbox"
                  checked={!!receiver}
                  onChange={(e) => {
                    tell('');
                    printAt(e.target.checked ? target || '' : '');
                  }}
                />{' '}
                Automatically print incoming split tickets here for this session
              </label>
            )}
          {bound && (
            <p role="status">
              Automatic printing assigned here · {sites.find((o) => o.id === bound)?.name}
            </p>
          )}
          {message && <p role="status">{message}</p>}
          {!shown.length && (
            <p>
              {!configured && (mode === 'incoming' || mode === 'outgoing')
                ? 'Choose an outlet above to view these tickets.'
                : 'No matching tickets.'}
            </p>
          )}
          <div className="split-tickets" data-layout={layout}>
            <Presentation>
              {layout === 'list' && (
                <thead>
                  <tr>
                    <th>Ticket &amp; route</th>
                    <th>Items</th>
                    <th>Preparation &amp; actions</th>
                  </tr>
                </thead>
              )}
              <ListBox>
                {shown.map((t) => (
                  <Entry key={t.id} data-stage={t.stage} data-urgent={escalated(t)}>
                    <Cell className="ticket-summary">
                      <div className="ticket-heading">
                        <strong>{t.location}</strong>
                        <span className="split-tag">
                          {t.archived_at
                            ? 'Archived'
                            : t.stage === 'waiting'
                              ? 'New order'
                              : t.stage}
                        </span>
                      </div>
                      <div className="ticket-route">
                        {t.section === 'food' ? (
                          <ChefHat aria-label="Kitchen" size={18} />
                        ) : (
                          <Wine aria-label="Bar" size={18} />
                        )}
                        <span>{t.origin}</span>
                        <ArrowRight aria-label="to" size={16} />
                        <b>{t.receiving}</b>
                      </div>
                      <div className="ticket-identifiers">
                        <span>
                          #{t.number}
                          {t.dailyNumber && (
                            <b>
                              <span className="record-label">Record ID:</span> {t.dailyNumber}
                            </b>
                          )}
                        </span>
                        <Labels row={{ ...t, split: t.source !== t.destination }} />
                        <OrderTimes order={t} zone="Africa/Lagos" />
                      </div>
                      {t.issue && <p className="ticket-alert">{t.issue}</p>}
                      {!day && t.late && (
                        <p className="ticket-alert" role="alert">
                          Waiting {elapsed(t.seconds)} · {levelText[t.level]}
                        </p>
                      )}
                      {!!t.delta?.length && (
                        <div className="split-notice">
                          <b>Changes</b>
                          {t.delta.map((item, i) => (
                            <div key={i}>{item}</div>
                          ))}
                        </div>
                      )}
                    </Cell>
                    <Cell>
                      <ul className="ticket-items">
                        {t.lines.map((l, i) => (
                          <li key={i}>
                            <b>{l.qty} ×</b>
                            <div>
                              <strong>{l.name}</strong>
                              {!!l.options.length && <div>{l.options.join(' · ')}</div>}
                              {l.notes && <div>Note · {l.notes}</div>}
                              {!!l.allergens.length && (
                                <strong className="ticket-alert">
                                  Allergens · {l.allergens.join(', ')}
                                </strong>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </Cell>
                    <Cell className="ticket-actions">
                      {showSales && !t.archived_at && t.order_id && (
                        <SplitSales
                          property={property}
                          order={t.order_id}
                          label="View bill & actions"
                        />
                      )}
                      <div className="ticket-meta">
                        <span>
                          {t.section === 'food' ? 'Kitchen' : 'Bar'} · {t.change} · v{t.revision}
                        </span>
                        <span>Print · {t.print_state}</span>
                      </div>
                      {!day && !t.work && (
                        <small>Tracking only · {t.receiving} handles preparation</small>
                      )}
                      {!day && t.work && (
                        <fieldset disabled={busy || board.isError}>
                          {next[t.stage] && (
                            <>
                              <button onClick={() => void act(t, next[t.stage])}>
                                {next[t.stage] === 'ready' ? 'Mark ready' : next[t.stage]}
                              </button>
                              <button className="ticket-issue" onClick={() => void act(t, 'issue')}>
                                Report issue
                              </button>
                            </>
                          )}
                          {t.manage && t.stage === 'issue' && (
                            <button onClick={() => void act(t, 'reset')}>
                              Resolve &amp; reopen
                            </button>
                          )}
                          {pos && (
                            <button
                              className="ticket-print"
                              onClick={() => {
                                if (t.print_state === 'pending') void act(t, 'claim');
                                else void act(t, 'reprint');
                              }}
                            >
                              {t.print_state === 'pending' ? 'Print ticket' : 'Reprint'}
                            </button>
                          )}
                          {(next[t.stage] ||
                            t.stage === 'issue' ||
                            (pos && t.print_state !== 'pending')) && (
                            <ReasonField
                              category="preparation"
                              maxLength={200}
                              aria-label="Reason"
                              placeholder="Reason for issue, resolution or reprint"
                              value={reasons[t.id] ?? ''}
                              onValueChange={(reasonText) =>
                                write({ ...reasons, [t.id]: reasonText })
                              }
                            />
                          )}
                        </fieldset>
                      )}
                    </Cell>
                  </Entry>
                ))}
              </ListBox>
            </Presentation>
          </div>
        </>
      )}
    </main>
  );
}
