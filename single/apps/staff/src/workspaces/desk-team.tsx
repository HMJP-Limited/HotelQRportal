import type { DeskName, DeskData, DeskRow, DeskOption } from '@hotelqr/contracts';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.js';

export function useQueue(p: string, user: string, id: DeskName, enabled = true) {
  return useQuery({
    queryKey: ['role-queue', user, p, id],
    queryFn: () => api<DeskData>('/api/v1/staff/desks/' + p + '/' + id),
    enabled,
    retry: false,
    refetchInterval: 60000,
  });
}
type Draft = { action: string; request: string; row?: DeskRow };
const stamp = (v: string | number, zone: string) =>
  new Date(v).toLocaleString('en-GB', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' });
const options = (values?: DeskOption[]) =>
  values?.map((x) => (
    <option key={x.id} value={x.id}>
      {x.name}
    </option>
  ));
const captions: Record<string, string> = {
  handover: 'New handover',
  supply: 'Request stock',
  available: 'Share availability',
  swap: 'Request shift swap',
  assign: 'Assign staff',
  route: 'Route to team',
};
const actionName = (key: string) => captions[key] || key.charAt(0).toUpperCase() + key.slice(1);
type Rota = {
  outlets: {
    id: string;
    name: string;
    periods: { name: string; start: number; end: number; day: string }[];
    off: string[];
    ambiguous: string[];
  }[];
};
function Command({
  draft,
  data,
  site,
  busy,
  send,
  cancel,
}: {
  draft: Draft;
  data: DeskData;
  site: string;
  busy: boolean;
  send: (body: object) => void;
  cancel: () => void;
}) {
  const { action, row, request } = draft;
  const [location, set] = useState(site || data.outlets[0]?.id || '');
  const [shift, choose] = useState(data.shifts?.[0]?.id || '');
  const offer = data.shifts?.find((s) => s.id === shift);
  const outlet = row?.outletId || (action === 'swap' ? offer?.outletId : location) || '';
  const assignment = action === 'assign' || action === 'swap' || action === 'handover';
  return (
    <form
      className="rk-card"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const field = (name: string) => String(form.get(name) || '').trim();
        const note = field('note'),
          assignee = field('assignee');
        if (row)
          send({
            id: row.id,
            action,
            outlet,
            ...(action === 'route'
              ? { team: field('team') }
              : action === 'assign'
                ? { assignee: assignee || null, previous: row.previous ?? null }
                : action === 'escalate'
                  ? {}
                  : { revision: row.revision, note }),
          });
        else
          send({
            action,
            outlet,
            note,
            request,
            ...(action === 'handover'
              ? {
                  title: field('title'),
                  complaint: form.has('complaint'),
                  urgent: form.has('urgent'),
                  assignee: assignee || undefined,
                }
              : action === 'supply'
                ? { item: field('item'), qty: Number(field('qty')) }
                : action === 'swap'
                  ? { shift, assignee }
                  : { action: field('mode'), start: field('start'), end: field('end') }),
          });
      }}
    >
      <h2>
        {actionName(action)} {row && '· ' + row.title}
      </h2>
      <fieldset disabled={busy} className="rk-tools">
        {!row && action !== 'swap' && (
          <label>
            Outlet
            <select required value={location} onChange={(e) => set(e.target.value)}>
              {options(data.outlets)}
            </select>
          </label>
        )}
        {action === 'swap' && (
          <label>
            Shift
            <select required value={shift} onChange={(e) => choose(e.target.value)}>
              {options(data.shifts)}
            </select>
          </label>
        )}
        {action === 'handover' && (
          <>
            <label>
              <input name="complaint" type="checkbox" /> Guest complaint
            </label>
            <small>
              Complaints are visible to the author, assigned staff member and handover managers. Use
              a room or order reference and omit private guest details.
            </small>
            <label>
              Subject
              <input name="title" required minLength={2} maxLength={100} />
            </label>
            <label>
              Urgent
              <input name="urgent" type="checkbox" />
            </label>
          </>
        )}
        {assignment && (
          <label>
            Team member
            <select
              key={outlet + shift}
              name="assignee"
              required={action === 'swap'}
              defaultValue={row?.previous || ''}
            >
              <option value="">{action === 'swap' ? 'Choose cover' : 'Unassigned'}</option>
              {options(row?.choices ?? (action === 'swap' ? offer?.people : data.people?.[outlet]))}
            </select>
          </label>
        )}
        {action === 'available' && (
          <>
            <label>
              Availability
              <select name="mode">
                <option value="available">Available</option>
                <option value="unavailable">Unavailable</option>
              </select>
            </label>
            <label>
              Start · {data.zone}
              <input name="start" type="datetime-local" required />
            </label>
            <label>
              End
              <input name="end" type="datetime-local" required />
            </label>
          </>
        )}
        {action === 'supply' && (
          <>
            <label>
              Product
              <select key={outlet} required name="item">
                <option value="">Choose product</option>
                {options(data.products?.[outlet])}
              </select>
            </label>
            <label>
              Quantity
              <input name="qty" required type="number" min={1} max={100000} />
            </label>
          </>
        )}
        {action === 'route' && (
          <label>
            Team
            <select name="team" required>
              {row?.teams?.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        )}
        {!['assign', 'route', 'escalate'].includes(action) && (
          <label>
            Note
            <input
              name="note"
              required={!row || ['comment', 'resolve', 'decline', 'reopen'].includes(action)}
              minLength={3}
              maxLength={action === 'supply' ? 160 : 500}
            />
          </label>
        )}
        <button disabled={!outlet}>Confirm</button>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
      </fieldset>
    </form>
  );
}
export function TeamQueue({
  p,
  user,
  id,
  outlet,
  go,
  allowed,
}: {
  p: string;
  user: string;
  id: DeskName;
  outlet: string;
  go: (id: string, record?: string, incurred?: string) => void;
  allowed: string[];
}) {
  const client = useQueryClient();
  const queue = useQueue(p, user, id);
  const rota = useQuery({
    queryKey: ['role-rota', user, p],
    enabled: id === 'my-shifts',
    queryFn: () => api<Rota>('/api/v1/staff/properties/' + p + '/my-shifts'),
  });
  const [text, find] = useState(''),
    [status, filter] = useState(''),
    [site, select] = useState(outlet),
    [draft, edit] = useState<Draft>();
  const save = useMutation({
    mutationFn: (body: object) =>
      api('/api/v1/staff/desks/' + p + '/' + id, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: async () => {
      edit(undefined);
      await Promise.all(
        [
          ['role-queue', user, p],
          ['role-rota', user, p],
          ['stores', p],
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
    },
  });
  const begin = (action: string, row?: DeskRow) => {
    save.reset();
    edit({ action, row, request: crypto.randomUUID() });
    window.scrollTo(0, 0);
  };
  const data = queue.data;
  if (queue.isError) return <p role="alert">{queue.error.message}</p>;
  if (!data) return <p>Loading work…</p>;
  const rows = data.rows.filter(
    (r) =>
      (!site || !r.outletId || site === r.outletId) &&
      (!status || status === r.status) &&
      [r.title, r.detail, r.who, r.kind, r.status]
        .join(' ')
        .toLowerCase()
        .includes(text.trim().toLowerCase()),
  );
  const unread = rows.filter((r) => r.status === 'unread').map((r) => r.id);
  const create =
    id === 'my-shifts'
      ? ['available', ...(data.shifts?.length ? ['swap'] : [])]
      : id === 'shift-handover'
        ? ['handover']
        : id === 'stock-requests'
          ? ['supply']
          : [];
  const disabled = !!draft || save.isPending;
  return (
    <>
      <div className="rk-tools">
        <label>
          Search records
          <input type="search" value={text} onChange={(e) => find(e.target.value)} />
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => filter(e.target.value)}>
            <option value="">All statuses</option>
            {[...new Set(data.rows.map((r) => r.status))].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        {!outlet && data.outlets.length > 0 && (
          <label>
            Outlet
            <select disabled={disabled} value={site} onChange={(e) => select(e.target.value)}>
              <option value="">All outlets</option>
              {options(data.outlets)}
            </select>
          </label>
        )}
        {create.map((c) => (
          <button key={c} disabled={disabled} onClick={() => begin(c)}>
            {actionName(c)}
          </button>
        ))}
        {id === 'notifications' && (
          <button
            disabled={disabled || !unread.length}
            onClick={() => save.mutate({ action: 'read', ids: unread.slice(0, 800) })}
          >
            Mark read ({Math.min(800, unread.length)})
          </button>
        )}
      </div>
      {draft && (
        <Command
          draft={draft}
          data={data}
          site={site}
          busy={save.isPending}
          send={save.mutate}
          cancel={() => {
            edit(undefined);
            save.reset();
          }}
        />
      )}
      {save.isError && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && <p role="status">Saved</p>}
      {id === 'my-shifts' && (
        <section className="rk-card">
          <h2>My rota · {data.zone}</h2>
          {rota.isError ? (
            <p role="alert">{rota.error.message}</p>
          ) : (
            rota.data?.outlets
              .filter((o) => !site || o.id === site)
              .map((o) => (
                <div key={o.id}>
                  <strong>{o.name}</strong>
                  {o.periods
                    .filter((t) => t.day >= data.today || t.end > Date.now())
                    .map((t) => (
                      <p key={t.start + t.name}>
                        {t.name} · {stamp(t.start, data.zone)} – {stamp(t.end, data.zone)}
                      </p>
                    ))}
                  {!!o.off.length && <p>Off · {o.off.join(', ')}</p>}
                  {!!o.ambiguous.length && (
                    <p>Confirm conflicting dates with your manager · {o.ambiguous.join(', ')}</p>
                  )}
                </div>
              ))
          )}
        </section>
      )}
      <p>{rows.length} matching records</p>
      {rows.map((r) => {
        const [path, query] = r.href?.split('?') ?? [];
        const params = new URLSearchParams(query);
        const target = (
          {
            '/management/stock-documents': 'detail',
            '/finance': 'expenses',
            '/reports': 'library',
            '/all-orders': 'transactions',
            '/shift-handover': 'shift-handover',
            '/my-shifts': 'my-shifts',
          } as Record<string, string>
        )[path || ''];
        return (
          <article className="rk-card" key={r.id}>
            <small>
              {r.urgent ? 'URGENT · ' : ''}
              {r.kind} · {r.status} · {stamp(r.at, data.zone)} · {r.who}
            </small>
            <h2>{r.title}</h2>
            <p>{r.detail}</p>
            {!!r.history?.length && (
              <details>
                <summary>History</summary>
                {r.history.map((h, i) => (
                  <p key={i}>
                    {stamp(h.at, data.zone)} · {h.name} · {h.action} {h.note}
                  </p>
                ))}
              </details>
            )}
            <div className="rk-tools">
              {r.commands?.map((c) => (
                <button key={c} disabled={disabled} onClick={() => begin(c, r)}>
                  {actionName(c)}
                </button>
              ))}
              {target && allowed.includes(target) && (
                <button
                  onClick={() =>
                    go(
                      target,
                      params.get('document') ||
                        params.get('record') ||
                        params.get('expense') ||
                        undefined,
                      params.get('incurred') || undefined,
                    )
                  }
                >
                  Review
                </button>
              )}
              {id === 'notifications' && r.status === 'unread' && (
                <button
                  disabled={disabled}
                  onClick={() => save.mutate({ action: 'read', ids: [r.id] })}
                >
                  Mark read
                </button>
              )}
            </div>
          </article>
        );
      })}
    </>
  );
}
