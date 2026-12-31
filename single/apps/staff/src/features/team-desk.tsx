import { Carry } from './supervision.js';
import { useState, useEffect, useRef } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type DeskRow, type DeskData, type DeskOption } from '@hotelqr/contracts';
import {
  ArrowUpRight,
  RefreshCw,
  Search,
  X,
  Plus,
  CheckCheck,
  Clock3,
  Inbox,
  History,
  CalendarDays,
} from 'lucide-react';
import { currentUser } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { canSee } from '../lib/portal-policy.js';
import { teamPage } from '../lib/team-pages.js';
import { readAlertIds } from '../lib/staff-alerts.js';
import { useWorkspaceScope } from '../lib/workspace-scope.js';
import { QueryNotice, useOnline } from './operations/ui.js';
import './team-desk.css';

type Page = NonNullable<ReturnType<typeof teamPage>>;
type Rota = {
  outlets: {
    id: string;
    name: string;
    periods: { name: string; start: number; end: number; source: string; day: string }[];
    off: string[];
    ambiguous: string[];
  }[];
};
type Edit = { action: string; row?: DeskRow; request: string };
const labels: Record<string, string> = {
  handover: 'New handover or complaint',
  availability: 'Share availability',
  supply: 'Request stock',
  swap: 'Request swap',
  route: 'Change team',
  assign: 'Assign staff',
  accept: 'Accept cover',
  approve: 'Approve',
  decline: 'Decline',
  escalate: 'Escalate',
  acknowledge: 'Acknowledge',
  comment: 'Add note',
  resolve: 'Resolve',
  reopen: 'Reopen',
  withdraw: 'Withdraw',
};
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replaceAll('_', ' ');
const when = (at: string | number, zone: string) =>
  new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: zone });
