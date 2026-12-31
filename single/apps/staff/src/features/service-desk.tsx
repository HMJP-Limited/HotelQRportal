import { useState, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Headphones, Plus, Send, Settings2 } from 'lucide-react';
import { api } from '../lib/api.js';
import './service-desk.css';
type Person = { id: string; name: string; lead?: boolean; supervisor?: string };
type Case = {
  latest: string | null;
  id: string;
  number: string;
  requester: string;
  customer: string;
  subject: string;
  category: string;
  revision: number;
  state: string;
  priority: string;
  assignee: string | null;
  handler: string | null;
  updated: string;
  outlet: string | null;
};
type Message = {
  seq: string;
  kind: string;
  name: string;
  author: string;
  message: string;
  sent: string;
};
type Inbox = { owner: boolean; tickets: Case[]; outlets: Person[]; propertyWide: boolean };
type Detail = { ticket: Case; messages: Message[]; agents: Person[] };
const live = (t: Case) => !['closed', 'resolved'].includes(t.state);
function unread(t: Case, user: string) {
  if (t.requester !== user)
    return live(t) && (!t.assignee || t.assignee === user) && t.latest !== user;
  if (!t.latest || t.latest === user) return false;
  try {
    return Number(localStorage.getItem('ticket-read:' + user + ':' + t.id)) < t.revision;
  } catch {
    return false;
  }
}
export function deskAttention(data: Inbox | undefined, user: string) {
  return data?.tickets?.filter((t) => unread(t, user)).length ?? 0;
}
const stamp = (s: string) =>
  new Date(s).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const labels: Record<string, string> = {
  assistant: 'Assistant',
  queued: 'Awaiting support',
  active: 'In progress',
  escalated: 'Management review',
  closed: 'Closed',
  resolved: 'Resolved',
  claim: 'Joined',
  transfer: 'Transferred',
  escalate: 'Escalated',
  close: 'Closed',
  reopen: 'Reopened',
  resolve: 'Resolved',
  handoff: 'Requested a supervisor',
  guide: 'Help guide',
  ai: 'AI assistant',
};
const url = (p: string) => '/api/v1/staff/support/' + p;
export function useDeskInbox(p: string, user: string, enabled: boolean, watch = false) {
  return useQuery({
    queryKey: ['support-tickets', p, user],
    queryFn: () => api<Inbox>(url(p) + '/tickets'),
    enabled: !!p && enabled,
    refetchInterval: watch ? 6000 : 25000,
    retry: false,
    gcTime: 0,
  });
}
export function ServiceDesk({ p, user }: { p: string; user: string }) {
  const base = url(p);
  const client = useQueryClient();
  const inbox = useDeskInbox(p, user, true, true);
  const [selected, select] = useState(''),
    [query, search] = useState(''),
    [filter, show] = useState('Open'),
    [routing, configure] = useState(false),
    [staff, setStaff] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [draft, write] = useState(''),
    [target, transfer] = useState(''),
    [action, choose] = useState('reply');
  const messages = useRef<HTMLDivElement>(null);
  const key = useRef('');
  const data = inbox.data;
  const detail = useQuery({
    queryKey: ['support-detail', p, user, selected],
    queryFn: () => api<Detail>(base + '/tickets/' + selected),
    enabled: !!selected && !routing,
    refetchInterval: 2500,
    retry: false,
    gcTime: 0,
  });
  const people = useQuery({
    queryKey: ['support-routes', p, user],
    queryFn: () => api<Person[]>(base + '/routing'),
    enabled: routing && !!data?.owner,
    retry: false,
    gcTime: 0,
  });
  const ticket = detail.isError ? undefined : detail.data?.ticket;
  const mine = ticket?.requester === user;
  const assigned = !!ticket?.assignee && ticket.assignee !== user;
  useEffect(() => {
    if (messages.current) messages.current.scrollTop = messages.current.scrollHeight;
  }, [ticket?.revision, selected]);
  useEffect(() => {
    if (ticket && mine && unread(ticket, user)) {
      try {
        localStorage.setItem('ticket-read:' + user + ':' + ticket.id, String(ticket.revision));
      } catch {
        return;
      }
      void client.invalidateQueries({ queryKey: ['support-tickets', p, user] });
    }
  }, [ticket, mine, client, p, user]);
  const currentAction =
    !ticket || !live(ticket)
      ? action === 'close' && ticket?.state === 'resolved'
        ? 'close'
        : 'reopen'
      : !mine && assigned && action === 'reply'
        ? 'transfer'
        : action;
  function open(id: string) {
    key.current = '';
    select(id);
    write('');
    transfer('');
    choose('reply');
    configure(false);
    fail('');
  }
  async function send(path: string, payload: object, method = 'POST') {
    if (busy) return;
    wait(true);
    fail('');
    try {
      const result = await api<{ id?: string }>(base + path, {
        method,
        body: JSON.stringify(payload),
      });
      if (result.id) {
        open(result.id);
        key.current = '';
        await client.invalidateQueries({ queryKey: ['support-detail', p, user, result.id] });
      } else {
        await people.refetch();
        setStaff('');
      }
      await inbox.refetch();
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to send. Please retry.');
      if (selected) await detail.refetch();
    } finally {
      wait(false);
    }
  }
  if (!data?.tickets || inbox.isError)
    return (
      <p role="status">
        {inbox.isError ? 'Support unavailable. Reconnect or retry.' : 'Opening support…'}
      </p>
    );
  const tickets = data.tickets.filter(
    (t) =>
      (filter === 'All' ||
        (filter === 'Open' && (live(t) || unread(t, user))) ||
        (filter === 'Mine' && t.requester === user) ||
        (filter === 'Assigned' && t.assignee === user) ||
        (filter === 'History' && !live(t))) &&
      [t.subject, t.customer, t.number, t.category, t.handler]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const person = people.data?.find((r) => r.id === staff);
  return (
    <div className="support-desk">
      <aside>
        <button className="desk-primary" disabled={busy} onClick={() => open('')}>
          <Plus size={16} />
          New conversation
        </button>
        <input
          type="search"
          aria-label="Search tickets"
          placeholder="Ticket, person or topic"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select aria-label="Ticket queue" value={filter} onChange={(e) => show(e.target.value)}>
          {['Open', 'Mine', 'Assigned', 'History', 'All'].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        <div className="desk-threads">
          {tickets.map((t) => (
            <button
              key={t.id}
              disabled={busy}
              aria-pressed={selected === t.id && !routing}
              onClick={() => open(t.id)}
            >
              <small>
                #{t.number} · {stamp(t.updated)}
              </small>
              <strong>
                {unread(t, user) ? '● ' : ''}
                {t.subject}
              </strong>
              <span>
                {t.customer} · {labels[t.state]}
              </span>
              {t.priority === 'Urgent' && <b>Urgent</b>}
            </button>
          ))}
          {!tickets.length && <small>No matching tickets</small>}
        </div>
        {data.owner && (
          <button
            disabled={busy}
            onClick={() => {
              open('');
              configure(true);
            }}
          >
            <Settings2 size={16} /> Supervisor routing
          </button>
        )}
      </aside>
      <section>
        {routing && data.owner ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(
                '/routing',
                { staff, supervisor: new FormData(e.currentTarget).get('supervisor') || null },
                'PUT',
              );
            }}
          >
            <h3>Immediate supervisors</h3>
            <p>
              Assign a first contact for new requests. When that person has no access to the outlet,
              eligible staff share the queue.
            </p>
            <label>
              Staff member
              <select value={staff} onChange={(e) => setStaff(e.target.value)} required>
                <option value="">Choose staff</option>
                {people.data?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              First contact
              <select name="supervisor" key={staff} defaultValue={person?.supervisor || ''}>
                <option value="">Shared queue</option>
                {people.data
                  ?.filter((r) => r.lead && r.id !== staff)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </label>
            <button className="desk-primary" disabled={!staff || busy}>
              Save routing
            </button>
            {people.isError && <p role="alert">Unable to load routing.</p>}
          </form>
        ) : !selected ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              key.current ||= crypto.randomUUID();
              void send('/tickets', {
                ...Object.fromEntries(form),
                id: key.current,
                outlet: form.get('outlet') || null,
                mode:
                  (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') || 'assistant',
              });
            }}
          >
            <h3>
              <Headphones size={20} /> How can I help?
            </h3>
            <p>
              Ask about a task or contact your supervisor. Urgent and unrecognised issues go
              straight to staff. Keep PINs and guest payment details out of chat.
            </p>
            <div className="desk-fields">
              <label>
                Outlet
                <select name="outlet" required={!data.propertyWide}>
                  {data.propertyWide && <option value="">Property-wide</option>}
                  {data.outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Topic
                <select name="category">
                  {['Service', 'Stock', 'Payments', 'Technical'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Priority
                <select name="priority">
                  <option>Normal</option>
                  <option>Urgent</option>
                </select>
              </label>
            </div>
            <label>
              Subject
              <input
                name="subject"
                required
                minLength={3}
                maxLength={120}
                placeholder="e.g. Receipt printer offline"
              />
            </label>
            <label>
              What happened?
              <textarea rows={4} name="message" required maxLength={1500} />
            </label>
            <div className="desk-fields">
              <button className="desk-primary" value="assistant" disabled={busy}>
                <Send size={15} /> Ask assistant
              </button>
              <button value="human" disabled={busy}>
                Open ticket with supervisor
              </button>
            </div>
          </form>
        ) : !ticket ? (
          <p>
            {detail.isError
              ? 'Conversation unavailable. Check your access.'
              : 'Loading conversation…'}
          </p>
        ) : (
          <>
            <div>
              <small>
                #{ticket.number} · {ticket.category} · {ticket.priority} ·{' '}
                {data.outlets.find((o) => o.id === ticket.outlet)?.name || 'Property-wide'}
              </small>
              <h3>{ticket.subject}</h3>
              <span>
                {labels[ticket.state]} · {ticket.handler || 'Unassigned'} · {ticket.customer}
              </span>
            </div>
            <div ref={messages} role="log" aria-label="Ticket messages" className="desk-log">
              {detail.data?.messages.map((m) => (
                <article data-own={m.author === user} key={m.seq}>
                  <small>
                    {m.name || 'Support'} · {labels[m.kind] || m.kind} · {stamp(m.sent)}
                  </small>
                  {m.message && <p>{m.message}</p>}
                </article>
              ))}
            </div>
            <form
              key={ticket.id + '-' + ticket.state}
              onSubmit={(e) => {
                e.preventDefault();
                const command = String(new FormData(e.currentTarget).get('action'));
                if (command !== currentAction) {
                  choose('reply');
                  fail('Ticket updated. Review the action and send again.');
                  return;
                }
                void send('/tickets/' + ticket.id, {
                  revision: ticket.revision,
                  action: command,
                  message: draft.trim() || undefined,
                  target: command === 'transfer' ? target : undefined,
                });
              }}
            >
              <div className="desk-fields">
                <select
                  aria-label="Ticket action"
                  name="action"
                  value={currentAction}
                  onChange={(e) => choose(e.target.value)}
                >
                  {live(ticket) ? (
                    <>
                      {(mine || !assigned) && <option value="reply">Reply</option>}
                      {mine && ticket.state === 'assistant' && (
                        <option value="handoff">Connect to supervisor</option>
                      )}
                      {!mine && !ticket.assignee && <option value="claim">Take ticket</option>}
                      {!mine && <option value="transfer">Assign to colleague</option>}
                      {ticket.state !== 'escalated' && (
                        <option value="escalate">Escalate to management</option>
                      )}
                      {!mine && !assigned && <option value="resolve">Resolve</option>}
                      {mine && <option value="close">Close ticket</option>}
                    </>
                  ) : (
                    <>
                      <option value="reopen">Reopen</option>
                      {ticket.state === 'resolved' && <option value="close">Close ticket</option>}
                    </>
                  )}
                </select>
                {currentAction === 'transfer' && (
                  <select
                    required
                    aria-label="New assignee"
                    value={target}
                    onChange={(e) => transfer(e.target.value)}
                  >
                    <option value="">Choose staff</option>
                    {detail.data?.agents
                      .filter((a) => a.id !== ticket.assignee)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                )}
              </div>
              <textarea
                aria-label="Message"
                value={draft}
                onChange={(e) => write(e.target.value)}
                placeholder="Write a reply or explain the action"
                rows={2}
                maxLength={1500}
              />
              <button disabled={busy} className="desk-primary">
                <Send size={16} />
                Send
              </button>
            </form>
          </>
        )}
        {busy && <small role="status">Sending…</small>}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}
