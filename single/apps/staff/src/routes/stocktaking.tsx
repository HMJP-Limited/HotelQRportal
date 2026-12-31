import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { requireStaff } from '../lib/store-pages.js';
import { stockWorkbook } from '../features/stock-workbook.js';
import { stockFile } from '../features/stock-import.js';
import '../features/stocktaking.css';
export const Route = createFileRoute('/stocktaking')({
  beforeLoad: requireStaff,
  component: Centre,
});
const roles = [
  'stock_keeper',
  'accountant',
  'hotel_manager',
  'property_admin',
  'director',
  'group_admin',
];
const templates = [
  'Main Store',
  'Inner Bar',
  'Outside Pool Bar',
  'Pool Bar Inside',
  'Restaurant',
  'Kitchen',
  'Cold Room',
  'Dry Store',
  'Housekeeping',
  'Laundry',
  'Guest Rooms',
  'Reception',
  'Maintenance',
  'Generator & Fuel',
  'Pool & Recreation',
  'Security',
  'Administration',
  'IT & Electronics',
  'Engineering Spares',
  'Furniture & Equipment',
];
type Site = { id: string; name: string };
type Rule = {
  email?: boolean;
  process: string;
  mode: string;
  steps: string[];
  minimum: number;
  from: number;
  location: string;
  delegate?: string;
  forStep?: string;
  until?: string;
};
type Count = {
  by: string;
  actor: string;
  at: string;
  physical: number;
  damaged: number;
  expired: number;
  comment: string;
  evidence: string;
};
type Asset = {
  id: string;
  tag: string;
  name: string;
  room: string;
  serial: string;
  condition: string;
  custodian: string;
  location: string;
  cost: number;
  template: string;
};
type Lot = { source: string; at: string; units: number; cost: number | null };
type Line = {
  fifo?: { amount: number; variance: number; missing: boolean; layers: Lot[]; changed: Lot[] };
  key: string;
  sku: string;
  name: string;
  pack: number;
  cost: number;
  method: string;
  unit: string;
  barcode: string;
  item: string;
  location: string;
  count?: Count;
  recount?: Count;
  needsRecount?: boolean;
  book?: number;
  closing?: number;
  adjustment?: number;
  asset?: Asset;
  net?: number;
};
type RecordRow = {
  document: string;
  version: number;
  body: {
    title: string;
    type: string;
    valuation?: string;
    process: string;
    state: string;
    locations: string[];
    started: string;
    cutoff: string;
    instructions: string;
    total?: number;
    variance?: number;
    lines: Line[];
    policy?: Rule;
    hash?: string;
    exception?: string;
    posted?: string;
    reference: string;
    units?: number;
    destination?: string;
    room: string;
    prior?: string;
    signatures: { actor: string; name: string; step: string; reason: string; at: string }[];
  };
};
type Data = {
  transactions?: Orders;
  hotel: { name: string };
  staff: (Site & { role: string })[];
  locations: Site[];
  rooms: string[];
  items: Line[];
  assets: Asset[];
  docs: RecordRow[];
  rules: Rule[];
  version: number;
  exec: boolean;
  manage: boolean;
  finance: boolean;
  setup: boolean;
  mine: string[];
  history: {
    actor_name: string;
    recorded: string;
    action: string;
    reason: string;
    document: string;
    version: number;
    rules?: Rule[];
  }[];
  pauses: { location: string; until_at: string }[];
};
const fmt = (v?: number) =>
  v === undefined ? '—' : '₦' + (v / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 });