const param = (k: string) => new URLSearchParams(window.location.search).get(k) ?? '';
function Options({ list }: { list: DeskOption[] }) {
  return (
    <>
      {list.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </>
  );
}
export function TeamDesk() {
  const who = currentUser()!;
  const page = teamPage(useRouterState({ select: (s) => s.location.pathname }))!;
  const hotels = [...new Set(who.roles.map((r) => r.propertyId))].filter((id) =>
    canSee(who, page.to, id),
  );
  const [choice, choose] = useState(() => param('propertyId'));
  const hotel = hotels.includes(choice) ? choice : hotels[0];
  if (!hotel) return <p role="alert">This workspace is unavailable for your assignments.</p>;
  return (
    <Desk
      key={who.id + page.id + hotel}
      page={page}
      hotel={hotel}
      picker={
        hotels.length > 1 && (
          <select aria-label="Hotel" value={hotel} onChange={(e) => choose(e.target.value)}>
            {hotels.map((id) => (
              <option key={id} value={id}>
                {who.grantProperties?.find((h) => h.id === id)?.name ?? 'Hotel ' + id.slice(0, 8)}
              </option>
            ))}
          </select>
        )
      }
    />
  );
}
function Desk({ page, hotel, picker }: { page: Page; hotel: string; picker: React.ReactNode }) {
  const user = currentUser()!;
  const [edit, open] = useState<Edit>(),
    [outlet, setOutlet] = useState(''),
    [kind, setKind] = useState(''),
    [status, setStatus] = useState(''),
    [search, setSearch] = useState(''),
    [limit, more] = useState(20),
    [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [notice, say] = useState('');
  const online = useOnline(),
    client = useQueryClient();
  const { id, icon: Icon } = page;
  const url = '/api/v1/staff/desks/' + hotel + '/' + id;
  const q = useQuery({
    queryKey: ['team-desk', user.id, hotel, id],
    queryFn: ({ signal }) => api<DeskData>(url, { signal }),
    gcTime: 0,
    retry: false,
    refetchInterval: edit || busy ? false : 30000,
  });
  const rota = useQuery({
    queryKey: ['personal-rota', user.id, hotel],
    queryFn: ({ signal }) =>
      api<Rota>('/api/v1/staff/properties/' + hotel + '/my-shifts', { signal }),
    enabled: id === 'my-shifts',
    refetchInterval: 60000,
    retry: false,
  });
  const data = q.data;
  useWorkspaceScope({ propertyId: hotel, propertyName: data?.property });
  const history = id === 'notifications';
  const key = 'hotelqr.staff.alerts.read.' + user.id + '.' + hotel;
  const read = new Set(history ? readAlertIds(key) : []);
  const site = (d: DeskRow) => data?.outlets.find((o) => o.id === d.outletId)?.name ?? 'Hotel';
  const rows = (data?.rows ?? []).map((r) => (read.has(r.id) ? { ...r, status: 'read' } : r));
  const record = param('record');
  rows.sort(
    (a, b) =>
      Number(b.id === record) - Number(a.id === record) || Number(!!b.urgent) - Number(!!a.urgent),
  );
  const matches = rows.filter(
    (d) =>
      (!outlet || d.outletId === outlet) &&
      (!kind || d.kind === kind) &&
      [d.title, d.detail, site(d), d.who, d.kind, d.status, ...(d.history ?? []).map((e) => e.note)]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const filtered = matches.filter(
    (d) => !status || (status === 'priority' ? d.urgent : d.status === status),
  );
  const unread = filtered.filter((d) => d.status === 'unread');
  const create = (action: string, row?: DeskRow) => {
    fail('');
    say('');
    open({ action, row, request: crypto.randomUUID() });
  };
  const disabled = busy || !online || q.isError;
  const refresh = () => {
    void q.refetch();
    if (id === 'my-shifts') void rota.refetch();
  };
  const reset = () => {
    setSearch('');
    setOutlet('');
    setKind('');
    setStatus('');
    more(20);
  };
  async function send(body: Record<string, unknown>) {
    if (disabled) return;
    lock(true);
    fail('');
    say('');
    try {
      await api(url, { method: 'POST', body: JSON.stringify(body) });
      if (history) {
        const ids = body.ids as string[];
        try {
          localStorage.setItem(
            key,
            JSON.stringify([...new Set([...readAlertIds(key), ...ids])].slice(-400)),
          );
          window.dispatchEvent(new StorageEvent('storage', { key }));
        } catch {
          /* Server read state remains available. */
        }
      }
      open(undefined);
      say(
        history
          ? 'Marked as read.'
          : body.action === 'supply'
            ? 'Stock request sent for approval.'
            : body.action === 'swap'
              ? 'Cover requested. Your colleague and a reviewer must confirm.'
              : 'Saved successfully.',
      );
      if (!history) reset();
      await client.invalidateQueries({ queryKey: ['team-desk', user.id, hotel] });
      if (id === 'my-shifts') await rota.refetch();
      if (id === 'stock-requests') void client.invalidateQueries({ queryKey: ['stores', hotel] });
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to save. Check your connection and try again.');
    } finally {
      lock(false);
    }
  }
  return (
    <main className="staff-page ops-workspace td-page">
      <header>
        <div className="td-title">
          <span>
            <Icon size={24} />
          </span>
          <div>
            <h1>{page.label}</h1>
            <p>{page.description}</p>
          </div>
        </div>
        <div className="td-actions">
          {picker}
          <button onClick={refresh} disabled={busy || q.isFetching}>
            <RefreshCw size={16} />
            Refresh
          </button>
          {data && (
            <>
              {id === 'my-shifts' && (
                <button onClick={() => create('swap')} disabled={disabled || !data.shifts?.length}>
                  Request swap
                </button>
              )}
              {['shift-handover', 'my-shifts', 'stock-requests'].includes(id) && (
                <button
                  className="td-primary"
                  disabled={disabled || !data.outlets.length}
                  onClick={() =>
                    create(
                      id === 'my-shifts'
                        ? 'availability'
                        : id === 'stock-requests'
                          ? 'supply'
                          : 'handover',
                    )
                  }
                >
                  <Plus size={16} />
                  {
                    labels[
                      id === 'my-shifts'
                        ? 'availability'
                        : id === 'stock-requests'
                          ? 'supply'
                          : 'handover'
                    ]
                  }
                </button>
              )}
              {history && (
                <button
                  className="td-primary"
                  disabled={disabled || !unread.length}
                  onClick={() => void send({ action: 'read', ids: unread.map((r) => r.id) })}
                >
                  <CheckCheck size={16} />
                  Mark matching read ({unread.length})
                </button>
              )}
            </>
          )}
        </div>
      </header>
      {id === 'shift-handover' &&
        user.roles.some(
          (r) =>
            r.propertyId === hotel &&
            !r.outletId &&
            ['supervisor', 'hotel_manager', 'group_admin', 'property_admin'].includes(r.role),
        ) && <Carry property={hotel} />}
      <QueryNotice query={q} label={page.label} />
      {!online && <p role="alert">Offline. Reconnect to make changes.</p>}
      {notice && <p role="status">{notice}</p>}
      {error && !edit && <p role="alert">{error}</p>}
      {data && !q.isError && (
        <>
          {id === 'my-shifts' && (
            <section className="td-schedule">
              <h2>
                <CalendarDays size={19} />
                Your rota <small>{data.zone}</small>
              </h2>
              <QueryNotice query={rota} label="Personal schedule" />
              {rota.data && (
                <>
                  <div>
                    {rota.data.outlets
                      .filter((o) => !outlet || o.id === outlet)
                      .flatMap((o) =>
                        o.periods
                          .filter((t) => t.day >= data.today)
                          .map((t, i) => (
                            <article key={o.id + i}>
                              <small>
                                {o.name} · {t.source}
                              </small>
                              <strong>{t.name}</strong>
                              {when(t.start, data.zone)} – {when(t.end, data.zone)}
                            </article>
                          )),
                      )}
                  </div>
                  {!rota.data.outlets.some(
                    (o) =>
                      (!outlet || o.id === outlet) && o.periods.some((t) => t.day >= data.today),
                  ) && <p>No shifts scheduled in the coming week.</p>}
                  {rota.data.outlets
                    .filter((o) => o.ambiguous?.length)
                    .map((o) => (
                      <p key={o.id} role="alert">
                        {o.name} · Check conflicting periods with your manager on{' '}
                        {o.ambiguous.join(', ')}
                      </p>
                    ))}
                </>
              )}
              <small>
                Availability goes to a reviewer. Swaps apply to individually scheduled outlet shifts
                after a colleague accepts and a reviewer approves.
              </small>
            </section>
          )}
          <section className="td-panel">
            <div className="td-filters">
              <label>
                <Search size={17} />
                <input
                  type="search"
                  aria-label="Search records"
                  placeholder={'Search ' + page.label.toLowerCase()}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <select
                aria-label="Outlet"
                value={outlet}
                onChange={(e) => setOutlet(e.target.value)}
              >
                <option value="">All outlets</option>
                <Options list={data.outlets} />
              </select>
              {id !== 'stock-requests' && (
                <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="">{id === 'service-dispatch' ? 'All teams' : 'All types'}</option>
                  {[...new Set([...rows.map((r) => r.kind), kind].filter(Boolean))].map((k) => (
                    <option key={k} value={k}>
                      {title(k)}
                    </option>
                  ))}
                </select>
              )}
              <button onClick={reset} disabled={!(search || kind || status || outlet)}>
                Reset
              </button>
            </div>
            <div className="td-tabs">
              {[
                '',
                ...new Set([
                  ...rows.map((d) => d.status),
                  ...(rows.some((d) => d.urgent) ? ['priority'] : []),
                  ...(status ? [status] : []),
                ]),
              ].map((v) => (
                <button
                  key={v}
                  aria-pressed={v === status}
                  onClick={() => {
                    setStatus(v);
                    more(20);
                  }}
                >
                  {title(v) || 'All'}{' '}
                  <b>
                    {
                      matches.filter((d) => !v || (v === 'priority' ? d.urgent : d.status === v))
                        .length
                    }
                  </b>
                </button>
              ))}
            </div>
            <div className="td-meta">
              <strong>
                {id === 'my-shifts'
                  ? 'Availability & swaps'
                  : filtered.length + ' ' + (filtered.length === 1 ? 'record' : 'records')}
              </strong>
              <span>
                {data.property} · {data.zone}
              </span>
            </div>
            {!filtered.length && (
              <div className="td-empty">
                <Inbox size={30} />
                <h2>
                  {rows.length
                    ? 'No matching records'
                    : {
                        approvals: 'All caught up',
                        notifications: 'No recent notifications',
                        'my-shifts': 'No shift requests',
                        'stock-requests': 'No stock requests',
                        'shift-handover': 'No handovers yet',
                        'service-dispatch': 'No open service requests',
                      }[id]}
                </h2>
                <p>
                  {rows.length
                    ? 'Change the search or reset the filters.'
                    : {
                        approvals: 'New requests will appear here when they need review.',
                        notifications: 'Recent alerts will appear here.',
                        'my-shifts': 'Share your availability for an upcoming shift.',
                        'stock-requests': 'Choose Request stock to send a supply request.',
                        'shift-handover':
                          'Record a guest complaint or pass work to the next shift.',
                        'service-dispatch': 'Incoming work will appear automatically.',
                      }[id]}
                </p>
              </div>
            )}
            {filtered.slice(0, limit).map((row) => (
              <article
                className="td-row"
                key={row.id}
                data-hot={!!row.urgent}
                data-highlight={row.id === record || row.status === 'unread'}
              >
                <div>
                  <div className="td-identity">
                    <small>{title(row.kind)}</small>
                    <strong data-state={row.status}>{title(row.status)}</strong>
                  </div>
                  <h3>{row.title}</h3>
                  <p>{row.detail}</p>
                  {!!row.history?.length && (
                    <details>
                      <summary>
                        <History size={15} />
                        Activity ({row.history.length})
                      </summary>
                      {row.history.map((e, i) => (
                        <p key={i}>
                          <b>
                            {e.name} · {title(e.action)}
                          </b>{' '}
                          · {when(e.at, data.zone)} {e.note}
                        </p>
                      ))}
                    </details>
                  )}
                </div>
                <div className="td-site">
                  <b>{site(row)}</b>
                  {row.who && <span>{row.who}</span>}
                  <small>
                    <Clock3 size={13} /> {when(row.at, data.zone)}
                  </small>
                </div>
                <div className="td-actions">
                  {row.commands?.map((action) => (
                    <button key={action} disabled={disabled} onClick={() => create(action, row)}>
                      {labels[action]}
                    </button>
                  ))}
                  {history && row.status === 'unread' && (
                    <button
                      disabled={disabled}
                      onClick={() => void send({ action: 'read', ids: [row.id] })}
                    >
                      Mark read
                    </button>
                  )}
                  {(row.href && canSee(user, row.href.split('?')[0]!, hotel, row.outletId)) ||
                  row.href?.startsWith('/breakfast?') ||
                  row.href?.startsWith('/management/stock-documents?') ? (
                    <a href={row.href}>
                      {id === 'approvals' ? 'Review' : 'Open'}
                      <ArrowUpRight size={16} />
                    </a>
                  ) : null}
                </div>
              </article>
            ))}
            {limit < filtered.length && (
              <button className="td-more" onClick={() => more(limit + 20)}>
                Show more · {filtered.length - limit} remaining
              </button>
            )}
          </section>
          {edit && (
            <Editor
              data={data}
              initial={outlet}
              edit={edit}
              disabled={disabled}
              busy={busy}
              error={error}
              close={() => {
                open(undefined);
                fail('');
                refresh();
              }}
              send={send}
            />
          )}
        </>
      )}
    </main>
  );
}

function Editor({
  data,
  initial,
  edit,
  disabled,
  busy,
  error,
  send,
  close,
}: {
  data: DeskData;
  initial: string;
  edit: Edit;
  disabled: boolean;
  busy: boolean;
  error: string;
  send: (body: Record<string, unknown>) => Promise<void>;
  close: () => void;
}) {
  const { row, action, request } = edit;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const [outlet, pick] = useState(row?.outletId || initial || data.outlets[0]?.id || ''),
    [shift, choose] = useState('');
  const offer = data.shifts?.find((s) => s.id === shift);
  const items = data.products?.[outlet] ?? [];
  const note = !['assign', 'route', 'escalate'].includes(action),
    required = !row || ['comment', 'resolve', 'decline', 'reopen'].includes(action);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="td-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2 id="td-dialog">{labels[action]}</h2>
        <button disabled={busy} onClick={close} aria-label="Close">
          <X size={17} />
        </button>
      </header>
      {row && (
        <p>
          <strong>{row.title}</strong> · {row.detail}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (disabled) return;
          const f = new FormData(e.currentTarget);
          const v = (key: string) => String(f.get(key) ?? '').trim();
          const payload = { action, outlet: offer?.outletId ?? outlet };
          const comment = v('note');
          if (row)
            void send({
              ...payload,
              id: row.id,
              ...(action === 'assign'
                ? { assignee: v('assignee') || null, previous: row.previous ?? null }
                : action === 'route'
                  ? { team: v('team') }
                  : action === 'escalate'
                    ? {}
                    : { revision: row.revision, note: comment }),
            });
          else
            void send({
              ...payload,
              request,
              note: comment,
              ...(action === 'supply'
                ? { item: v('item'), qty: Number(v('qty')) }
                : action === 'swap'
                  ? { shift, assignee: v('assignee') }
                  : action === 'handover'
                    ? {
                        title: v('title'),
                        complaint: f.has('complaint'),
                        urgent: f.has('urgent'),
                        assignee: v('assignee') || undefined,
                      }
                    : { action: v('mode'), start: v('start'), end: v('end') }),
            });
        }}
      >
        <fieldset disabled={disabled}>
          {!row && action !== 'swap' && (
            <label>
              Outlet
              <select required value={outlet} onChange={(e) => pick(e.target.value)}>
                <Options list={data.outlets} />
              </select>
            </label>
          )}
          {action === 'availability' && (
            <>
              <label>
                Availability
                <select name="mode">
                  <option value="available">Available</option>
                  <option value="unavailable">Unavailable</option>
                </select>
              </label>
              <label>
                From · {data.zone}
                <input name="start" type="datetime-local" required />
              </label>
              <label>
                Until · {data.zone}
                <input name="end" type="datetime-local" required />
              </label>
            </>
          )}
          {action === 'supply' && (
            <>
              <label>
                Product
                <select key={outlet} required name="item">
                  <option value="">Choose an item</option>
                  <Options list={items} />
                </select>
              </label>
              {!items.length && (
                <p role="alert">No active tracked items are available for this outlet.</p>
              )}
              <label>
                Units
                <input
                  required
                  type="number"
                  min="1"
                  step="1"
                  max="100000"
                  name="qty"
                  defaultValue="1"
                />
              </label>
              <small>
                This creates a transfer request from shared stock. Stock moves only after store
                approval and dispatch.
              </small>
            </>
          )}
          {action === 'handover' && (
            <>
              <label>
                <input name="complaint" type="checkbox" /> Guest complaint
              </label>
              <small>
                Complaints are visible to the author, assigned staff member and handover managers.
                Use a room or order reference and omit private guest details.
              </small>
              <label>
                Subject
                <input required name="title" minLength={2} maxLength={100} />
              </label>
              <label>
                Incoming staff
                <select name="assignee" key={outlet}>
                  <option value="">Anyone on the next shift</option>
                  <Options list={data.people?.[outlet] ?? []} />
                </select>
              </label>
              <label className="td-check">
                <input name="urgent" type="checkbox" />
                Needs urgent attention
              </label>
            </>
          )}
          {action === 'swap' && (
            <>
              <label>
                Your upcoming shift
                <select required value={shift} onChange={(e) => choose(e.target.value)}>
                  <option value="">Choose a shift</option>
                  {data.shifts?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {data.outlets.find((o) => o.id === s.outletId)?.name} · {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Ask for cover
                <select required key={shift} name="assignee">
                  <option value="">Choose a colleague</option>
                  <Options list={offer?.people ?? []} />
                </select>
              </label>
              {offer && !offer.people.length && (
                <p role="alert">No eligible colleagues for this role and outlet.</p>
              )}
            </>
          )}
          {action === 'route' && (
            <label>
              Department
              <select required name="team">
                <option value="">Choose a team</option>
                {row?.teams?.map((t) => (
                  <option key={t} value={t}>
                    {title(t)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {action === 'assign' && (
            <label>
              Staff member
              <select required={!row?.previous} name="assignee">
                <option value="">
                  {row?.previous ? 'Remove assignment' : 'Choose a team member'}
                </option>
                <Options list={row?.choices?.filter((o) => o.id !== row.previous) ?? []} />
              </select>
            </label>
          )}
          {action === 'escalate' && (
            <p>Flag this request for immediate attention and notify the service team.</p>
          )}
          {action === 'approve' && row?.kind === 'swap' && (
            <p>Approval transfers this shift to the colleague who accepted cover.</p>
          )}
          {note && (
            <label>
              Note {required ? '' : '(optional)'}
              <textarea
                name="note"
                required={required}
                minLength={required ? 3 : 0}
                maxLength={action === 'supply' ? 160 : 500}
                rows={3}
              />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="td-primary">
            {busy ? 'Saving…' : action === 'handover' ? 'Share handover' : labels[action]}
          </button>
        </fieldset>
      </form>
    </dialog>
  );
}
