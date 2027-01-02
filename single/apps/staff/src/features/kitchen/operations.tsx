import { Labels, labelMatch, type Flags } from './labels.js';
import { cash, totals, type Amounts } from './service-reports.js';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, RefreshCw, Printer, Clock3 } from 'lucide-react';
import { currentUser } from '../../lib/auth.js';
import { api } from '../../lib/api.js';
import { pos, receiptPrinter } from '../../desktop/bridge.js';
import { printPosOrder } from '../assisted-orders/order-document.js';
import { save, change, output, endpoint, type Notice } from './centre.js';
import './operations.css';
export const sections: Record<string, string> = {
  placed: 'New tickets',
  operations: 'Live orders',
  ready: 'Ready & handover',
  history: 'Ticket history',
  prints: 'Print centre',
  stores: 'Kitchen stock',
  breakfast: 'Breakfast availability',
  team: 'Team & timing',
  reports: 'Reports & sign-off',
};
type Event = {
  subject: string;
  action: string;
  name: string;
  created: string;
  note?: string;
  detail?: {
    note: string;
    duty?: string;
    permissions?: string[];
    station?: string;
    value?: number;
    variance?: number;
  };
};
type Row = {
  labels?: Flags;
  amounts?: Amounts;
  revision: number;
  id: string;
  orderId: string;
  stage: string;
  number: string;
  record: string;
  origin: string;
  split: boolean;
  incoming: boolean;
  executive: boolean;
  accepted?: string;
  placed: string;
  ready?: string;
  out?: string;
  delivered?: string;
  release?: string;
  orderedBy: string;
  runner: string;
  chef?: string;
  print: string;
  issue?: string;
  reason?: string;
  actions: Event[];
  trace: Event[];
  elapsed: number;
  minutes: number;
  level: string;
  priority?: string;
  eta: string;
  items: {
    amount?: number;
    name: string;
    sku: string;
    category: string;
    categoryId: string;
    station: string;
    status: string;
    qty: number;
    notes: string;
    allergens: string[];
    cost: number | null;
  }[];
};
type Stock = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  balance: number;
  reserved: number;
  opening: number;
  closing: number;
  added: number;
  waste: number;
  used: number;
  variance: number;
  mode: string;
  yield: string;
  ingredients?: { item: string; quantity: number; unit: string }[];
  substitution?: string;
  cost: number | null;
  lots?: { batch: string; expires: string; qty: number }[];
};
type Desk = {
  property: string;
  catalogue?: Row['items'];
  today: string;
  zone: string;
  start: string;
  end: string;
  rows: Row[];
  notes: Event[];
  profiles: Event[];
  targets: Event[];
  rights: Record<string, boolean>;
  team: { id: string; name: string; roles: string[] }[];
  shifts: { id: string; name: string; startsAt: string; endsAt: string }[];
  stock?: Stock[];
  counts?: Event[];
  documents?: {
    id: string;
    number: string;
    revision: number;
    destination: string;
    kind: string;
    state: string;
    qty: string;
    name: string;
    note: string;
    author: string;
  }[];
  notices?: Notice[];
};
const live = ['issue', 'waiting', 'placed', 'accepted', 'preparing', 'ready', 'collected'];
const rights = [
  'claim',
  'assign',
  'handoff',
  'review',
  'targets',
  'inventory',
  'production',
  'waste',
];
const templates: Record<string, string[]> = {
  Assistant: ['claim'],
  Chef: ['claim', 'handoff'],
  'Station chef': ['claim', 'handoff', 'production'],
  'Head chef': rights,
  Supervisor: ['claim', 'assign', 'handoff', 'review', 'targets'],
  Storekeeper: ['inventory', 'waste'],
  Runner: ['handoff'],
};
function excel(lines: string[][]) {
  const clean = (v: string) =>
    String(v ?? '')
      .replace(/[&<>]/g, (k) => (k === '&' ? '&amp;' : k === '<' ? '&lt;' : '&gt;'))
      .replace(/[\u0000-\u0008\u000B-\u001F]/g, '');
  const xml =
    '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Kitchen"><Table>' +
    lines
      .map(
        (row) =>
          '<Row>' +
          row.map((v) => '<Cell><Data ss:Type="String">' + clean(v) + '</Data></Cell>').join('') +
          '</Row>',
      )
      .join('') +
    '</Table></Worksheet></Workbook>';
  const a = document.createElement('a');
  a.download = 'Kitchen.xml';
  a.href = URL.createObjectURL(new Blob([xml], { type: 'application/vnd.ms-excel' }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function Operations({
  outlet,
  station,
  kitchen,
  view,
}: {
  outlet: string;
  station: string;
  kitchen: string;
  view: string;
}) {
  const user = currentUser()!,
    client = useQueryClient(),
    [from, F] = useState(''),
    [to, T] = useState(''),
    [shift, S] = useState(''),
    [text, Q] = useState(''),
    [filter, L] = useState(''),
    [page, P] = useState(0),
    [sort, O] = useState('Newest'),
    [id, I] = useState(''),
    [msg, M] = useState(''),
    [busy, B] = useState(false),
    [duty, D] = useState('Chef'),
    [member, W] = useState(''),
    [permissions, H] = useState(templates.Chef!),
    [pin, A] = useState(''),
    [kind, K] = useState('Transfer'),
    [note, N] = useState(''),
    [who, U] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const reports = view === 'reports',
    stores = view === 'stores',
    prints = view === 'prints',
    team = view === 'team',
    history = reports || view === 'history',
    ready = view === 'ready';
  const scope = {
    view: history ? 'history' : stores ? 'stores' : prints ? 'prints' : 'live',
    ...(station !== 'all' && { station }),
    ...(kitchen && { kitchen }),
    ...(from && { from }),
    ...(to && { to }),
    ...(shift && { shift }),
  };
  const q = useQuery({
    queryKey: ['kitchen-ops', user.id, outlet, scope],
    queryFn: () => api<Desk>(endpoint(outlet) + '?' + new URLSearchParams(scope)),
    refetchInterval: history || stores ? false : 15000,
    retry: false,
  });
  const windows = useQuery({
    queryKey: ['windows-kitchen', user.id],
    enabled: prints && !!pos,
    queryFn: async () => ({ devices: await pos!.printers(), jobs: await pos!.jobs(user.id) }),
    refetchInterval: 15000,
  });
  const d = q.data;
  const delayed = useRef(new Set<string>());
  useEffect(() => {
    if (view !== 'operations' || !d?.rights.claim) return;
    const next = d.rows.find(
      (t) =>
        ['placed', 'accepted', 'preparing'].includes(t.stage) &&
        t.level === 'Overdue' &&
        !delayed.current.has(t.id) &&
        !t.actions.some((a) => a.action === 'escalate'),
    );
    if (!next) return;
    delayed.current.add(next.id);
    void save(outlet, { action: 'escalate', subject: next.id }).catch(() =>
      delayed.current.delete(next.id),
    );
  }, [view, d, outlet]);
  const selected = d?.rows.find((r) => r.id === id);
  useEffect(() => {
    P(0);
  }, [filter, text, from, to, shift, sort]);
  useEffect(() => {
    if (selected) dialog.current?.showModal();
  }, [selected?.id]);
  async function run(fn: () => Promise<unknown>) {
    if (busy) return;
    B(true);
    M('');
    try {
      const result = await fn();
      M(typeof result === 'string' ? result : 'Saved.');
      N('');
      await client.invalidateQueries({ queryKey: ['kitchen-ops', user.id, outlet] });
      await client.invalidateQueries({ queryKey: ['kitchen-day', user.id, outlet] });
    } catch (e) {
      M(e instanceof Error ? e.message : 'Check the current record before retrying.');
    } finally {
      B(false);
    }
  }
  function post(action: string, subject: string, options: object = {}) {
    void run(() => save(outlet, { action, subject, ...options }));
  }
  if (!d)
    return (
      <div className="ko">
        {q.isError ? (
          <p role="alert">
            {q.error.message}{' '}
            <button
              onClick={() => {
                void q.refetch();
                if (prints && pos) void windows.refetch();
              }}
            >
              Try again
            </button>
          </p>
        ) : (
          'Loading kitchen records…'
        )}
      </div>
    );
  async function splitAction(ticket: Row, requested: string) {
    const base = '/api/v1/staff/pos-operations/' + d!.property + '/tickets';
    const board = await api<{ tickets: import('../preparation.js').Ticket[] }>(
      base + '?receiver=' + encodeURIComponent(outlet),
    );
    const t = board.tickets.find((x) => x.id === ticket.id && x.destination === outlet);
    if (!t || !t.work || t.archived_at || t.revision !== ticket.revision)
      throw Error('Refresh the split queue and check station access.');
    const action =
      requested === 'print' ? (t.print_state === 'pending' ? 'claim' : 'reprint') : requested;
    if (action === 'reprint' && note.trim().length < 5)
      throw Error('Enter a reprint reason of at least five characters.');
    const send = (action: string) =>
      api(base + '/' + t.id, {
        method: 'POST',
        body: JSON.stringify({ action, revision: t.revision, reason: note || undefined }),
      });
    await send(action);
    if (requested === 'print') {
      try {
        await (
          await import('../preparation.js')
        ).printTicket(t, user.id, action === 'reprint', false);
      } catch (e) {
        await send('failed');
        throw e;
      }
      await send('sent');
    }
    await client.invalidateQueries({ queryKey: ['preparation'] });
  }
  const time = (v?: string) =>
    v
      ? new Date(v).toLocaleString('en-GB', {
          timeZone: d.zone,
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '—';
  const r = d.rights;
  const matches = (value: string) => value.toLowerCase().includes(text.toLowerCase().trim());
  const base = d.rows.filter(
    (o) =>
      history || prints || (ready ? ['ready', 'collected', 'delivered'] : live).includes(o.stage),
  );
  const late = base.filter(
    (o) =>
      o.level === 'Overdue' && ['placed', 'waiting', 'accepted', 'preparing'].includes(o.stage),
  );
  const list = base
    .filter(
      (o) =>
        (labelMatch(text, { ...o.labels, status: o.stage, split: o.labels?.split ?? o.split }) ??
          matches(
            [
              o.number,
              o.record,
              o.orderedBy,
              o.chef,
              o.origin,
              o.runner,
              ...o.items.map((i) => i.name + ' ' + i.sku),
            ].join(' '),
          )) &&
        (!filter ||
          filter === o.stage ||
          (filter === 'Overdue' && late.includes(o)) ||
          (filter === 'Issues' && o.issue) ||
          (filter === 'Split' && o.split) ||
          (filter === 'Executive' && o.executive) ||
          (filter === 'Escalated' && o.actions.some((a) => a.action === 'escalate'))),
    )
    .sort((a, b) =>
      sort === 'Priority'
        ? ['Urgent', 'VIP', 'Normal'].indexOf(a.priority || 'Normal') -
          ['Urgent', 'VIP', 'Normal'].indexOf(b.priority || 'Normal')
        : sort === 'Oldest'
          ? a.placed.localeCompare(b.placed)
          : sort === 'ETA'
            ? a.eta.localeCompare(b.eta)
            : b.placed.localeCompare(a.placed),
    );
  const max = Math.max(0, Math.ceil(list.length / 15) - 1),
    offset = Math.min(page, max) * 15;
  const stats = (rows: Row[]) => [
    rows.length + ' tickets',
    rows.filter((o) => o.stage === 'ready').length + ' uncollected',
    rows.filter((o) => o.stage === 'delivered').length + ' delivered',
    rows.filter((o) => o.issue).length + ' issues',
    rows.filter((o) => o.split).length + ' split',
    rows.filter((o) => ['cancelled', 'voided', 'rejected'].includes(o.stage)).length + ' stopped',
    rows.filter((o) => o.level === 'Overdue' && o.ready).length + ' late at ready',
  ];
  const chefs = Array.from(new Set(list.map((o) => o.chef || 'Unassigned'))).map((name) => {
    const rows = list.filter((o) => (o.chef || 'Unassigned') === name),
      done = rows.filter((o) => o.ready);
    return [
      name,
      ...stats(rows),
      done.length
        ? Math.round(done.reduce((s, o) => s + o.elapsed, 0) / done.length) + ' min avg'
        : 'No completed prep',
    ];
  });
  const stock = (d.stock ?? []).filter((i) => matches(i.name + ' ' + i.sku));
  const money = (v: number | null) => (v == null ? '—' : 'NGN ' + (v / 100).toFixed(2));
  const logs = (a: Event[]) =>
    a.map((e) => [time(e.created), e.name, e.action, e.detail?.note || e.note || '']);
  const stockLines = [
    [
      'Stock',
      'Opening',
      'Added',
      'Used',
      'Waste',
      'Adjustments',
      'Closing',
      'Unit cost',
      'Waste cost',
    ],
    ...stock.map((i) => [
      i.name,
      ...[i.opening, i.added, i.used, i.waste, i.variance, i.closing].map(String),
      money(i.cost),
      money(i.cost == null ? null : i.cost * i.waste),
    ]),
    ...(d.counts ?? []).map((e) => [
      time(e.created),
      e.name,
      e.detail?.note || '',
      stock.find((i) => i.id === e.subject)?.name || e.subject,
      'Count ' + e.detail?.value,
      'Variance ' + e.detail?.variance,
    ]),
    ...(d.documents ?? []).map((x) => [x.number, x.name, x.kind, x.state, x.qty, x.author]),
  ];
  const amounts = list.some((o) => !!o.amounts)
    ? [
        ...totals(list.flatMap((o) => (o.amounts && !o.executive ? [o.amounts] : []))),
        [
          'Executive orders',
          cash(list.reduce((sum, o) => sum + (o.executive ? (o.amounts?.total ?? 0) : 0), 0)),
        ],
      ]
    : [];
  const summary = [
    [time(d.start) + ' – ' + time(d.end), d.zone],
    [station, kitchen || 'All kitchens', filter, text],
    ...(stores
      ? stockLines
      : [
          stats(list),
          ...amounts,
          ...chefs,
          [
            'Ticket',
            'Placed',
            'Origin',
            'Type',
            'Placed by',
            'Chef',
            'Stage',
            'Timing',
            'Print',
            'Issue',
            'Service',
            'VAT',
            'Total',
            'Due',
          ],
          ...list.flatMap((o) => [
            [
              o.number,
              time(o.placed),
              o.origin,
              o.split ? 'Split' : o.executive ? 'Executive' : 'Direct',
              o.orderedBy,
              o.chef || '—',
              o.stage,
              o.elapsed + '/' + o.minutes + ' min',
              o.print,
              o.issue || o.reason || '',
              ...(o.amounts
                ? [o.amounts.service, o.amounts.vat, o.amounts.total, o.amounts.due].map(cash)
                : []),
            ],
            ...o.items.map((i) => [
              i.name,
              String(i.qty),
              i.station,
              i.status,
              money(i.cost == null ? null : i.cost * i.qty),
              i.amount == null ? '' : 'Sales ' + cash(i.amount),
            ]),
            ...logs([...o.actions, ...o.trace]),
          ]),
          ...logs(d.notes ?? []),
        ]),
    ['I independently verified these kitchen records and exceptions.'],
    ['Supervisor ____________________'],
    ['Signature ______________ Date __________'],
  ];
  const exports = (
    <div className="ko-line">
      {['A4', 'POS', 'PDF'].map((v) => (
        <button
          key={v}
          onClick={() =>
            void run(() =>
              output(
                outlet,
                stores ? 'KITCHEN STOCK' : 'KITCHEN OPERATIONS',
                summary.map((line) => line.filter(Boolean).join(' · ')),
                v,
              ),
            )
          }
        >
          {v === 'PDF' ? 'Save PDF' : 'Print ' + v}
        </button>
      ))}
      <button onClick={() => excel(summary)}>Excel</button>
    </div>
  );
  function period(days: number) {
    const end = d!.today,
      start = new Date(end + 'T00:00:00Z');
    start.setUTCDate(start.getUTCDate() - days + 1);
    S('');
    F(start.toISOString().slice(0, 10));
    T(end);
  }
  const teamOptions = d.team.map((m) => (
    <option key={m.id} value={m.id}>
      {m.name} · {m.roles.join(', ')}
    </option>
  ));
  return (
    <section className="ko">
      <header className="ko-line">
        <h2>{sections[view]}</h2>
        <button
          onClick={() => {
            void q.refetch();
            if (prints && pos) void windows.refetch();
          }}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </header>
      {q.isError && <p role="alert">Refresh failed. Check connection before acting.</p>}
      <p role="status">{msg}</p>
      <fieldset disabled={busy}>
        {(history || stores || prints) && (
          <div className="ko-line">
            <button onClick={() => period(1)}>Today</button>
            <button onClick={() => period(7)}>7 days</button>
            <button onClick={() => period(30)}>30 days</button>
            <button
              onClick={() => {
                F(d.today.slice(0, 8) + '01');
                T(d.today);
                S('');
              }}
            >
              This month
            </button>
            <input
              aria-label="From"
              type="date"
              value={from || d.today}
              onChange={(e) => {
                F(e.target.value);
                S('');
              }}
            />
            <input
              aria-label="Through"
              type="date"
              value={to || from || d.today}
              onChange={(e) => {
                T(e.target.value);
                S('');
              }}
            />
            <select aria-label="Shift" value={shift} onChange={(e) => S(e.target.value)}>
              <option value="">All shifts</option>
              {d.shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {time(s.startsAt)} – {time(s.endsAt)}
                </option>
              ))}
            </select>
          </div>
        )}
        {team ? (
          <>
            <h3>Preparation targets</h3>
            <p>
              Product overrides category, then outlet. Longest item determines the ticket ETA. Amber
              starts at 80%.
            </p>
            {r.targets && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  post('target', String(f.get('subject')), { value: Number(f.get('minutes')) });
                }}
              >
                <input
                  list="targets"
                  name="subject"
                  placeholder="default, sku/… or category/…"
                  required
                  defaultValue="default"
                />
                <datalist id="targets">
                  {Array.from(
                    new Map(
                      (d.catalogue ?? d.rows.flatMap((o) => o.items)).flatMap(
                        (i) =>
                          [
                            ['sku/' + i.sku, i.name],
                            ['category/' + i.categoryId, i.category],
                          ] as [string, string][],
                      ),
                    ),
                  ).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </datalist>
                <input
                  aria-label="Minutes"
                  name="minutes"
                  type="number"
                  required
                  min="1"
                  max="1440"
                  defaultValue="30"
                />
                <button>Save target</button>
              </form>
            )}
            {d.targets
              .filter((e, n) => d.targets.findIndex((t) => e.subject === t.subject) === n)
              .map((e) => (
                <p key={e.subject}>
                  {e.subject} · {e.detail?.value} minutes
                </p>
              ))}
            {r.manager && (
              <>
                <h3>Kitchen duties</h3>
                <p>
                  These permissions apply to kitchen operations at this outlet. Existing login roles
                  stay unchanged.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    post('profile', member, { permissions, duty, station: pin || undefined });
                  }}
                >
                  <select
                    aria-label="Kitchen employee"
                    required
                    value={member}
                    onChange={(e) => {
                      const m = e.target.value;
                      W(m);
                      const v = d.profiles.find((p) => p.subject === m)?.detail;
                      D(v?.duty || 'Chef');
                      A(v?.station || '');
                      H(v?.permissions ?? templates.Chef!);
                    }}
                  >
                    <option value="">Select employee</option>
                    {d.team
                      .filter((m) => m.id !== user.id && m.roles.includes('kitchen'))
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                  <select
                    aria-label="Duties"
                    value={duty}
                    onChange={(e) => {
                      D(e.target.value);
                      H(templates[e.target.value]!);
                    }}
                  >
                    {Object.keys(templates).map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                  <select aria-label="Duty station" value={pin} onChange={(e) => A(e.target.value)}>
                    <option value="">All stations</option>
                    {['hot', 'cold', 'pastry', 'general', 'bar'].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                  {rights.map((t) => (
                    <label key={t}>
                      <input
                        type="checkbox"
                        checked={permissions.includes(t)}
                        onChange={(e) =>
                          H(
                            e.target.checked
                              ? [...permissions, t]
                              : permissions.filter((v) => v !== t),
                          )
                        }
                      />
                      {t}
                    </label>
                  ))}
                  <button>Save duties</button>
                </form>
              </>
            )}
          </>
        ) : prints ? (
          <>
            <h3>Windows queue</h3>
            {windows.isError && <p role="alert">Unable to refresh local print jobs.</p>}
            {windows.data ? (
              <>
                <p>
                  {receiptPrinter()} ·{' '}
                  {windows.data.devices.includes(receiptPrinter()) ? 'Installed' : 'Unavailable'} ·
                  Check paper and connectivity at the printer.
                </p>
                <label>
                  Backup if the selected queue is missing{' '}
                  <select
                    defaultValue={localStorage.getItem('kds-backup:' + outlet) || ''}
                    onChange={(e) => localStorage.setItem('kds-backup:' + outlet, e.target.value)}
                  >
                    <option value="">No backup</option>
                    {windows.data.devices.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
                <PrintHistory jobs={windows.data.jobs} time={time} />
              </>
            ) : (
              <p>Open Desktop for installed queues and local job history.</p>
            )}
            <h3>Change notices</h3>
            {!d.notices?.length && <p>No change notices for this period.</p>}
            {d.notices?.map((n) => (
              <div className="ko-line" key={n.id}>
                <strong>
                  {n.action} · {n.detail.number}
                </strong>
                {time(n.created)} · {n.detail.note} · {n.state || 'Pending'} {n.name}
                {(!n.state || n.state === 'retry') && pos && r.claim && (
                  <button onClick={() => void run(() => change(outlet, n))}>Print notice</button>
                )}
                {r.review && ['uncertain', 'printing'].includes(n.state || '') && (
                  <button
                    onClick={() => {
                      const reason = prompt('Confirm no copy printed. Enter verification details.');
                      if (reason) post('retry', n.id, { note: reason });
                    }}
                  >
                    Verify for retry
                  </button>
                )}
              </div>
            ))}
            <p>Use Live orders or Ticket history for original tickets and reprints.</p>
          </>
        ) : (
          <>
            <div className="ko-line">
              <input
                type="search"
                placeholder={stores ? 'Item or SKU' : 'Ticket, product, outlet or staff'}
                value={text}
                onChange={(e) => Q(e.target.value)}
              />
              {!stores && (
                <>
                  <select
                    aria-label="Filter status"
                    value={filter}
                    onChange={(e) => L(e.target.value)}
                  >
                    <option value="">Every status</option>
                    {Array.from(
                      new Set([
                        ...base.map((o) => o.stage),
                        'Overdue',
                        'Escalated',
                        'Issues',
                        'Split',
                        'Executive',
                      ]),
                    ).map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Sort tickets"
                    value={sort}
                    onChange={(e) => O(e.target.value)}
                  >
                    {['Newest', 'Oldest', 'Priority', 'ETA'].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </>
              )}
            </div>
            {stores ? (
              <>
                {exports}
                <h3>Movement & costing</h3>
                <p>
                  Period movements reflect posted documents. Physical counts below record
                  differences for investigation. Current lots are shown in expiry order.
                </p>
                <div className="ko-grid">
                  <table>
                    <thead>
                      <tr>
                        {stockLines[0]!.map((v) => (
                          <th key={v}>{v}</th>
                        ))}
                        <th>Current lots & recipe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stock.map((i, n) => (
                        <tr key={i.id}>
                          {stockLines[n + 1]!.map((v, j) => (
                            <td key={j}>{v}</td>
                          ))}
                          <td>
                            {i.lots?.map((l, j) => (
                              <div key={j} data-warn={!!l.expires && l.expires <= d.today}>
                                {l.batch} × {l.qty} · {l.expires || 'Undated'}
                              </div>
                            ))}
                            {i.mode && (
                              <details>
                                <summary>
                                  {i.mode} · {i.yield} portions
                                </summary>
                                {i.ingredients?.map((a, j) => (
                                  <div key={j}>
                                    {d.stock?.find((t) => t.id === a.item)?.name || a.item} ×{' '}
                                    {a.quantity} {a.unit}
                                  </div>
                                ))}
                                {i.substitution && JSON.stringify(i.substitution)}
                              </details>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <h3>Stock actions</h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<
                      string,
                      string
                    >;
                    if (kind === 'Opening' || kind === 'Closing')
                      post('count', v.item!, { note: kind, value: Number(v.qty) });
                    else
                      void run(() =>
                        save(outlet, {
                          action: kind,
                          values: {
                            ...v,
                            ...(kind === 'Recipe'
                              ? {}
                              : kind === 'Transfer'
                                ? { source: 'shared', destination: outlet }
                                : { source: outlet }),
                          },
                        }),
                      );
                  }}
                >
                  <select aria-label="Action" value={kind} onChange={(e) => K(e.target.value)}>
                    {Object.entries({
                      Transfer: 'Request from shared stock',
                      Opening: 'Opening count',
                      Closing: 'Closing count',
                      Issue: 'Record issue',
                      ...(r.production && {
                        Production: 'Production batch',
                        Substitute: 'Ingredient substitution',
                      }),
                      ...(r.recipe && { Recipe: 'Recipe & portions' }),
                      ...(r.waste && { Loss: 'Report waste' }),
                    }).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <select name="item" required aria-label="Item">
                    <option value="">Choose item</option>
                    {stock.map((i) => (
                      <option value={i.id} key={i.id}>
                        {i.name} · {i.sku}
                      </option>
                    ))}
                  </select>
                  {kind === 'Recipe' ? (
                    <>
                      <textarea
                        name="recipe"
                        required
                        placeholder="Ingredient SKU=quantity per line"
                      />
                      <input name="yield" required type="number" min="1" placeholder="Portions" />
                      <select name="mode">
                        {['On sale', 'During production', 'Estimate only'].map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </>
                  ) : (
                    <input
                      required
                      type="number"
                      name="qty"
                      min={['Opening', 'Closing'].includes(kind) ? 0 : 1}
                      placeholder="Quantity"
                    />
                  )}
                  {kind === 'Loss' && (
                    <select name="loss">
                      {['Damage', 'Spillage', 'Expiry', 'Breakage', 'Spoilage', 'Missing'].map(
                        (m) => (
                          <option key={m}>{m}</option>
                        ),
                      )}
                    </select>
                  )}
                  {kind === 'Substitute' && (
                    <>
                      <select name="alternate" required>
                        <option value="">Replacement ingredient</option>
                        {d.stock?.map((i) => (
                          <option value={i.id} key={i.id}>
                            {i.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        name="measure"
                        required
                        placeholder="Replacement quantity"
                      />
                      <input type="date" name="due" min={d.today} aria-label="Use until" required />
                    </>
                  )}
                  {kind === 'Production' && (
                    <>
                      <input name="lot" required placeholder="Batch" />
                      <input type="date" name="expires" min={d.today} required />
                    </>
                  )}
                  {kind === 'Issue' && (
                    <select name="purpose">
                      <option>Staff meal</option>
                      <option>Staff consumption</option>
                    </select>
                  )}
                  {!['Opening', 'Closing'].includes(kind) && (
                    <input name="note" placeholder="Reason or reference" required />
                  )}
                  <button>Submit</button>
                </form>
                <h3>Counts & documents</h3>
                {d.counts?.map((v, n) => (
                  <p key={n}>
                    {time(v.created)} · {v.name} · {d.stock?.find((i) => i.id === v.subject)?.name}{' '}
                    · {v.detail?.note} {v.detail?.value} · Variance {v.detail?.variance}
                  </p>
                ))}
                {d.documents?.map((x) => (
                  <div className="ko-line" key={x.id}>
                    ST-{x.number} · {x.kind} · {x.name} × {x.qty} · {x.state} · {x.author} {x.note}
                    {x.destination === outlet && x.state === 'In transit' && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void run(() =>
                            save(outlet, {
                              action: 'Receive',
                              revision: x.revision,
                              id: x.id,
                              values: Object.fromEntries(new FormData(e.currentTarget)),
                            }),
                          );
                        }}
                      >
                        <input
                          required
                          type="number"
                          min={0}
                          max={x.qty}
                          name="actual"
                          placeholder="Received"
                        />
                        <input required name="note" placeholder="Delivery reference" />
                        <button>Receive</button>
                      </form>
                    )}
                  </div>
                ))}
              </>
            ) : (
              <>
                {!history && late.length > 0 && (
                  <button data-warn="true" onClick={() => L('Overdue')}>
                    <Clock3 size={16} /> Supervisor attention · {late.length} overdue
                  </button>
                )}
                {reports && (
                  <>
                    {exports}
                    <h3>
                      {time(d.start)} – {time(d.end)}
                    </h3>
                    <p>{stats(list).join(' · ')}</p>
                    <div className="k-money">
                      {amounts.map(([k, v]) => (
                        <div key={k}>
                          <span>{k}</span>
                          <strong>{v}</strong>
                        </div>
                      ))}
                    </div>
                    {chefs.map((line) => (
                      <p key={line[0]}>{line.join(' · ')}</p>
                    ))}
                    <h3>Whole period handover</h3>
                    {logs(d.notes).map((line, n) => (
                      <p key={n}>{line.join(' · ')}</p>
                    ))}
                    {(r.claim || r.review) && (
                      <div className="ko-line">
                        <input
                          placeholder="Handover or verification reference"
                          value={note}
                          onChange={(e) => N(e.target.value)}
                        />
                        <button onClick={() => post('handover', 'period', { scope, note })}>
                          Record handover
                        </button>
                        {r.review && (
                          <button onClick={() => post('sign', 'period', { scope, note })}>
                            Certify completed period
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
                <table className="ko-register" aria-label="Kitchen register">
                  <thead>
                    <tr>
                      {[
                        'Ticket & origin',
                        'Placed by',
                        'Preparation',
                        'Chef',
                        'Stage',
                        'Timing',
                        'Printer',
                        'Details',
                      ].map((v) => (
                        <th key={v}>{v}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {list.slice(offset, offset + 15).map((o) => (
                      <tr key={o.id}>
                        <td>
                          <strong>{o.number}</strong>
                          {o.labels && <Labels row={o.labels} />}
                          <small>
                            {o.origin} · {o.split ? 'Split' : 'Direct'}{' '}
                            {o.executive ? '· Executive' : ''}
                            {o.amounts && <strong> · {cash(o.amounts.total)}</strong>}
                          </small>
                        </td>
                        <td>
                          {o.orderedBy || '—'}
                          <small>{time(o.placed)}</small>
                        </td>
                        <td title={o.items.map((i) => i.qty + ' × ' + i.name).join(', ')}>
                          {o.items.slice(0, 3).map((i, n) => (
                            <div key={n}>
                              {i.qty} × {i.name}
                            </div>
                          ))}
                          {o.items.length > 3 && <small>+{o.items.length - 3} more</small>}
                        </td>
                        <td>{o.chef || '—'}</td>
                        <td>
                          <b>{o.stage}</b>
                          <small data-warn={!!o.issue}>
                            {o.priority} {o.issue}
                          </small>
                        </td>
                        <td>
                          <span data-level={o.level}>
                            {o.elapsed} / {o.minutes} min
                          </span>
                          <small>ETA {time(o.eta)}</small>
                        </td>
                        <td>{o.print}</td>
                        <td>
                          <button
                            title="Ticket details"
                            aria-label={'View ' + o.number}
                            onClick={() => {
                              I(o.id);
                              M('');
                              N('');
                              U('');
                            }}
                          >
                            <ChevronRight size={18} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="ko-line">
                  {list.length ? offset + 1 : 0}–{Math.min(list.length, offset + 15)} of{' '}
                  {list.length}
                  <button disabled={!offset} onClick={() => P(offset / 15 - 1)}>
                    Previous
                  </button>
                  <button disabled={offset / 15 >= max} onClick={() => P(offset / 15 + 1)}>
                    Next
                  </button>
                </div>
                {selected && (
                  <dialog ref={dialog} onClose={() => I('')}>
                    <header className="ko-line">
                      <h2>{selected.number}</h2>
                      <button onClick={() => dialog.current?.close()}>Close</button>
                    </header>
                    <p>
                      {selected.origin} · {selected.orderedBy} · {time(selected.placed)}
                    </p>
                    <h3>
                      {selected.stage} · {selected.chef || 'No chef assigned'}
                    </h3>
                    <p>
                      Printer · {selected.print} · ETA {time(selected.eta)} · {selected.elapsed} /{' '}
                      {selected.minutes} min
                    </p>
                    {selected.items.map((i, n) => (
                      <p key={n}>
                        <strong>
                          {i.qty} × {i.name}
                        </strong>{' '}
                        · {i.station} · {i.status} {i.notes}{' '}
                        <b data-warn="true">{i.allergens?.join(', ')}</b>
                      </p>
                    ))}
                    {selected.amounts && (
                      <p>
                        Service {cash(selected.amounts.service)} · VAT {cash(selected.amounts.vat)}{' '}
                        · Total {cash(selected.amounts.total)} · Due {cash(selected.amounts.due)}
                      </p>
                    )}
                    <p>{selected.reason || selected.issue}</p>
                    <p>
                      Accepted {time(selected.accepted)} · Ready {time(selected.ready)} · Runner{' '}
                      {selected.runner || '—'} · Delivery {time(selected.delivered)}
                    </p>
                    <p role="status">{msg}</p>
                    {live.includes(selected.stage) && (
                      <>
                        <input
                          value={note}
                          onChange={(e) => N(e.target.value)}
                          placeholder="Issue, recipient or reference"
                        />
                        <select value={who} onChange={(e) => U(e.target.value)}>
                          <option value="">Select chef or collector</option>
                          {teamOptions}
                        </select>
                        <div className="ko-line">
                          {['accepted', 'preparing'].includes(selected.stage) &&
                            (r.claim || r.assign) && (
                              <button
                                onClick={() =>
                                  post('claim', id, who && r.assign ? { user: who } : {})
                                }
                              >
                                {who && r.assign ? 'Assign chef' : 'Claim preparation'}
                              </button>
                            )}
                          {r.handoff && selected.stage === 'ready' && (
                            <button onClick={() => post('collect', id, { note, user: who })}>
                              Record collection
                            </button>
                          )}
                          {r.handoff && selected.stage === 'collected' && (
                            <button onClick={() => post('deliver', id, { note })}>
                              Confirm handover delivered
                            </button>
                          )}
                          {r.claim && (
                            <button onClick={() => post('issue', id, { note })}>
                              Flag problem
                            </button>
                          )}
                          {r.review && selected.issue && (
                            <button onClick={() => post('resolve', id, { note })}>
                              Resolve flag
                            </button>
                          )}
                          {r.claim && late.includes(selected) && (
                            <button onClick={() => post('escalate', id)}>Escalate delay</button>
                          )}
                          {r.assign &&
                            ['Normal', 'VIP', 'Urgent'].map((v) => (
                              <button key={v} onClick={() => post('priority', id, { note: v })}>
                                {v}
                              </button>
                            ))}
                        </div>
                        <small>
                          Kitchen delivery confirms handover only. Record guest delivery proof in
                          Runner.
                        </small>
                      </>
                    )}
                    {!selected.split &&
                      selected.accepted &&
                      !['cancelled', 'voided', 'rejected'].includes(selected.stage) && (
                        <button
                          onClick={() =>
                            void run(() =>
                              printPosOrder(
                                outlet,
                                selected.orderId,
                                'document=kot' +
                                  (selected.print === 'Unconfirmed' ? '' : '&reprint=1'),
                              ),
                            )
                          }
                        >
                          <Printer size={15} />{' '}
                          {selected.print === 'Unconfirmed' ? 'Print' : 'Reprint'} ticket
                        </button>
                      )}
                    {selected.split && live.includes(selected.stage) && (
                      <div className="ko-line">
                        {selected.stage === 'placed' && (
                          <button onClick={() => void run(() => splitAction(selected, 'accept'))}>
                            Accept split ticket
                          </button>
                        )}
                        {selected.stage === 'accepted' && (
                          <button onClick={() => void run(() => splitAction(selected, 'prepare'))}>
                            Start split preparation
                          </button>
                        )}
                        {selected.stage === 'preparing' && (
                          <button onClick={() => void run(() => splitAction(selected, 'ready'))}>
                            Split ready
                          </button>
                        )}
                        {selected.accepted && pos && (
                          <button onClick={() => void run(() => splitAction(selected, 'print'))}>
                            Print split ticket
                          </button>
                        )}
                      </div>
                    )}
                    <h3>Accountability</h3>
                    {logs(
                      [...selected.actions, ...selected.trace].sort((a, b) =>
                        b.created.localeCompare(a.created),
                      ),
                    ).map((line, n) => (
                      <p key={n}>{line.join(' · ')}</p>
                    ))}
                  </dialog>
                )}
              </>
            )}
          </>
        )}
      </fieldset>
    </section>
  );
}

function PrintHistory({
  jobs,
  time,
}: {
  jobs: Awaited<ReturnType<NonNullable<typeof pos>['jobs']>>;
  time: (iso: string) => string;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [latest, setLatest] = useState(true);
  const query = search.toLowerCase().trim().split(/\s+/);
  const matches = jobs
    .map((j) => ({
      ...j,
      date: Number.isFinite(j.at) ? time(new Date(j.at).toISOString()) : '—',
    }))
    .filter((j) => {
      const text = [j.date, j.ref, j.printer, j.state, j.reason].join(' ').toLowerCase();
      return query.every((word) => text.includes(word));
    })
    .sort((a, b) => (latest ? b.at - a.at : a.at - b.at));
  const pages = Math.max(1, Math.ceil(matches.length / 10));
  const current = Math.min(page, pages - 1);
  return (
    <>
      <div className="ko-line">
        <h3>Local print history</h3>
        <input
          type="search"
          aria-label="Search print history"
          placeholder="Document, printer, status or fault"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
        <small role="status">
          {matches.length} of {jobs.length} jobs
        </small>
      </div>
      <div className="ko-grid">
        <table aria-label="Local print history">
          <thead>
            <tr>
              <th aria-sort={latest ? 'descending' : 'ascending'}>
                <button
                  type="button"
                  onClick={() => {
                    setLatest(!latest);
                    setPage(0);
                  }}
                >
                  Date and time {latest ? '↓' : '↑'}
                </button>
              </th>
              <th>Document</th>
              <th>Printer</th>
              <th>Status</th>
              <th>Fault or note</th>
            </tr>
          </thead>
          <tbody>
            {matches.slice(current * 10, current * 10 + 10).map((j, n) => (
              <tr key={j.at + '-' + n}>
                <td>{j.date}</td>
                <td style={{ overflowWrap: 'anywhere' }}>{j.ref}</td>
                <td>{j.printer || '—'}</td>
                <td>{j.state}</td>
                <td>{j.reason || '—'}</td>
              </tr>
            ))}
            {!matches.length && (
              <tr>
                <td colSpan={5}>
                  {jobs.length ? 'No matching print jobs.' : 'No local print jobs.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="ko-line">
          <button disabled={!current} onClick={() => setPage(current - 1)}>
            Previous
          </button>
          Page {current + 1} of {pages}
          <button disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  );
}