const time = (s: string) => new Date(s).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' });
const field = (
  label: string,
  name: string,
  type = 'text',
  needed = true,
  value?: string | number,
) => (
  <label>
    {label}
    <input
      name={name}
      type={type}
      required={needed}
      min={type === 'number' ? 0 : undefined}
      step={type === 'number' && name === 'cost' ? 0.01 : undefined}
      defaultValue={value}
    />
  </label>
);
function form(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const f = new FormData(e.currentTarget);
  return {
    v: (k: string) => String(f.get(k) || '').trim(),
    many: (k: string) => f.getAll(k).map(String),
  };
}
function exportRows(name: string, rows: string[][], csv = false) {
  const blob = csv
    ? new Blob(
        [
          rows
            .map((r) =>
              r.map((v) => '"' + v.replace(/^[=+@-]/, "'$&").replaceAll('"', '""') + '"').join(','),
            )
            .join('\r\n'),
        ],
        { type: 'text/csv' },
      )
    : new Blob([new Uint8Array(stockWorkbook(rows))]);
  const a = document.createElement('a');
  a.download = name + (csv ? '.csv' : '.xlsx');
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
const dateNow = () => new Date(Date.now() + 3600000).toISOString().slice(0, 16);
function Centre() {
  const user = currentUser()!,
    props = [
      ...new Set(
        user.roles.filter((r) => !r.outletId && roles.includes(r.role)).map((r) => r.propertyId),
      ),
    ];
  const [p, choose] = useState(new URLSearchParams(location.search).get('hotel') || props[0]);
  return (
    <main className="count-centre">
      {props.length > 1 && (
        <select value={p} onChange={(e) => choose(e.target.value)}>
          {props.map((h) => (
            <option key={h}>{h}</option>
          ))}
        </select>
      )}
      {props.includes(p) ? (
        <Board key={p} p={p} uid={user.id} />
      ) : (
        <p>Hotel-wide stocktaking assignment required.</p>
      )}
    </main>
  );
}
function Board({ p, uid }: { p: string; uid: string }) {
  const path = '/api/v1/staff/stocktaking/' + p;
  const [data, set] = useState<Data>(),
    [busy, wait] = useState(false),
    [message, say] = useState(''),
    [tab, go] = useState('Dashboard'),
    [selected, select] = useState(location.hash.slice(1)),
    [loc, site] = useState(''),
    [type, kind] = useState('Annual'),
    [filter, search] = useState(''),
    [reason, note] = useState(''),
    [qr, code] = useState(''),
    [bulk, fill] = useState(''),
    [line, pick] = useState(''),
    [thermal, width] = useState('A4');
  const load = async () => {
    const d = await api<Data>(path);
    set(d);
    site((s) => s || d.locations[0]?.id);
  };
  useEffect(() => {
    load()
      .then(() => {
        if (selected) go('Record');
      })
      .catch((e) => say(e.message));
  }, [p]);
  const row = data?.docs.find((r) => r.document === selected),
    d = row?.body;
  useEffect(() => {
    if (selected)
      QRCode.toDataURL(location.origin + '/stocktaking?hotel=' + p + '#' + selected).then(code);
  }, [selected, p]);
  function open(id: string) {
    select(id);
    go('Record');
    pick('');
    search('');
    note('');
    location.hash = id;
  }
  async function send(action: string, extra: object = {}, target = false) {
    if (busy) return false;
    if (
      ['Override', 'Submit', 'Sign', 'Pause', 'Settings', 'Cancel', 'Reopen'].includes(action) &&
      !confirm(
        action +
          ' • ' +
          (action === 'Settings' ? 'Apply rules to future submissions' : d?.title || 'record') +
          '? Approval may post inventory changes immediately.',
      )
    )
      return false;
    wait(true);
    say('');
    try {
      const res = await api<{ document: string }>(path, {
        method: 'POST',
        body: JSON.stringify({
          action,
          reason,
          version: target ? row?.version : 0,
          document: target ? selected : undefined,
          ...extra,
        }),
      });
      await load();
      say(
        action +
          ' saved · revision ' +
          ('version' in res ? String((res as { version?: number }).version) : ''),
      );
      note('');
      if (action === 'Start' || action === 'Reopen') open(res.document);
      if (action === 'Location') site(res.document);
      return true;
    } catch (e) {
      say((e as Error).message);
      return false;
    } finally {
      wait(false);
    }
  }
  if (!data) return <p>{message || 'Loading hotel stock…'}</p>;
  const x = data,
    sites = x.locations,
    people = [...new Map(x.staff.map((s) => [s.id, s])).values()];
  const name = (id: string) =>
    [...sites, ...people].find((i) => i.id === id)?.name || id.replaceAll('_', ' ');
  const options = (list: Site[]) =>
    list.map((s) => (
      <option key={s.id} value={s.id}>
        {s.name}
      </option>
    ));
  const locationPicker = (
    <label>
      Department or location
      <select value={loc} onChange={(e) => site(e.target.value)}>
        {options(sites)}
      </select>
    </label>
  );
  const staffOptions = options(people.map((r) => ({ ...r, name: r.name + ' · ' + name(r.role) })));
  const reasonBox = (
    <label>
      Declaration or reason
      <input
        placeholder="Explain the action and attest to its accuracy"
        value={reason}
        onChange={(e) => note(e.target.value)}
      />
    </label>
  );
  const drafts = x.docs.filter((r) => ['Counting', 'Review'].includes(r.body.state));
  const list = (rows: RecordRow[]) =>
    rows.map((r) => (
      <button className="record" key={r.document} onClick={() => open(r.document)}>
        <strong>{r.body.title}</strong>
        <span>
          {r.body.type} · {time(r.body.cutoff)} WAT
        </span>
        <span>{r.body.locations.map(name).join(', ')}</span>
        <b>
          {r.body.state} · v{r.version}
        </b>
      </button>
    ));
  const movement = ['Receipt', 'Issue', 'Loss', 'Transfer'].includes(type);
  const columns = [
    'SKU',
    'Name',
    'Unit',
    'Category',
    'Pack size',
    'Unit cost NGN',
    'Barcode',
    'Supplier',
    'Minimum',
    'Expiry',
  ];
  const actions = [
    'Dashboard',
    ...(x.setup ? ['Register', 'New record'] : []),
    ...(x.finance ? ['FIFO valuation'] : []),
    'History',
    'Approvals',
    'Audit',
  ];
  return (
    <>
      <header>
        <div>
          <small>{x.hotel.name} / INVENTORY</small>
          <h1>Stocktaking & approvals</h1>
        </div>
        <a href="/">Hotel workspace</a>
      </header>
      <nav>
        {actions.map((t) => (
          <button
            className={tab === t ? 'chosen' : ''}
            key={t}
            onClick={() => {
              go(t);
              say('');
              note('');
              search('');
            }}
          >
            {t}
          </button>
        ))}
        <button
          onClick={() =>
            load()
              .then(() => say('Refreshed'))
              .catch((e) => say(e.message))
          }
        >
          Refresh
        </button>
      </nav>
      {message && (
        <p className="flash" role="status" onClick={() => say('')}>
          {message} ×
        </p>
      )}
      {x.pauses.map((s) => (
        <p key={s.location}>
          Movement paused at {name(s.location)} until {time(s.until_at)} WAT
        </p>
      ))}
      <fieldset disabled={busy}>
        {tab === 'Dashboard' && (
          <>
            <section className="metrics">
              {[
                [x.items.length, 'Stock lines'],
                [x.assets.length, 'Fixed assets'],
                [x.items.filter((i) => !i.cost).length, 'Missing costs'],
                [drafts.length, 'Open records'],
              ].map(([v, k]) => (
                <div key={k}>
                  <strong>{v}</strong>
                  {k}
                </div>
              ))}
            </section>
            <section>
              <h2>Action required</h2>
              {drafts.length ? (
                list(drafts)
              ) : (
                <p>
                  No pending records. Confirm the locations, register unlisted items and check costs
                  before counting.
                </p>
              )}
            </section>
            <section>
              <h2>Department readiness</h2>
              <nav>
                <button
                  onClick={() =>
                    exportRows('Internal catalogue', [
                      [
                        'SKU',
                        'Name',
                        'Department',
                        'Pack size',
                        'Base unit',
                        'Unit cost NGN',
                        'Basis',
                        'Barcode',
                      ],
                      ...x.items.map((i) => [
                        i.sku,
                        i.name,
                        name(i.location),
                        String(i.pack),
                        i.unit,
                        i.cost ? String(i.cost / 100) : '',
                        i.method,
                        i.barcode,
                      ]),
                    ])
                  }
                >
                  Catalogue
                </button>
                <button
                  onClick={() =>
                    exportRows('Fixed asset register', [
                      [
                        'Tag',
                        'Name',
                        'Department',
                        'Room',
                        'Template',
                        'Serial',
                        'Custodian',
                        'Condition',
                        'Cost NGN',
                      ],
                      ...x.assets.map((i) => [
                        i.tag,
                        i.name,
                        name(i.location),
                        i.room,
                        i.template,
                        i.serial,
                        i.custodian,
                        i.condition,
                        String(i.cost / 100),
                      ]),
                    ])
                  }
                >
                  Asset register
                </button>
                <button
                  onClick={() =>
                    exportRows('Room checks', [
                      [
                        'Room',
                        'Template',
                        'Asset tag',
                        'Description',
                        'Condition',
                        'Present',
                        'Notes',
                      ],
                      ...x.rooms.flatMap((room) => {
                        const assigned = x.assets.filter((i) => i.room === room);
                        return assigned.length
                          ? assigned.map((i) => [
                              room,
                              i.template,
                              i.tag,
                              i.name,
                              i.condition,
                              '',
                              '',
                            ])
                          : [[room, '', '', '', '', '', '']];
                      }),
                    ])
                  }
                >
                  Room check sheets
                </button>
                <button
                  onClick={() =>
                    exportRows('Authorized stock movements', [
                      [
                        'Posted WAT',
                        'Type',
                        'Source',
                        'Destination',
                        'Reference',
                        'SKU',
                        'Item',
                        'Change',
                        'Room',
                        'Purpose',
                        'Signers',
                      ],
                      ...x.docs
                        .filter((r) => r.body.state === 'Posted')
                        .flatMap(({ body: b }) =>
                          b.lines
                            .filter((l) => l.adjustment && !l.asset)
                            .map((l) => [
                              time(b.posted!),
                              b.type,
                              name(l.location),
                              b.destination ? name(b.destination) : '',
                              b.reference,
                              l.sku,
                              l.name,
                              String(l.adjustment),
                              b.room,
                              b.instructions,
                              b.signatures.map((s) => s.name).join(', '),
                            ]),
                        ),
                    ])
                  }
                >
                  Posted changes
                </button>
              </nav>
              <div className="grid">
                {sites.map((s) => {
                  const q = x.items.filter((i) => i.location === s.id);
                  return (
                    <div key={s.id}>
                      <b>{s.name}</b>
                      <p>
                        {q.length} lines · {q.filter((i) => !i.cost).length} missing costs ·{' '}
                        {x.assets.filter((i) => i.location === s.id).length} assets
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
            <section>
              <h2>Hotel operations</h2>
              <nav>
                {[
                  'management/inventory',
                  'management/stock-movements',
                  'management/stock-purchasing',
                  'management/stock-reports',
                  ...(x.exec ? ['all-orders', 'finance', 'reports', 'reception', 'people'] : []),
                ].map((i) => (
                  <a key={i} href={'/' + i}>
                    {i.split('/').pop()?.replaceAll('-', ' ')}
                  </a>
                ))}
              </nav>
            </section>
          </>
        )}
        {tab === 'FIFO valuation' && x.finance && <FifoReport path={path} name={name} />}
        {tab === 'History' && (
          <section>
            <h2>All records</h2>
            {list([...x.docs].sort((a, b) => b.body.started.localeCompare(a.body.started)))}
          </section>
        )}
        {tab === 'Audit' && (
          <section>
            <h2>Recent actions</h2>
            {x.history.map((h) => (
              <p key={h.document + h.version}>
                {time(h.recorded)} · {h.actor_name} · {h.action} · {h.document.slice(0, 8)} v
                {h.version} · {h.reason}{' '}
                {x.exec && h.rules && (
                  <button
                    onClick={() => {
                      const s = prompt('Reason to restore this version for future submissions');
                      if (s) send('Settings', { version: x.version, reason: s, rules: h.rules });
                    }}
                  >
                    Restore rules
                  </button>
                )}
              </p>
            ))}
          </section>
        )}
        {tab === 'Register' && (
          <>
            <section>
              <h2>Confirm a physical location</h2>
              <form
                onSubmit={(e) => {
                  const { v } = form(e);
                  send('Location', { name: v('name'), custodian: v('staff') || undefined });
                }}
              >
                <label>
                  Name
                  <input name="name" list="areas" required />
                </label>
                <datalist id="areas">
                  {templates.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </datalist>
                <label>
                  Custodian
                  <select name="staff">
                    <option value="">Unassigned</option>
                    {staffOptions}
                  </select>
                </label>
                <button>Add location</button>
              </form>
            </section>
            <section>
              {locationPicker}
              <h2>Internal stock</h2>
              <p>
                Use the smallest whole unit such as grams or millilitres. Stock starts at zero.
                Record a receipt or count to set the balance.
              </p>
              <form
                onSubmit={(e) => {
                  const { v } = form(e);
                  send('Catalogue', {
                    location: loc,
                    products: [
                      {
                        sku: v('sku'),
                        name: v('name'),
                        unit: v('unit'),
                        pack: +v('pack'),
                        cost: Math.round(+v('cost') * 100),
                        category: v('category'),
                        supplier: v('supplier'),
                        barcode: v('barcode'),
                        expiry: v('expiry') || undefined,
                        minimum: +v('minimum'),
                        image: v('image') || undefined,
                      },
                    ],
                  });
                }}
              >
                {field('SKU', 'sku')}
                {field('Item', 'name')}
                {field('Base unit', 'unit')}
                {field('Category', 'category')}
                {field('Units per pack', 'pack', 'number', true, 1)}
                {field('Cost per unit ₦', 'cost', 'number', false)}
                {field('Barcode', 'barcode', 'text', false)}
                {field('Supplier', 'supplier', 'text', false)}
                {field('Minimum', 'minimum', 'number', false)}
                {field('Expiry', 'expiry', 'date', false)}
                {field('Image URL', 'image', 'url', false)}
                <button>Register item</button>
              </form>
              <details>
                <summary>Import Excel or CSV</summary>
                <button onClick={() => exportRows('Stock template', [columns])}>Template</button>
                <input
                  type="file"
                  accept=".xlsx,.csv,.tsv"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f)
                      stockFile(f, true)
                        .then(fill)
                        .catch((e) => say(e.message));
                  }}
                />
                <textarea value={bulk} onChange={(e) => fill(e.target.value)} />
                <button
                  disabled={!bulk}
                  onClick={() =>
                    send('Catalogue', {
                      location: loc,
                      products: bulk.split('\n').map((line) => {
                        const [
                          sku,
                          name,
                          unit,
                          category,
                          pack,
                          cost,
                          barcode,
                          supplier,
                          minimum,
                          expiry,
                        ] = line.split(line.includes('\t') ? '\t' : /[;,]/);
                        return {
                          sku,
                          name,
                          unit,
                          category,
                          pack: +pack,
                          cost: Math.round(+(cost || 0) * 100),
                          barcode,
                          supplier,
                          minimum: +(minimum || 0),
                          expiry: expiry || undefined,
                        };
                      }),
                    }).then((ok) => {
                      if (ok) fill('');
                    })
                  }
                >
                  Import to {name(loc)}
                </button>
              </details>
            </section>
            <section>
              <h2>Fixed assets · {name(loc)}</h2>
              <form
                onSubmit={(e) => {
                  const { v } = form(e);
                  send('Asset', {
                    location: loc,
                    asset: {
                      tag: v('tag'),
                      name: v('name'),
                      serial: v('serial'),
                      custodian: v('who'),
                      room: v('room'),
                      condition: v('condition'),
                      cost: Math.round(+v('cost') * 100),
                      acquired: v('date'),
                      years: +v('life'),
                      template: v('template'),
                    },
                  });
                }}
              >
                {field('Asset tag', 'tag')}
                {field('Name', 'name')}
                {field('Serial', 'serial', 'text', false)}
                {field('Custodian', 'who')}
                {field('Condition', 'condition')}
                {field('Acquired', 'date', 'date')}
                {field('Purchase cost ₦', 'cost', 'number')}
                {field('Useful life in years', 'life', 'number')}
                {field('Room template', 'template', 'text', false)}
                <label>
                  Room
                  <select name="room">
                    <option value="">None</option>
                    {x.rooms.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
                <button>Register asset</button>
              </form>
              {x.assets
                .filter((i) => i.location === loc)
                .map((i) => (
                  <p key={i.tag}>
                    {i.tag} · {i.name} · {i.condition} · {i.room} · {i.custodian} · {fmt(i.cost)}
                  </p>
                ))}
            </section>
          </>
        )}
        {tab === 'New record' && (
          <section>
            <h2>Plan a count or record a movement</h2>
            <form
              key={type}
              onSubmit={(e) => {
                const { v, many } = form(e);
                const metered = type === 'Issue' && Boolean(v('meterStart') || v('meterEnd'));
                if (
                  metered &&
                  (!v('meterStart') ||
                    !v('meterEnd') ||
                    +v('meterStart') >= +v('meterEnd') ||
                    +v('meterEnd') - +v('meterStart') !== +v('units'))
                ) {
                  say(
                    'Enter both meter readings in base units. Their difference must match the issue quantity.',
                  );
                  return;
                }
                const cutoff = new Date(
                  (type === 'Annual' ? v('year') + '-12-31T23:59:59.999' : v('cutoff')) + '+01:00',
                ).toISOString();
                send('Start', {
                  draft: {
                    type,
                    title: v('title'),
                    valuation: v('valuation') || 'Weighted average',
                    locations: movement || type === 'Single' ? [loc] : many('sites'),
                    officers: many('officers'),
                    instructions:
                      (metered ? 'Meter ' + v('meterStart') + ' → ' + v('meterEnd') + ' · ' : '') +
                      v('info'),
                    cutoff,
                    item: v('item') || undefined,
                    destination: v('to') || undefined,
                    units: +v('units') || undefined,
                    reference: v('ref'),
                    room: v('room'),
                  },
                });
              }}
            >
              <label>
                Process
                <select value={type} onChange={(e) => kind(e.target.value)}>
                  {'Annual Opening Daily Shift Monthly Quarterly Surprise Emergency Single Assets Receipt Issue Transfer Loss'
                    .split(' ')
                    .map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                </select>
              </label>
              {field('Title', 'title')}
              {type !== 'Assets' && (
                <label>
                  Valuation
                  <select name="valuation">
                    <option>Weighted average</option>
                    <option>FIFO</option>
                  </select>
                </label>
              )}
              {type === 'Annual'
                ? field(
                    'Year ending 31 Dec · 23:59 WAT',
                    'year',
                    'number',
                    true,
                    dateNow().slice(0, 4),
                  )
                : field('Cutoff WAT', 'cutoff', 'datetime-local', true, dateNow())}
              {movement || type === 'Single' ? (
                <>
                  {locationPicker}
                  <label>
                    Item
                    <select required name="item">
                      {x.items
                        .filter((i) => i.location === loc)
                        .map((i) => (
                          <option key={i.key} value={i.item}>
                            {i.name}
                          </option>
                        ))}
                    </select>
                  </label>
                </>
              ) : (
                <div className="wide">
                  <b>Count locations</b>
                  <div className="grid">
                    {sites.map((s) => (
                      <label key={s.id}>
                        <input
                          type="checkbox"
                          name="sites"
                          value={s.id}
                          defaultChecked={
                            type === 'Annual' &&
                            (x.items.some((i) => i.location === s.id) ||
                              x.assets.some((i) => i.location === s.id))
                          }
                        />
                        {s.name}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {type === 'Transfer' && (
                <label>
                  Destination<select name="to">{options(sites.filter((s) => s.id !== loc))}</select>
                </label>
              )}
              {movement && (
                <>
                  {field('Base units', 'units', 'number')}
                  {field('Unique source or voucher reference', 'ref')}
                  {type === 'Issue' && (
                    <details className="wide">
                      <summary>Fuel or metered issue</summary>
                      {field('Opening reading in base units', 'meterStart', 'number', false)}
                      {field('Closing reading in base units', 'meterEnd', 'number', false)}
                    </details>
                  )}
                </>
              )}
              {['Issue', 'Assets'].includes(type) && (
                <label>
                  Room
                  <select name="room">
                    <option value="">All or unassigned</option>
                    {x.rooms.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Officers · optional, multi-select
                <select multiple name="officers">
                  {staffOptions}
                </select>
              </label>
              {field('Instructions or purpose', 'info', 'text', false)}
              <button>Create draft</button>
            </form>
            <p>
              Trading continues during counting. Record when stock was physically counted. After
              approval, only the difference is applied to the current balance.
            </p>
          </section>
        )}
        {tab === 'Approvals' && x.transactions && (
          <OrderRules settings={x.transactions} path={path} load={load} say={say} />
        )}
        {tab === 'Approvals' && (
          <section>
            <h2>Inventory approval settings · revision {x.version}</h2>
            <p>
              Rules apply at submission. Thresholds use the absolute variance or movement value. A
              Director or Super Admin can certify independently with a reason and fresh MFA.
            </p>
            {x.rules.map((r, i) => (
              <p key={i}>
                <b>{r.process}</b> · {r.location ? name(r.location) : 'All locations'} · from ₦
                {r.from} · {r.mode} {r.email && ' · Email on · '} {r.steps.map(name).join(' → ')}{' '}
                {r.delegate &&
                  ' · ' +
                    name(r.delegate) +
                    ' for ' +
                    name(r.forStep!) +
                    ' through ' +
                    r.until}{' '}
                {x.exec && (r.from > 0 || r.location) && (
                  <button
                    onClick={() =>
                      send('Settings', {
                        rules: x.rules.filter((o) => o !== r),
                        version: x.version,
                      })
                    }
                  >
                    Remove
                  </button>
                )}
              </p>
            ))}
            {x.exec && (
              <>
                {reasonBox}
                <form
                  onSubmit={(e) => {
                    const { v } = form(e),
                      steps = Array.from({ length: 6 }, (_, i) => v('step' + i)).filter(Boolean);
                    const rule = {
                      email: !!v('email'),
                      process: v('process'),
                      mode: v('mode'),
                      location: v('loc'),
                      from: +v('from'),
                      minimum: +v('min'),
                      steps,
                      delegate: v('delegate') || undefined,
                      forStep: steps[+v('slot') - 1],
                      until: v('until') || undefined,
                    };
                    send('Settings', {
                      version: x.version,
                      rules: [
                        ...x.rules.filter(
                          (r) =>
                            r.process !== rule.process ||
                            r.location !== rule.location ||
                            r.from !== rule.from,
                        ),
                        rule,
                      ],
                    });
                  }}
                >
                  <label>
                    Process
                    <select name="process">
                      {'Annual Count Assets Receipt Issue Transfer Loss'.split(' ').map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Scope
                    <select name="loc">
                      <option value="">Hotel</option>
                      {options(sites)}
                    </select>
                  </label>
                  {field('From ₦', 'from', 'number', true, 0)}
                  <label>
                    Approval mode
                    <select name="mode">
                      {[
                        'Sequential',
                        'Parallel',
                        'Any',
                        'Single',
                        'Minimum',
                        'Executive',
                        'Self',
                        'None',
                      ].map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  {field('Minimum signatures', 'min', 'number', true, 1)}
                  {Array.from({ length: 6 }, (_, i) => (
                    <label key={i}>
                      Step {i + 1}
                      <select name={'step' + i}>
                        <option value="">Unused</option>
                        {roles.map((r) => (
                          <option key={r} value={r}>
                            {name(r)}
                          </option>
                        ))}
                        {staffOptions}
                      </select>
                    </label>
                  ))}
                  <label>
                    Temporary delegate
                    <select name="delegate">
                      <option value="">None</option>
                      {staffOptions}
                    </select>
                  </label>
                  {field('Cover step number', 'slot', 'number', false)}
                  {field('Delegate through', 'until', 'date', false)}
                  <label>
                    Notify by verified hotel email
                    <input type="checkbox" name="email" />
                  </label>
                  <button>Replace matching rule</button>
                </form>
                <p>
                  Choose Self for one staff member to certify their own submission, or None for
                  immediate posting. Single requires a separate approver. Choose Sequential with two
                  steps for dual approval. Parallel requires all listed signers.
                </p>
              </>
            )}
          </section>
        )}
        {tab === 'Record' && row && d && (
          <>
            <section>
              <small>
                {row.document} · REV {row.version}
              </small>
              <h2>
                {d.title} · {d.state}
              </h2>
              <p>
                {d.type} · {d.locations.map(name).join(', ')}{' '}
                {d.destination && ' → ' + name(d.destination)} · {time(d.cutoff)} WAT
              </p>
              <p>
                {d.valuation} · {d.units && d.lines[0]?.name} {d.instructions}{' '}
                {d.room && ' · Room ' + d.room} {d.reference} {d.units && d.units + ' units'}
              </p>
              {d.prior && <p>Correction to {d.prior}</p>}
              {d.state === 'Counting' && !d.units && (
                <CountEditor {...{ uid, row, filter, search, send, name, say }} />
              )}
              {d.state === 'Counting' && (
                <>
                  {x.finance && (
                    <details>
                      <summary>
                        Finance · unit costs (
                        {d.lines.filter((l) => (l.fifo ? l.fifo.missing : !l.cost)).length} missing)
                      </summary>
                      <form
                        onSubmit={(e) => {
                          const { v } = form(e);
                          send(
                            'Cost',
                            {
                              key: v('key'),
                              cost: Math.round(+v('cost') * 100),
                              method: v('method'),
                            },
                            true,
                          );
                        }}
                      >
                        <label>
                          Item
                          <select name="key">
                            {d.lines
                              .filter((l) => !l.asset)
                              .map((l) => (
                                <option key={l.key} value={l.key}>
                                  {name(l.location)} · {l.name} · {fmt(l.cost)}
                                </option>
                              ))}
                          </select>
                        </label>
                        {field('Unit cost ₦', 'cost', 'number')}
                        <label>
                          Basis
                          <select name="method">
                            <option>Specific</option>
                            <option>Opening</option>
                          </select>
                        </label>
                        <button>Record cost with reason</button>
                      </form>
                      <button
                        onClick={() =>
                          exportRows('Count unit costs', [
                            ['SKU', 'Location ID', 'Unit cost NGN', 'Item', 'Department'],
                            ...d.lines
                              .filter((l) => !l.asset)
                              .map((l) => [
                                l.sku,
                                l.location,
                                l.cost ? String(l.cost / 100) : '',
                                l.name,
                                name(l.location),
                              ]),
                          ])
                        }
                      >
                        Download cost sheet
                      </button>
                      <label>
                        Import specific costs · fill cost column and enter reason below
                        <input
                          type="file"
                          accept=".xlsx,.csv"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            e.target.value = '';
                            try {
                              const costs = (await stockFile(file, true))
                                .split('\n')
                                .map((line) => {
                                  const [sku, location, cost] = line.split(
                                    line.includes('\t') ? '\t' : /[;,]/,
                                  );
                                  const key = d.lines.find(
                                    (l) => l.sku === sku && l.location === location,
                                  )?.key;
                                  if (!key) throw Error('Unknown SKU or location on cost sheet');
                                  return { key, cost: Math.round(Number(cost || 0) * 100) };
                                })
                                .filter((i) => i.cost > 0);
                              if (
                                costs.length &&
                                confirm('Record ' + costs.length + ' unit costs for this count?')
                              )
                                await send('Cost', { costs, method: 'Specific' }, true);
                              else if (!costs.length) say('Enter positive costs in column three');
                            } catch (e) {
                              say((e as Error).message);
                            }
                          }}
                        />
                      </label>
                    </details>
                  )}
                  {x.setup && !d.units && (
                    <details>
                      <summary>Include unlisted stock after registration</summary>
                      <select value={line} onChange={(e) => pick(e.target.value)}>
                        <option value="">Select item</option>
                        {d.process === 'Annual' &&
                          x.assets
                            .filter(
                              (i) =>
                                d.locations.includes(i.location) &&
                                !d.lines.some((l) => l.key === i.id),
                            )
                            .map((i) => (
                              <option value={i.id} key={i.id}>
                                {i.tag} · {i.name}
                              </option>
                            ))}
                        {x.items
                          .filter(
                            (i) =>
                              d.locations.includes(i.location) &&
                              !d.lines.some((l) => l.key === i.key),
                          )
                          .map((l) => (
                            <option key={l.key} value={l.key}>
                              {l.name} · {name(l.location)}
                            </option>
                          ))}
                      </select>
                      <button disabled={!line} onClick={() => send('Include', { key: line }, true)}>
                        Include
                      </button>
                    </details>
                  )}
                </>
              )}
              {d.policy && (
                <p>
                  Approval · {d.policy.mode} · {d.policy.steps.map(name).join(' → ')}
                </p>
              )}
              {d.total !== undefined && (
                <>
                  <h3>
                    Value {fmt(d.total)} · Absolute variance or movement {fmt(d.variance)}
                  </h3>
                  <p>{d.exception}</p>
                </>
              )}
              {d.state !== 'Counting' && <Certificate {...{ row, name, qr, thermal, width }} />}
              {['Review', 'Counting'].includes(d.state) && (
                <div className="controls">
                  {reasonBox}
                  <nav>
                    {d.state === 'Counting' ? (
                      <>
                        <button onClick={() => send('Submit', {}, true)}>
                          Submit under policy
                        </button>
                        {x.manage && !d.units && (
                          <>
                            <button onClick={() => send('Pause', {}, true)}>
                              Pause movements for 10 min
                            </button>
                            <button onClick={() => send('Resume', {}, true)}>Resume</button>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        {d.policy?.mode !== 'Executive' &&
                          d.policy?.steps
                            .filter((s) => !d.signatures.some((k) => k.step === s))
                            .slice(0, d.policy.mode === 'Sequential' ? 1 : undefined)
                            .map((step) => (
                              <button key={step} onClick={() => send('Sign', { step }, true)}>
                                Sign · {name(step)}
                              </button>
                            ))}
                        <button onClick={() => send('Return', {}, true)}>
                          Return for correction
                        </button>
                      </>
                    )}
                    {x.exec && (
                      <button className="chosen" onClick={() => send('Override', {}, true)}>
                        Certify & post with MFA
                      </button>
                    )}
                    <button onClick={() => send('Cancel', {}, true)}>Cancel record</button>
                  </nav>
                </div>
              )}
              {x.exec && d.state === 'Posted' && !d.units && (
                <details>
                  <summary>Audited correction</summary>
                  {reasonBox}
                  <button onClick={() => send('Reopen', { document: row.document })}>
                    Open new count revision
                  </button>
                </details>
              )}
            </section>
          </>
        )}
      </fieldset>
    </>
  );
}
type Common = { row: RecordRow; name: (id: string) => string };
type Draft = {
  at: string;
  key: string;
  packs: string;
  loose: string;
  damaged: string;
  expired: string;
  comment: string;
  evidence: string;
};
function CountEditor({
  uid,
  row,
  filter,
  search,
  send,
  name,
  say,
}: Common & {
  uid: string;
  filter: string;
  search: (s: string) => void;
  say: (s: string) => void;
  send: (s: string, x: object, t: boolean) => Promise<boolean>;
}) {
  const key = 'count.' + uid + '.' + row.document;
  const [entries, update] = useState<Record<string, Draft>>(() =>
    JSON.parse(localStorage.getItem(key) || '{}'),
  );
  const [mode, set] = useState('Count');
  const all = row.body.lines;
  const allowed = (l: Line) => (mode === 'Count' ? !l.count : l.count && l.count.actor !== uid);
  const visible = all.filter(
    (l) =>
      allowed(l) &&
      [l.name, l.sku, l.barcode, name(l.location), l.asset?.room]
        .join(' ')
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  const batch = all.filter(
    (l) =>
      allowed(l) && entries[l.key] && (entries[l.key].loose !== '' || entries[l.key].packs !== ''),
  );
  function keep(next: Record<string, Draft>) {
    update(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      say('Device storage unavailable. Save online before leaving.');
    }
  }
  function cell(l: Line, k: keyof Draft, label: string, num = true) {
    const r = entries[l.key];
    return (
      <input
        aria-label={label + ' ' + l.name}
        placeholder={label}
        type={num ? 'number' : 'text'}
        min={0}
        value={r?.[k] ?? ''}
        onChange={(e) => {
          const value = e.target.value;
          const next = {
            ...(r || {
              key: l.key,
              packs: '',
              loose: '',
              damaged: '',
              expired: '',
              comment: '',
              evidence: '',
            }),
            [k]: value,
            at: !r || k === 'packs' || k === 'loose' ? new Date().toISOString() : r.at,
          };
          keep({ ...entries, [l.key]: next });
        }}
      />
    );
  }
  return (
    <>
      <h3>
        {all.filter((l) => l.count).length} / {all.length} counted ·{' '}
        {all.filter((l) => l.needsRecount).length} awaiting recount
      </h3>
      <p>
        Enter zero explicitly. Include damaged and expired units in the physical total. Drafts stay
        on this device until saved. Reconnect and save before signing out.
      </p>
      <nav>
        <select value={mode} onChange={(e) => set(e.target.value)}>
          <option>Count</option>
          <option>Recount</option>
        </select>
        <input
          aria-label="Find item"
          placeholder="Scan barcode, SKU, room or department"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <button
          disabled={!batch.length}
          onClick={async () => {
            const counts = batch.map((l) => {
              const e = entries[l.key];
              return {
                ...e,
                packs: +e.packs,
                loose: +e.loose,
                damaged: +e.damaged,
                expired: +e.expired,
              };
            });
            if (await send(mode, { counts }, true)) {
              const copy = { ...entries };
              batch.forEach((l) => delete copy[l.key]);
              keep(copy);
            }
          }}
        >
          Save {batch.length} entries
        </button>
        <button onClick={() => window.print()}>Print sheet</button>
      </nav>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {['Item / unit', 'Packs', 'Loose', 'Damage', 'Expired', 'Notes', 'Evidence ref.'].map(
                (i) => (
                  <th key={i}>{i}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {visible.map((l) => (
              <tr key={l.key}>
                <td>
                  <b>{l.name}</b> {l.needsRecount && ' • Recount'}
                  <br />
                  {l.sku} · {name(l.location)} {l.asset?.room} {l.asset?.condition} · {l.pack} ×{' '}
                  {l.unit}
                </td>
                <td>{cell(l, 'packs', 'Packs')}</td>
                <td>{cell(l, 'loose', 'Loose')}</td>
                <td>{cell(l, 'damaged', 'Damaged')}</td>
                <td>{cell(l, 'expired', 'Expired')}</td>
                <td>{cell(l, 'comment', 'Investigation', false)}</td>
                <td>{cell(l, 'evidence', 'Reference', false)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
function Certificate({
  row,
  name,
  qr,
  thermal,
  width,
}: Common & { qr: string; thermal: string; width: (s: string) => void }) {
  const d = row.body;
  const rows = [
    [
      'Department',
      'SKU',
      'Item',
      'Counted',
      'Book at cutoff',
      'Difference',
      'Closing',
      'Cost ₦',
      'Value ₦',
      'Damaged',
      'Expired',
      'Note',
      'Evidence',
      'Officer',
      'Observed WAT',
    ],
    ...d.lines.map((l) => {
      const e = l.recount || l.count;
      return [
        name(l.location),
        l.sku,
        l.name,
        e?.physical,
        l.book,
        l.adjustment,
        l.closing,
        l.fifo ? 'FIFO' : (l.net ?? l.cost) / 100,
        (l.fifo?.amount ?? Math.round((l.net ?? l.cost) * (l.closing ?? d.units ?? 0))) / 100,
        e?.damaged,
        e?.expired,
        e?.comment,
        e?.evidence,
        e?.by,
        e && time(e.at),
      ].map((v) => String(v ?? ''));
    }),
  ];
  return (
    <>
      <nav>
        <button onClick={() => exportRows(d.title, rows)}>Excel</button>
        {d.valuation === 'FIFO' && (
          <button
            onClick={() =>
              exportRows(d.title + ' FIFO', [
                [
                  'Location',
                  'SKU',
                  'Item',
                  'Basis',
                  'Receipt',
                  'Time WAT',
                  'Units',
                  'Cost NGN',
                  'Amount NGN',
                ],
                ...d.lines.flatMap((l) =>
                  [
                    ...(l.fifo?.layers ?? []).map((t) => ({
                      t,
                      kind: d.units ? 'Movement' : 'Closing',
                    })),
                    ...(!d.units ? (l.fifo?.changed ?? []) : []).map((t) => ({
                      t,
                      kind: 'Variance',
                    })),
                  ].map(({ t, kind }) => [
                    name(l.location),
                    l.sku,
                    l.name,
                    kind,
                    t.source,
                    t.at ? time(t.at) : '',
                    String(t.units),
                    t.cost ? String(t.cost / 100) : 'Missing',
                    t.cost ? String((t.units * t.cost) / 100) : '',
                  ]),
                ),
              ])
            }
          >
            FIFO receipt layers
          </button>
        )}
        <button onClick={() => exportRows(d.title, rows, true)}>CSV</button>
        <button
          onClick={() =>
            exportRows(d.title + ' discrepancies', [
              rows[0],
              ...rows.slice(1).filter((_, i) => {
                const l = d.lines[i],
                  c = l.recount ?? l.count;
                return !!(l.adjustment || c?.expired || c?.damaged || !l.cost);
              }),
            ])
          }
        >
          Exceptions
        </button>
        <select value={thermal} onChange={(e) => width(e.target.value)}>
          <option>A4</option>
          <option>80mm</option>
          <option>76mm</option>
        </select>
        <button onClick={() => window.print()}>Print or save PDF</button>
      </nav>
      <div
        className={thermal === 'A4' ? 'sheet' : 'roll'}
        style={{ maxWidth: thermal === 'A4' ? undefined : thermal }}
      >
        {d.process === 'Annual' && (
          <p>
            Approved closing quantities carry forward as 1 January opening quantities. Later
            movements remain in the ledger.
          </p>
        )}
        {d.valuation === 'FIFO' && (
          <p>
            FIFO values use the oldest recorded receipts first. Finance must document costs for
            unknown opening quantities. Unpriced units are excluded from exception totals.
          </p>
        )}
        <h3>Department valuation</h3>
        {d.locations.map((id) => {
          const lines = d.lines.filter((l) => l.location === id);
          const amount = (assets: boolean) =>
            lines
              .filter((l) => !!l.asset === assets)
              .reduce(
                (sum, l) =>
                  sum +
                  (l.fifo?.amount ?? Math.round((l.net ?? l.cost) * (l.closing ?? d.units ?? 0))),
                0,
              );
          return (
            <p key={id}>
              <b>{name(id)}</b> · Stock {fmt(amount(false))} · Fixed assets {fmt(amount(true))} ·{' '}
              {lines.filter((l) => (l.fifo ? l.fifo.missing : !l.cost)).length} missing costs
            </p>
          );
        })}
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {rows[0].slice(0, 11).map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(1).map((r, i) => (
                <tr key={i}>
                  {r.slice(0, 11).map((v, j) => (
                    <td key={j} data-title={rows[0][j]}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>Variance and condition review</h3>
        {d.lines
          .filter((l) => l.adjustment || l.count?.damaged || l.count?.expired)
          .map((l) => {
            const e = l.recount ?? l.count;
            return (
              <p key={l.key}>
                {l.name} · {name(l.location)} · {l.adjustment} {l.unit} · {e?.by} {e?.comment}{' '}
                {e?.evidence}
              </p>
            );
          })}
        <h3>{d.state === 'Posted' ? 'Certificate of stock verification' : 'Uncertified record'}</h3>
        <p>
          I confirm the recorded quantities, disclosed discrepancies and valuation exceptions to the
          best of my knowledge.
        </p>
        {d.signatures.map((s) => (
          <p key={s.step}>
            <b>
              {name(s.step)} · {s.name}
            </b>{' '}
            · {time(s.at)} WAT · {s.reason}
          </p>
        ))}
        {['Storekeeper', 'Accountant', 'Manager'].map((s) => (
          <p key={s}>{s} · Name __________________ Signature __________________ Date __________</p>
        ))}
        {d.hash && (
          <footer>
            <img alt="Open authenticated record" width={100} src={qr} />
            <small>{d.hash}</small>
          </footer>
        )}
      </div>
    </>
  );
}
type Limits = { review: boolean; limit: number | null };
type Orders = {
  revision: number;
  outlets: Site[];
  assignments: { id: string; role: string; outletId: string | null; user: { name: string } }[];
  defaults: Record<string, string[]>;
  settings: Record<
    string,
    Limits & { enabled: boolean; exceptions: (Limits & { assignment: string; allow: boolean })[] }
  >;
};
function OrderRules({
  settings: x,
  path,
  load,
  say,
}: {
  settings: Orders;
  path: string;
  load: () => Promise<void>;
  say: (s: string) => void;
}) {
  const [action, choose] = useState('void'),
    [user, who] = useState(''),
    [busy, wait] = useState(false);
  const rule = x.settings[action] || { enabled: true, review: false, limit: null, exceptions: [] };
  const specific = rule.exceptions.find((s) => s.assignment === user);
  const value = user ? specific : rule;
  const label = (id: string) => {
    const a = x.assignments.find((i) => i.id === id);
    return a
      ? a.user.name +
          ' · ' +
          a.role +
          ' · ' +
          (x.outlets.find((o) => o.id === a.outletId)?.name || 'Hotel')
      : id;
  };
  return (
    <section>
      <details>
        <summary>Order approvals and transaction limits · revision {x.revision}</summary>
        <p>
          Applies to existing order processes. Manager and administrator direct authority, payment
          checks and MFA remain in force. Discounts do not enter the review queue.
        </p>
        <form
          key={action + user + x.revision}
          onSubmit={async (e) => {
            const { v } = form(e);
            if (
              !confirm(
                'Save ' + action + ' policy for ' + (user ? label(user) : 'this hotel') + '?',
              )
            )
              return;
            const values = {
              limit: v('max') ? Math.round(+v('max') * 100) : null,
              review: !!v('review'),
            };
            const exceptions = rule.exceptions.filter((s) => s.assignment !== user);
            if (user && v('access') !== 'Default')
              exceptions.push({ ...values, assignment: user, allow: v('access') === 'Allow' });
            const next = user
              ? { ...rule, exceptions }
              : { ...rule, ...values, enabled: v('access') === 'Allow' };
            wait(true);
            try {
              await api(path + '/transactions', {
                method: 'POST',
                body: JSON.stringify({
                  revision: x.revision,
                  settings: { ...x.settings, [action]: next },
                }),
              });
              await load();
              say('Order policy saved');
            } catch (e) {
              say((e as Error).message);
            } finally {
              wait(false);
            }
          }}
        >
          <label>
            Order action
            <select
              value={action}
              onChange={(e) => {
                choose(e.target.value);
                who('');
              }}
            >
              {Object.keys(x.defaults).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Scope
            <select value={user} onChange={(e) => who(e.target.value)}>
              <option value="">Hotel rule</option>
              {x.assignments.map((s) => (
                <option key={s.id} value={s.id}>
                  {label(s.id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Access
            <select
              name="access"
              defaultValue={
                user
                  ? !specific
                    ? 'Default'
                    : specific.allow
                      ? 'Allow'
                      : 'Deny'
                  : rule.enabled
                    ? 'Allow'
                    : 'Deny'
              }
            >
              {user && <option>Default</option>}
              <option>Allow</option>
              <option>Deny</option>
            </select>
          </label>
          {field(
            'Limit ₦ · optional',
            'max',
            'number',
            false,
            value?.limit ? value.limit / 100 : '',
          )}
          {action !== 'discount' && (
            <label>
              Require review
              <input type="checkbox" name="review" defaultChecked={value?.review} />
            </label>
          )}
          <button disabled={busy}>Save with MFA</button>
        </form>
        <p>Default roles · {x.defaults[action]?.join(', ')}</p>
        {rule.exceptions.map((s) => (
          <p key={s.assignment}>
            {label(s.assignment)} · {s.allow ? 'Allowed' : 'Denied'} ·{' '}
            {s.review ? 'Review' : 'Standard'} · {s.limit ? fmt(s.limit) : 'No individual limit'}
          </p>
        ))}
      </details>
    </section>
  );
}

function FifoReport({ path, name }: { path: string; name: (s: string) => string }) {
  const [data, set] = useState<{
      at: string;
      lines: {
        key: string;
        location: string;
        sku: string;
        name: string;
        units: number;
        amount: number;
        layers: Lot[];
        missing: boolean;
      }[];
    }>(),
    [error, say] = useState(''),
    [location, choose] = useState('');
  const load = () => {
    set(undefined);
    say('');
    api<NonNullable<typeof data>>(path + '/fifo')
      .then(set)
      .catch((e) => say(e.message));
  };
  useEffect(load, [path]);
  const lines = (data?.lines ?? []).filter((l) => !location || location === l.location);
  return (
    <section>
      <h2>FIFO valuation · physical stock</h2>
      <nav>
        <button onClick={load}>Refresh balances</button>
        <select
          aria-label="FIFO location"
          value={location}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All departments</option>
          {[...new Set(data?.lines.map((l) => l.location))].map((k) => (
            <option key={k} value={k}>
              {name(k)}
            </option>
          ))}
        </select>
        <button
          disabled={!data}
          onClick={() =>
            exportRows('FIFO valuation', [
              [
                'Department',
                'SKU',
                'Name',
                'Receipt',
                'Received WAT',
                'Quantity',
                'Unit cost NGN',
                'Amount NGN',
              ],
              ...lines.flatMap((l) =>
                l.layers.map((t) => [
                  name(l.location),
                  l.sku,
                  l.name,
                  t.source,
                  t.at ? time(t.at) : '',
                  String(t.units),
                  t.cost ? String(t.cost / 100) : 'Missing',
                  t.cost ? String((t.units * t.cost) / 100) : '',
                ]),
              ),
            ])
          }
        >
          Download layers
        </button>
        <button onClick={() => window.print()}>Print or save PDF</button>
      </nav>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <p>
            {time(data.at)} WAT · {lines.length} lines · {lines.filter((l) => l.missing).length}{' '}
            with unpriced units
          </p>
          <h3>Known cost {fmt(lines.reduce((total, l) => total + l.amount, 0))}</h3>
          <p>
            FIFO uses the oldest receipts first within each location. Totals exclude missing costs
            and fixed assets. Reconcile unknown opening costs in a count before relying on this
            figure.
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Location</th>
                  <th>SKU</th>
                  <th>Item</th>
                  <th>Quantity</th>
                  <th>Layers</th>
                  <th>Known cost</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key}>
                    <td>{name(l.location)}</td>
                    <td>{l.sku}</td>
                    <td>{l.name}</td>
                    <td>{l.units}</td>
                    <td>
                      {l.layers
                        .map((t) => t.units + ' × ' + (t.cost ? fmt(t.cost) : 'Missing'))
                        .join(' · ')}
                    </td>
                    <td>{fmt(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
