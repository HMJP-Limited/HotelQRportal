import { useState } from 'react';
import type { DeskData, DeskRow } from '@hotelqr/contracts';
import { ChevronDown, MailOpen, Inbox, Search, RefreshCw } from 'lucide-react';

const modes = ['Conversation', 'Outlet', 'Type', 'Day', 'None'] as const;
type Mode = (typeof modes)[number];
function outlet(data: DeskData, r: DeskRow) {
  return data.outlets.find((x) => x.id === r.outletId)?.name || (r.outletId ? 'Outlet' : 'Hotel');
}
export function threads(data: DeskData, rows: DeskRow[], mode: Mode) {
  const groups = new Map<string, DeskRow[]>();
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: data.zone, dateStyle: 'medium' });
  for (const r of [...rows].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const key =
      mode === 'Day'
        ? date.format(new Date(r.at))
        : mode === 'Type'
          ? r.kind
          : mode === 'Outlet'
            ? r.outletId || ''
            : mode === 'None'
              ? r.id
              : r.id.startsWith('report:')
                ? r.href || r.id
                : r.id.replace(/^(order|team):([^:]+):.+$/, '$1:$2');
    const group = groups.get(key) ?? [];
    group.push(r);
    groups.set(key, group);
  }
  return [...groups];
}
export function DeskInbox({
  data,
  site,
  select,
  locked,
  read,
  busy,
  refresh,
  review,
}: {
  data: DeskData;
  site: string;
  select: (v: string) => void;
  locked: boolean;
  read: (ids: string[]) => void;
  busy: boolean;
  refresh: () => void;
  review: (r: DeskRow) => (() => void) | undefined;
}) {
  const [mode, group] = useState<Mode>('Conversation'),
    [query, search] = useState(''),
    [status, filter] = useState(''),
    [open, expand] = useState<string>(),
    [picked, pick] = useState<string[]>([]);
  function reset() {
    pick([]);
    expand(undefined);
  }
  const rows = data.rows.filter(
    (r) =>
      (!site || !r.outletId || site === r.outletId) &&
      (!status || status === r.status) &&
      [r.title, r.detail, r.who, r.kind, outlet(data, r)]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const visible = threads(data, rows, mode),
    selected = rows.filter((r) => picked.includes(r.id));
  const unread = (items: DeskRow[]) => items.filter((r) => r.status === 'unread').map((r) => r.id);
  const ids = unread(picked.length ? selected : rows);
  function toggle(items: DeskRow[], on: boolean) {
    const keys = new Set(items.map((r) => r.id));
    pick(on ? [...new Set([...picked, ...keys])] : picked.filter((id) => !keys.has(id)));
  }
  const stamp = new Intl.DateTimeFormat('en-GB', {
    timeZone: data.zone,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <section className="mailbox" aria-label="Notification inbox">
      <div className="mail-controls">
        <label className="mail-search">
          <Search size={18} />
          <input
            type="search"
            aria-label="Search notifications"
            placeholder="Search notifications"
            value={query}
            onChange={(e) => {
              reset();
              search(e.target.value);
            }}
          />
        </label>
        {!locked && (
          <select
            aria-label="Outlet"
            value={site}
            onChange={(e) => {
              reset();
              select(e.target.value);
            }}
          >
            <option value="">All outlets</option>
            {data.outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        )}
        <label>
          Group by{' '}
          <select
            value={mode}
            onChange={(e) => {
              reset();
              group(e.target.value as Mode);
            }}
          >
            {modes.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="mail-bar">
        <input
          type="checkbox"
          aria-label="Select all matching notifications"
          disabled={!rows.length}
          checked={!!rows.length && rows.length === selected.length}
          ref={(el) => {
            if (el) el.indeterminate = !!selected.length && selected.length < rows.length;
          }}
          onChange={(e) => toggle(rows, e.target.checked)}
        />
        <button aria-label="Refresh notifications" onClick={refresh}>
          <RefreshCw size={16} />
        </button>
        {['', 'unread', 'read'].map((v) => (
          <button
            key={v}
            aria-pressed={status === v}
            onClick={() => {
              reset();
              filter(v);
            }}
          >
            {v === 'unread' ? 'Unread' : v ? 'Read' : 'All'}
          </button>
        ))}
        <span>{selected.length ? selected.length + ' selected' : rows.length + ' messages'}</span>
        <button
          disabled={busy || !ids.length}
          onClick={() => {
            read(ids);
            pick([]);
          }}
        >
          <MailOpen size={16} />
          Mark {picked.length ? 'selected' : 'all'} read ({ids.length})
        </button>
      </div>
      {!rows.length && (
        <div className="ws-empty">
          <Inbox />
          No matching notifications
        </div>
      )}
      {visible.map(([key, items]) => {
        const r = items[0]!,
          count = unread(items).length,
          checked = items.filter((x) => picked.includes(x.id)).length;
        const label =
          mode === 'Outlet'
            ? outlet(data, r)
            : mode === 'Day'
              ? key
              : mode === 'Type'
                ? r.kind
                : r.who || outlet(data, r);
        return (
          <div
            key={key}
            className={'mail-thread' + (count ? ' unread' : '') + (checked ? ' picked' : '')}
          >
            <div className="mail-row">
              <input
                aria-label={'Select ' + label + ' ' + r.title}
                type="checkbox"
                checked={checked === items.length}
                ref={(el) => {
                  if (el) el.indeterminate = !!checked && checked < items.length;
                }}
                onChange={(e) => toggle(items, e.target.checked)}
              />
              <button
                className="mail-subject"
                aria-expanded={open === key}
                onClick={() => expand(open === key ? undefined : key)}
              >
                <strong>
                  {label} {items.length > 1 && <small>({items.length})</small>}
                </strong>
                <span>
                  {count > 0 && <b className="ws-tag">{count} unread</b>} {r.urgent && 'Urgent · '}
                  {r.title} <em> — {r.detail}</em>
                </span>
                <time>{stamp.format(new Date(r.at))}</time>
                <ChevronDown size={16} />
              </button>
            </div>
            {open === key &&
              items.map((m) => {
                const go = review(m);
                return (
                  <article key={m.id}>
                    <small>
                      {m.kind} · {outlet(data, m)} · {stamp.format(new Date(m.at))} · {m.status}
                    </small>
                    <h3>{m.title}</h3>
                    <p>{m.detail}</p>
                    {go && <button onClick={go}>Review</button>}
                    {m.status === 'unread' && (
                      <button disabled={busy} onClick={() => read([m.id])}>
                        Mark read
                      </button>
                    )}
                  </article>
                );
              })}
          </div>
        );
      })}
    </section>
  );
}
