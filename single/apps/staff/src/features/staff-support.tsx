import {
  Check,
  CircleHelp,
  Clock,
  FileCheck2,
  MessageSquareText,
  ReceiptText,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { pos } from '../desktop/bridge.js';
import { api } from '../lib/api.js';
import { assistance } from '../lib/assistance.js';
import { canSee } from '../lib/portal-policy.js';
import { currentUser } from '../lib/auth.js';
import { TransactionPanel } from './transactions.js';
import './staff-support.css';

type Kind = 'void' | 'executive';
export type SupportMode = 'chat' | 'requests' | 'reminders';
export type SupportDraft = { kind: Kind; number: string; reason: string };
type Action = 'completed' | 'declined' | 'withdrawn';
type Config = {
  chat: boolean;
  reminders: boolean;
  voidRequests: boolean;
  executiveRequests: boolean;
};
type Request = {
  id: string;
  number: string;
  kind: Kind;
  reason: string;
  state: 'open' | Action;
  createdAt: string;
  decidedAt?: string;
  decision?: string;
  mine: boolean;
  review: boolean;
  reviewedByMe?: boolean;
  canAct: boolean;
  canComplete?: boolean;
  outletId?: string;
  outlet: string;
};
type Reminder = {
  id: string;
  number: string;
  outletId: string;
  outlet: string;
  amountMinor: number;
  currency: string;
  cashier: boolean;
  cash: boolean;
  placedAt: string;
};
type Inbox = { requests: Request[]; reminders: Reminder[] };
type Answer = {
  answer: string;
  source: 'guide' | 'ai';
  action: Kind | null;
  topic?: string | null;
};
const supportTitle = {
  chat: 'Help chat',
  requests: 'Support requests',
  reminders: 'Balance follow-up',
};
const supportDescription = {
  chat: 'Find the steps and pages you can use in your staff workspace.',
  requests: 'Send order requests and review the ones routed to you.',
  reminders: 'Follow up outstanding balances for orders you can see.',
};
type Launch = { property?: string; draft?: SupportDraft };
const eventName = 'staff-support:open';
const titles: Record<Kind, string> = { void: 'Request void', executive: 'Request Executive order' };
const base = (property: string) => '/api/v1/staff/support/' + property;

export function openStaffSupport(detail: Launch = {}) {
  window.dispatchEvent(new CustomEvent<Launch>(eventName, { detail }));
}

export function useSupportConfig(property: string, user?: string, online = true) {
  return useQuery({
    queryKey: ['staff-support-access', user, property],
    queryFn: () => api<Config>(base(property)),
    enabled: !!property && !!user && online && !pos?.practice && !assistance,
    retry: false,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
}

function useSupportInbox(p: string, user: string, available: boolean) {
  return useQuery({
    queryKey: ['staff-support-inbox', user, p],
    enabled: available,
    queryFn: () => api<Inbox>(base(p) + '/inbox'),
    retry: false,
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
    gcTime: 0,
    staleTime: 20_000,
  });
}

export function useSupportAttention(property: string, user: string, available: boolean) {
  const { data } = useSupportInbox(property, user, available);
  const reviews = data?.requests.filter((row) => row.review && row.state === 'open').length ?? 0;
  const balances = data?.reminders.length ?? 0;
  return { reviews, balances, total: reviews + balances };
}

export function SupportOrderActions({
  property,
  number,
  convertible,
}: {
  property: string;
  number: string;
  convertible: boolean;
}) {
  const navigate = useNavigate();
  const config = useSupportConfig(property, currentUser()?.id).data;
  if (!config || pos?.practice || assistance) return null;
  return (
    <div className="support-order-actions" aria-label="Order support">
      {(['void', 'executive'] as const)
        .filter((kind) =>
          kind === 'void' ? config.voidRequests : config.executiveRequests && convertible,
        )
        .map((kind) => (
          <button
            type="button"
            className="ops-button"
            key={kind}
            onClick={() =>
              pos
                ? openStaffSupport({ property, draft: { kind, number, reason: '' } })
                : void navigate({
                    to: '/support-requests',
                    search: { propertyId: property, kind, order: number },
                  })
            }
          >
            {kind === 'void' ? (
              <ReceiptText size={16} aria-hidden />
            ) : (
              <FileCheck2 size={16} aria-hidden />
            )}
            {titles[kind]}
          </button>
        ))}
    </div>
  );
}

export function StaffSupport({
  property,
  user,
  online,
  page,
  initialDraft,
}: {
  property: string;
  user: string;
  online: boolean;
  page?: SupportMode;
  initialDraft?: SupportDraft;
}) {
  const [open, setOpen] = useState(false);
  const [site, setSite] = useState('');
  const navigate = useNavigate();
  const [modalMode, setMode] = useState<SupportMode>('chat');
  const mode = page ?? modalMode;
  const [draft, setDraft] = useState<SupportDraft | undefined>(initialDraft);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [review, setReview] = useState<Request>();
  const [decision, setDecision] = useState<{ entry: Request; state: Action }>();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const p = site || property;
  const access = useSupportConfig(p, user, online);
  const config = access.data;
  const available =
    online &&
    !!config &&
    (page === 'requests' || Object.values(config).some(Boolean)) &&
    !pos?.practice &&
    !assistance;
  const inbox = useSupportInbox(p, user, available && (!!page || open || !!pos));
  const [chat, setChat] = useState<{ question: string; reply: Answer }[]>([]);
  const [question, setQuestion] = useState('');
  const actionAccess = (kind: Kind) =>
    kind === 'void' ? config?.voidRequests : config?.executiveRequests;
  const queue = inbox.data?.requests ?? [];
  const reminders = inbox.data?.reminders ?? [];
  const visibleQueue = queue.filter(
    (row) =>
      (filter === 'all' ||
        (filter === 'mine' && row.mine) ||
        (filter === 'review' && row.review && row.state === 'open') ||
        (filter === 'closed' && row.state !== 'open')) &&
      [row.number, row.outlet, row.reason].some((value) =>
        value.toLowerCase().includes(search.trim().toLowerCase()),
      ),
  );
  const hasRequests = !!(config?.voidRequests || config?.executiveRequests || queue.length);
  const attention =
    queue.filter((row) => row.review && row.state === 'open').length + reminders.length;
  const defaultMode: SupportMode = config?.chat
    ? 'chat'
    : config?.voidRequests || config?.executiveRequests
      ? 'requests'
      : 'reminders';

  function launch(detail: Launch) {
    setSite(detail.property ?? '');
    setDraft(detail.draft);
    setReview(undefined);
    setDecision(undefined);
    setError('');
    setStatus('');
    setChat([]);
    setQuestion('');
    setMode(
      detail.draft
        ? 'requests'
        : attention
          ? queue.some((row) => row.review)
            ? 'requests'
            : 'reminders'
          : defaultMode,
    );
    setOpen(true);
  }
  useEffect(() => {
    if (page) return;
    const handle = (event: Event) => launch((event as CustomEvent<Launch>).detail);
    window.addEventListener(eventName, handle);
    return () => window.removeEventListener(eventName, handle);
  });
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  function close() {
    setOpen(false);
    setSite('');
    setDraft(undefined);
    setChat([]);
    setDecision(undefined);
  }
  async function perform(run: () => Promise<void>) {
    if (busy) return;
    setError('');
    setStatus('');
    setBusy(true);
    try {
      await run();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Staff support is unavailable.');
    } finally {
      setBusy(false);
    }
  }
  const submitDraft = async () => {
    if (!draft || !actionAccess(draft.kind)) return;
    await api(base(p) + '/requests', {
      method: 'POST',
      body: JSON.stringify({ kind: draft.kind, orderNumber: draft.number, reason: draft.reason }),
    });
    setDraft(undefined);
    setStatus('Request sent to the reviewers authorised for this outlet.');
    await inbox.refetch();
  };
  const saveDecision = async () => {
    if (!decision) return;
    await api(base(p) + '/requests/' + decision.entry.id, {
      method: 'PUT',
      body: JSON.stringify({ state: decision.state, note }),
    });
    setStatus('Request updated.');
    setDecision(undefined);
    await inbox.refetch();
  };
  const ask = async (input: string) => {
    const message = input.trim();
    if (!message || !config?.chat) return;
    const reply = await api<Answer>(base(p) + '/chat', {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
    setChat((lines) => [...lines.slice(-11), { question: message, reply }]);
    setQuestion('');
  };
  const start = (kind: Kind) => {
    if (page === 'chat') {
      void navigate({ to: '/support-requests', search: { propertyId: p, kind, order: '' } });
      return;
    }
    setError('');
    setMode('requests');
    setDraft({ kind, number: '', reason: '' });
  };
  const date = (value: string) =>
    new Date(value).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
  const body = available && (
    <div className="staff-support-body">
      {error && <p role="alert">{error}</p>}
      {status && (
        <p role="status">
          <Check size={15} aria-hidden /> {status}
        </p>
      )}
      {mode === 'chat' && config.chat && (
        <>
          <p>
            Ask how to use an application feature. Use an order request to share order details with
            staff.
          </p>
          {page && !chat.length && (
            <div className="support-order-actions">
              {[
                ['How do I reprint a receipt?', '/my-orders'],
                ['How do I collect a pending balance?', '/assisted-orders/cashier'],
                ['How do I work on a split ticket?', '/split-orders'],
                ['Where is the breakfast register?', '/breakfast'],
              ]
                .filter(([, path]) => canSee(currentUser()!, path!, p))
                .map(([prompt]) => (
                  <button
                    className="ops-button"
                    type="button"
                    disabled={busy}
                    key={prompt}
                    onClick={() => void perform(() => ask(prompt!))}
                  >
                    {prompt}
                  </button>
                ))}
            </div>
          )}
          <div className="staff-support-chat" aria-live="polite">
            {chat.map(({ question, reply }, index) => (
              <article key={index}>
                <strong>{question}</strong>
                <p>{page ? staffPortalReply(reply, p) : reply.answer}</p>
                {page && <SupportGuideLinks topic={reply.topic} property={p} />}
                {reply.source === 'ai' && <small>Topic matched by AI</small>}
                {reply.action && (
                  <button className="ops-button" onClick={() => start(reply.action!)}>
                    {titles[reply.action]}
                  </button>
                )}
              </article>
            ))}
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void perform(() => ask(question));
            }}
          >
            <label>
              Question
              <input
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                maxLength={500}
                required
                placeholder="How do I reprint a receipt?"
              />
            </label>
            <button className="ops-button" disabled={busy || !question.trim()}>
              {busy ? 'Checking…' : 'Ask'}
            </button>
          </form>
        </>
      )}
      {page &&
        ((page === 'chat' && !config.chat) ||
          (page === 'requests' && !hasRequests) ||
          (page === 'reminders' && !config.reminders)) && (
          <p role="status">This support feature is disabled for this property.</p>
        )}
      {mode === 'requests' && hasRequests && (
        <>
          <div className="support-order-actions">
            {(['void', 'executive'] as const).filter(actionAccess).map((kind) => (
              <button key={kind} type="button" className="ops-button" onClick={() => start(kind)}>
                {titles[kind]}
              </button>
            ))}
          </div>
          {draft && actionAccess(draft.kind) && (
            <form
              className="staff-support-card"
              onSubmit={(event) => {
                event.preventDefault();
                void perform(submitDraft);
              }}
            >
              <h3>{titles[draft.kind]}</h3>
              <label>
                What is the full order ID?
                <input
                  value={draft.number}
                  minLength={6}
                  maxLength={80}
                  required
                  onChange={(event) => setDraft({ ...draft, number: event.target.value })}
                />
              </label>
              <label>
                {draft.kind === 'executive'
                  ? 'Who requested the order and why?'
                  : 'Why should this order be voided?'}
                <textarea
                  value={draft.reason}
                  minLength={6}
                  maxLength={500}
                  required
                  onChange={(event) => setDraft({ ...draft, reason: event.target.value })}
                />
              </label>
              <div className="support-order-actions">
                <button className="ops-button" disabled={busy}>
                  Send request
                </button>
                <button
                  className="ops-button"
                  type="button"
                  disabled={busy}
                  onClick={() => setDraft(undefined)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          {decision && (
            <form
              className="staff-support-card"
              onSubmit={(event) => {
                event.preventDefault();
                void perform(saveDecision);
              }}
            >
              <h3>
                {decision.state === 'completed'
                  ? 'Close as completed'
                  : decision.state === 'declined'
                    ? 'Decline request'
                    : 'Withdraw request'}
              </h3>
              <span>{decision.entry.number}</span>
              {decision.state !== 'withdrawn' && (
                <label>
                  Review note
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={500}
                    minLength={decision.state === 'declined' ? 6 : undefined}
                    required={decision.state === 'declined'}
                  />
                </label>
              )}
              <div className="support-order-actions">
                <button className="ops-button" disabled={busy}>
                  Confirm
                </button>
                <button
                  className="ops-button"
                  type="button"
                  disabled={busy}
                  onClick={() => setDecision(undefined)}
                >
                  Back
                </button>
              </div>
            </form>
          )}
          {page && queue.length > 0 && (
            <div className="support-request-filters">
              <label>
                Show requests
                <select value={filter} onChange={(event) => setFilter(event.target.value)}>
                  <option value="all">All visible requests</option>
                  <option value="mine">My requests</option>
                  {queue.some((row) => row.review) && (
                    <option value="review">Needs my review</option>
                  )}
                  <option value="closed">Closed requests</option>
                </select>
              </label>
              <label>
                Find a request
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Order ID, outlet or reason"
                />
              </label>
            </div>
          )}
          {inbox.isError ? (
            <p role="alert">
              Could not load requests. <button onClick={() => void inbox.refetch()}>Retry</button>
            </p>
          ) : inbox.isPending ? (
            <p role="status">Loading requests…</p>
          ) : (
            !visibleQueue.length && <p>No matching requests.</p>
          )}
          {visibleQueue.map((row) => (
            <article className="staff-support-card" key={row.id}>
              <div className="staff-support-record">
                <h3>
                  {row.kind === 'void' ? 'Full void' : 'Executive order'} · {row.number}
                </h3>
                <span className="staff-support-state">{row.state}</span>
              </div>
              <small>
                {row.outlet} · {date(row.createdAt)}
                {row.mine ? ' · Your request' : row.reviewedByMe ? ' · Reviewed by you' : ''}
              </small>
              <p>{row.reason}</p>
              {row.decision && <p>{row.decision}</p>}
              {row.state === 'open' && (
                <div className="support-order-actions">
                  {row.canAct && row.kind === 'void' && row.outletId && (
                    <button className="ops-button" onClick={() => setReview(row)}>
                      Review void
                    </button>
                  )}
                  {row.canAct && row.kind === 'executive' && (
                    <button
                      className="ops-button"
                      onClick={() => {
                        if (!page) close();
                        window.dispatchEvent(
                          new CustomEvent('executive-order:review', {
                            detail: { property: p, number: row.number },
                          }),
                        );
                      }}
                    >
                      Review Executive conversion
                    </button>
                  )}
                  {row.review &&
                    (['completed', 'declined'] as const)
                      .filter(
                        (state) =>
                          !page || (state === 'completed' ? row.canComplete : !row.canComplete),
                      )
                      .map((state) => (
                        <button
                          key={state}
                          className="ops-button"
                          onClick={() => {
                            setNote('');
                            setDecision({ entry: row, state });
                          }}
                        >
                          {state === 'completed' ? 'Mark completed' : 'Decline'}
                        </button>
                      ))}
                  {row.mine && (
                    <button
                      className="ops-button"
                      onClick={() => {
                        setNote('');
                        setDecision({ entry: row, state: 'withdrawn' });
                      }}
                    >
                      Withdraw
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </>
      )}
      {mode === 'reminders' && config.reminders && (
        <>
          <h3>
            <Clock size={18} aria-hidden /> Outstanding balances
          </h3>
          {inbox.isError ? (
            <p role="alert">
              Could not load reminders. <button onClick={() => void inbox.refetch()}>Retry</button>
            </p>
          ) : inbox.isPending ? (
            <p role="status">Checking balances…</p>
          ) : (
            !reminders.length && <p>No balances to follow up.</p>
          )}
          {reminders.map((row) => (
            <article className="staff-support-card staff-support-record" key={row.id}>
              <div>
                <strong>{row.number}</strong>
                <div>
                  <small>
                    {row.outlet} · {date(row.placedAt)}
                  </small>
                </div>
              </div>
              <div>
                <strong>
                  {new Intl.NumberFormat('en-NG', {
                    style: 'currency',
                    currency: row.currency,
                  }).format(row.amountMinor / 100)}
                </strong>
                {row.cashier && (
                  <Link
                    className="ops-button"
                    to="/assisted-orders/cashier"
                    search={{
                      outletId: row.outletId,
                      bill: row.number,
                      collection: row.cash ? 'cash' : 'manual',
                    }}
                    onClick={close}
                  >
                    Open in Till
                  </Link>
                )}
              </div>
            </article>
          ))}
        </>
      )}
    </div>
  );
  const unavailable = !online
    ? 'Reconnect to access staff support.'
    : access.isPending
      ? 'Loading staff support…'
      : 'Staff support is unavailable for this property.';
  return (
    <>
      {page ? (
        <section className="staff-support staff-support-page">
          <header>
            <div>
              <h1>{supportTitle[page]}</h1>
              <p>{supportDescription[page]}</p>
            </div>
            {page !== 'chat' && available && (
              <button
                type="button"
                className="ops-button"
                disabled={inbox.isFetching}
                onClick={() => void inbox.refetch()}
              >
                Refresh
              </button>
            )}
          </header>
          {body || <p role={access.isError ? 'alert' : 'status'}>{unavailable}</p>}
          {access.isError && (
            <button className="ops-button" onClick={() => void access.refetch()}>
              Retry
            </button>
          )}
        </section>
      ) : (
        <>
          {available && (
            <button
              type="button"
              className="staff-shell-icon support-launch"
              data-pos={Boolean(pos)}
              aria-label="Staff support"
              title={attention ? attention + ' support items need attention' : 'Staff support'}
              onClick={() => launch({})}
            >
              <MessageSquareText size={18} aria-hidden />
              <span>Staff support</span>
              {!!attention && <b aria-hidden>{attention}</b>}
            </button>
          )}
          {open &&
            createPortal(
              <dialog
                className="staff-support"
                ref={dialog}
                aria-label="Staff support"
                onCancel={(event) => {
                  event.preventDefault();
                  close();
                }}
              >
                <header>
                  <h2>
                    <CircleHelp size={20} aria-hidden /> Staff support
                  </h2>
                  <button
                    type="button"
                    className="ops-button"
                    aria-label="Close staff support"
                    onClick={close}
                  >
                    <X size={18} />
                  </button>
                </header>
                {available ? (
                  <>
                    <nav aria-label="Support sections">
                      {config.chat && (
                        <button
                          type="button"
                          aria-pressed={mode === 'chat'}
                          onClick={() => setMode('chat')}
                        >
                          Chat
                        </button>
                      )}
                      <button
                        type="button"
                        hidden={!hasRequests}
                        aria-pressed={mode === 'requests'}
                        onClick={() => setMode('requests')}
                      >
                        Requests{' '}
                        {queue.length
                          ? '(' + queue.filter((row) => row.state === 'open').length + ')'
                          : ''}
                      </button>
                      {config.reminders && (
                        <button
                          type="button"
                          aria-pressed={mode === 'reminders'}
                          onClick={() => setMode('reminders')}
                        >
                          Reminders {reminders.length ? '(' + reminders.length + ')' : ''}
                        </button>
                      )}
                    </nav>

                    {body}
                  </>
                ) : (
                  <p role="status">{unavailable}</p>
                )}
              </dialog>,
              document.body,
            )}
        </>
      )}
      {review?.outletId && (
        <TransactionPanel
          property={p}
          operator={user}
          sites={[{ id: review.outletId, name: review.outlet }]}
          initialNumber={review.number}
          initialAction="void"
          close={() => {
            setReview(undefined);
            void inbox.refetch();
          }}
        />
      )}
    </>
  );
}

function SupportGuideLinks({ topic, property }: { topic?: string | null; property: string }) {
  const user = currentUser();
  if (!user) return null;
  const links = {
    orders: [
      { to: '/assisted-orders', label: 'Place an order' },
      { to: '/my-orders', label: 'My orders' },
    ],
    payment: [
      { to: '/support-reminders', label: 'Balance follow-up' },
      { to: '/assisted-orders/cashier', label: 'Cashier & payments' },
    ],
    print: [
      { to: '/my-orders', label: 'My orders' },
      { to: '/all-orders', label: 'All orders' },
    ],
    reports: [
      { to: '/summary', label: 'Sales summaries' },
      { to: '/reports', label: 'My reports' },
    ],
    breakfast: [
      { to: '/breakfast', label: 'Breakfast register' },
      { to: '/breakfast-receipts', label: 'Breakfast receipts' },
    ],
    split: [
      { to: '/split-orders', label: 'Split orders' },
      { to: '/kds', label: 'Kitchen' },
    ],
    stock: [
      { to: '/management/inventory', label: 'Store & inventory' },
      { to: '/management/dishes', label: 'Dish library' },
    ],
    account: [{ to: '/security', label: 'Account security' }],
  } as const;
  const destinations = topic && topic in links ? links[topic as keyof typeof links] : [];
  const permitted = destinations.filter(({ to }) => canSee(user, to, property));
  if (!permitted.length) return null;
  return (
    <div className="support-order-actions">
      {permitted.map(({ to, label }) => (
        <Link
          className="ops-button"
          key={to}
          to={to}
          search={(previous) => ({ ...previous, propertyId: property })}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}

function staffPortalReply(reply: Answer, property: string) {
  const user = currentUser();
  if (reply.topic === 'payment') {
    if (user && canSee(user, '/assisted-orders/cashier', property))
      return 'Open Cashier & payments and find the order by its full ID. Match the balance to the POS slip or bank credit before recording payment. Balance follow-up lists outstanding orders in your scope.';
    return 'Open Balance follow-up to check outstanding orders in your scope. Share the full order ID with the cashier so they can verify and record the payment.';
  }
  if (reply.topic === 'breakfast')
    return 'Open Breakfast register and choose a service date and room. Record the outcome using the actions available to your role. Use Breakfast receipts for room delivery charges.';
  if (reply.topic === 'orders')
    return 'Open Place an order to add products and choose a room, table or pickup. Open My orders to search for orders by record ID, room, table or item name.';
  if (reply.topic === 'print')
    return 'Find the order in My orders or All orders and select the bill or receipt print action. The options depend on your access and whether the order is paid.';
  return reply.answer;
}
