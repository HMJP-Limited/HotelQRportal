import { OrderTimes } from './order-times';
import { deskAttention, ServiceDesk, useDeskInbox } from './service-desk.js';
import { ReasonField } from '@hotelqr/report-ui';
import { FileX2 } from 'lucide-react';
import {
  ArrowUp,
  Check,
  ChevronRight,
  CircleHelp,
  Clock,
  FileCheck2,
  MessageSquareText,
  ReceiptText,
  Search,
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
import {
  BalanceWorkspace,
  RequestMetrics,
  SupportNotice,
  SupportWorkspace,
  type Reminder,
  type SupportMode,
} from './support-workspace.js';
export type { SupportMode } from './support-workspace.js';
import './staff-support.css';

type Kind = 'void' | 'executive';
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
  kind: Kind | 'cancel';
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
type Inbox = { requests: Request[]; reminders: Reminder[] };
type Answer = {
  answer: string;
  source: 'guide' | 'ai';
  action: Kind | null;
  topic?: string | null;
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

export function useSupportInbox(p: string, user: string, available: boolean) {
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

export function useSupportAttention(
  property: string,
  user: string,
  available: boolean,
  chat = false,
) {
  const desk = useDeskInbox(property, user, available && chat);
  const waiting = chat ? deskAttention(desk.data, user) : 0;
  const { data } = useSupportInbox(property, user, available);
  const reviews = data?.requests.filter((row) => row.review && row.state === 'open').length ?? 0;
  const balances = data?.reminders.length ?? 0;
  return { reviews, balances, waiting, total: reviews + balances + waiting };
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
            className="ops-button order-icon"
            title={titles[kind]}
            aria-label={titles[kind]}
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
              <FileX2 size={18} aria-hidden />
            ) : (
              <FileCheck2 size={16} aria-hidden />
            )}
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
  const [guideMode, setGuideMode] = useState(false);
  const tickets = useDeskInbox(p, user, available && !!config?.chat, open || page === 'chat');
  const waiting = config?.chat ? deskAttention(tickets.data, user) : 0;
  const inbox = useSupportInbox(p, user, available && (!!page || open || !!pos));
  const transcript = useRef<HTMLDivElement>(null);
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
  const pendingReviews = queue.filter((row) => row.review && row.state === 'open').length;
  const openRequests = queue.filter((row) => row.state === 'open').length;
  const hasReviewHistory = queue.some((row) => row.review || row.reviewedByMe);
  const hasRequests = !!(config?.voidRequests || config?.executiveRequests || queue.length);
  const attention = pendingReviews + reminders.length + waiting;
  const defaultMode: SupportMode = config?.chat
    ? 'chat'
    : config?.voidRequests || config?.executiveRequests
      ? 'requests'
      : 'reminders';

  function launch(detail: Launch) {
    setGuideMode(false);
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
        : waiting
          ? 'chat'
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
  useEffect(() => {
    if (page === 'chat' && transcript.current) {
      transcript.current.scrollTop = transcript.current.scrollHeight;
    }
  }, [page, chat, busy]);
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
  const notice = (
    <>
      {error && (
        <p className="support-feedback support-feedback--error" role="alert">
          {error}
        </p>
      )}
      {status && (
        <p className="support-feedback" role="status">
          <Check size={15} aria-hidden /> {status}
        </p>
      )}
    </>
  );
  const chatMessages = (web: boolean) =>
    chat.map(({ question: asked, reply }, index) => (
      <article key={index} className="support-exchange">
        <div className="support-question">
          <strong>{asked}</strong>
        </div>
        <div className="support-answer">
          {web && (
            <div className="support-answer-source" data-source={reply.source}>
              <MessageSquareText size={15} aria-hidden />
              {reply.source === 'guide' ? 'Built-in guide' : 'AI-assisted guide'}
            </div>
          )}
          <p>{web ? staffPortalReply(reply, p) : reply.answer}</p>
          {web && (
            <SupportGuideLinks topic={reply.topic} property={p} reminders={!!config?.reminders} />
          )}
          {!web && reply.source === 'ai' && <small>Topic matched by AI</small>}
          {reply.action && actionAccess(reply.action) && (
            <button className="ops-button" onClick={() => start(reply.action!)}>
              {titles[reply.action]}
            </button>
          )}
        </div>
      </article>
    ));
  const composer = (
    <form
      className="support-composer"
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
      <button className="ops-button support-send" disabled={busy || !question.trim()}>
        {page && <ArrowUp size={17} aria-hidden />} {busy ? 'Checking…' : 'Ask'}
      </button>
      {page && <small>Use Support Requests to share an order ID or request an order change.</small>}
    </form>
  );
  const quickQuestions = [
    { label: 'Reprint a receipt', prompt: 'How do I reprint a receipt?', path: '/my-orders' },
    {
      label: 'Follow up a balance',
      prompt: 'How do I collect a pending balance?',
      path: '/support-reminders',
    },
    {
      label: 'Find a split ticket',
      prompt: 'How do I work on a split ticket?',
      path: '/split-orders',
    },
    {
      label: 'Find the breakfast register',
      prompt: 'Where is the breakfast register?',
      path: '/breakfast',
    },
    { label: 'Request a void', prompt: 'How do I request a full void?', kind: 'void' },
    {
      label: 'Request an Executive Order',
      prompt: 'How do I convert an Executive Order?',
      kind: 'executive',
    },
  ] as const;
  const questionLinks =
    page === 'chat' &&
    quickQuestions.filter((entry) =>
      'kind' in entry
        ? actionAccess(entry.kind)
        : (entry.path !== '/support-reminders' || config?.reminders) &&
          canSee(currentUser()!, entry.path, p),
    );
  const body = available && (
    <div className="staff-support-body">
      {notice}
      {mode === 'chat' && config.chat && (
        <>
          <div className="support-order-actions">
            {['Live chat & tickets', 'Quick guide'].map((title, i) => (
              <button
                key={title}
                className="ops-button"
                aria-pressed={guideMode === !!i}
                onClick={() => setGuideMode(!!i)}
              >
                {title}
                {!i && waiting ? ' (' + waiting + ')' : ''}
              </button>
            ))}
          </div>
          {!guideMode && <ServiceDesk key={user + p} p={p} user={user} />}
        </>
      )}
      {mode === 'chat' &&
        config.chat &&
        guideMode &&
        (page ? (
          <div className="support-chat-workspace">
            <section className="support-chat-panel" aria-label="Help conversation">
              <div
                className="support-transcript"
                role="log"
                aria-label="Support conversation"
                ref={transcript}
              >
                {!chat.length && !busy && (
                  <div className="support-chat-empty">
                    <span className="support-workspace-symbol">
                      <MessageSquareText size={27} aria-hidden />
                    </span>
                    <h2>What do you need help with?</h2>
                    <p>
                      {questionLinks && questionLinks.length
                        ? 'Ask a question or choose a quick question.'
                        : 'Ask a question about your staff workspace.'}
                    </p>
                  </div>
                )}
                {chatMessages(true)}
                {busy && (
                  <p className="support-pending" role="status">
                    Finding guidance…
                  </p>
                )}
              </div>
              {composer}
            </section>
            {!!questionLinks && questionLinks.length > 0 && (
              <aside className="support-quick" aria-label="Quick questions">
                <h2>Quick questions</h2>
                {questionLinks.map(({ label, prompt }) => (
                  <button
                    type="button"
                    key={prompt}
                    onClick={() => void perform(() => ask(prompt))}
                    disabled={busy}
                  >
                    <span>{label}</span>
                    <ChevronRight size={16} aria-hidden />
                  </button>
                ))}
              </aside>
            )}
          </div>
        ) : (
          <>
            <p>
              Ask how to use an application feature. Use an order request to share order details
              with staff.
            </p>
            <div className="staff-support-chat" aria-live="polite">
              {chatMessages(false)}
            </div>
            {composer}
          </>
        ))}
      {page &&
        ((page === 'chat' && !config.chat) ||
          (page === 'requests' && !hasRequests) ||
          (page === 'reminders' && !config.reminders)) && (
          <SupportNotice title="This support feature is disabled for this property." />
        )}
      {mode === 'requests' && hasRequests && (
        <>
          {page && inbox.isSuccess && (
            <RequestMetrics
              open={openRequests}
              review={hasReviewHistory ? pendingReviews : undefined}
              closed={queue.length - openRequests}
            />
          )}
          <div
            className={
              page ? 'support-list-header support-request-header' : 'support-order-actions'
            }
          >
            {page && <h2>Request queue</h2>}
            <div className="support-order-actions">
              {(['void', 'executive'] as const).filter(actionAccess).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className="ops-button support-create"
                  onClick={() => start(kind)}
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
          </div>
          {draft && actionAccess(draft.kind) && (
            <form
              className="staff-support-card support-request-form"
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
                <ReasonField
                  category="voidOrder"
                  suggestions={draft.kind === 'executive' ? [] : undefined}
                  value={draft.reason}
                  minLength={6}
                  maxLength={500}
                  required
                  onValueChange={(reasonText) => setDraft({ ...draft, reason: reasonText })}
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
              className="staff-support-card support-request-form"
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
                  <ReasonField
                    category="review"
                    value={note}
                    onValueChange={setNote}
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
            <div className="support-request-filters support-filter-panel">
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
              <label className="support-search">
                <Search size={17} aria-hidden />
                <input
                  type="search"
                  aria-label="Find a request"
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
            !visibleQueue.length &&
            (page ? (
              <SupportNotice title={queue.length ? 'No matching requests' : 'No requests yet'} />
            ) : (
              <p>No matching requests.</p>
            ))
          )}
          {visibleQueue.map((row) => (
            <article className="staff-support-card support-request-entry" key={row.id}>
              <div className="staff-support-record">
                <div className="support-request-title">
                  {page && (
                    <span className="support-row-symbol">
                      {row.kind !== 'executive' ? (
                        <ReceiptText size={17} aria-hidden />
                      ) : (
                        <FileCheck2 size={17} aria-hidden />
                      )}
                    </span>
                  )}
                  <div>
                    <h3>
                      {row.kind === 'cancel'
                        ? 'Cancellation'
                        : row.kind === 'void'
                          ? 'Full void'
                          : 'Executive Order'}{' '}
                      · {row.number}
                    </h3>
                    <small>
                      {row.outlet} · {date(row.createdAt)}
                      {row.mine ? ' · Your request' : row.reviewedByMe ? ' · Reviewed by you' : ''}
                    </small>
                  </div>
                </div>
                <span className="staff-support-state" data-state={row.state}>
                  {row.state}
                </span>
              </div>
              <p>{row.reason}</p>
              {row.decision && <p>{row.decision}</p>}
              {row.state === 'open' && (
                <div className="support-order-actions">
                  {row.canAct && row.kind !== 'executive' && row.outletId && (
                    <button className="ops-button" onClick={() => setReview(row)}>
                      {row.kind === 'cancel' ? 'Review cancellation' : 'Review void'}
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
                      .filter((state) =>
                        state === 'completed' ? row.canComplete : !row.canComplete,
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
      {mode === 'reminders' &&
        config.reminders &&
        (page ? (
          <BalanceWorkspace
            rows={reminders}
            pending={inbox.isPending}
            error={inbox.isError}
            retry={() => void inbox.refetch()}
          />
        ) : (
          <>
            <h3>
              <Clock size={18} aria-hidden /> Outstanding balances
            </h3>
            {inbox.isError ? (
              <p role="alert">
                Could not load reminders.{' '}
                <button onClick={() => void inbox.refetch()}>Retry</button>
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
                      {row.outlet}
                      <OrderTimes order={row} />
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
        ))}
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
        <SupportWorkspace
          mode={page}
          property={p}
          chat={!!config?.chat}
          reminders={!!config?.reminders}
          reloading={inbox.isFetching}
          refresh={page !== 'chat' && available ? () => void inbox.refetch() : undefined}
        >
          {body || (
            <SupportNotice title={unavailable} error={access.isError}>
              {access.isError && (
                <button className="ops-button" onClick={() => void access.refetch()}>
                  Retry
                </button>
              )}
            </SupportNotice>
          )}
        </SupportWorkspace>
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
                          Chat &amp; tickets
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
          initialAction={review.kind === 'cancel' ? 'cancel' : 'void'}
          close={() => {
            setReview(undefined);
            void inbox.refetch();
          }}
        />
      )}
    </>
  );
}

function SupportGuideLinks({
  topic,
  property,
  reminders,
}: {
  topic?: string | null;
  property: string;
  reminders: boolean;
}) {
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
  const permitted = destinations.filter(
    ({ to }) => (to !== '/support-reminders' || reminders) && canSee(user, to, property),
  );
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
