import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  FileDown,
  RefreshCw,
  Boxes,
  ArrowRight,
  Waypoints,
  Tags,
  ClipboardList,
} from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { api } from '../lib/api.js';
import { stockFile } from '../features/stock-import.js';
import { downloadStock, type StoreData } from '../features/store-board.js';
import { checkSheet } from './inventory-sheet.js';
import './rollout.css';
import './inventory-onboarding.css';

type Product = {
  id: string;
  active: boolean;
  name: string;
  sku: string;
  unit: string;
  section: string;
  cost: number | null;
  recipeCost: number | null;
  category: string | null;
  tracked: boolean;
  consume: boolean;
  issues: string[];
};
type Card = {
  site: string;
  id: string;
  location: string;
  qty: number;
  reserved: number;
  rule: boolean;
  opening: boolean;
  used: boolean;
};
type Plan = {
  progress: {
    id: string;
    total: number;
    ready: number;
    percent: number;
    missing: number;
    issues: string[];
    origins: string[];
  }[];
  low: {
    site: string;
    item: string;
    minimum: number;
    target: number;
    pack: number;
    vendor: string | null;
    supplier: string | null;
    free: number;
    pending: boolean;
    units: number;
  }[];
  variance: {
    site: string;
    day: string;
    sku: string;
    unit: string;
    expected: number;
    actual: number;
    doc: string;
  }[];
  hotel: { name: string; baseCurrency: string; timeZone: string };
  setup: { keepers: number; suppliers: number; pending: number; activated: boolean };
  sites: { id: string; label: string; enabled: boolean; scope: string }[];
  products: Product[];
  cards: Card[];
  routes: {
    shiftStart?: string | null;
    source: string;
    target: string;
    section: string;
    required: boolean;
    counted: boolean;
    issues: string[];
    lines: { id: string; issues: string[] }[];
  }[];
  requirements: {
    site: string;
    id: string;
    origins: string[];
    locations: string[];
    items: string[];
    issues: string[];
    card: Card | null;
  }[];
};
type Props = {
  p: string;
  user: string;
  canConfigure: boolean;
  data?: StoreData;
  launch: (key: string, initial?: Record<string, string>) => void;
  go: (id: string) => void;
};
export function InventoryOnboarding(props: Props) {
  const { p, user } = props;
  const query = useQuery({
    queryKey: ['inventory-onboarding', p, user],
    queryFn: () => api<Plan>('/api/v1/staff/hotel-controls/' + p + '/inventory-onboarding'),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  return (
    <main className="run inventory-start">
      <div className="run-row">
        <div>
          <h1>Inventory onboarding</h1>
          {query.data && !query.isError && (
            <small>
              {query.data.hotel.name} · {query.data.hotel.baseCurrency} ·{' '}
              {new Date(query.dataUpdatedAt).toLocaleString('en-GB', {
                timeZone: query.data.hotel.timeZone,
              })}{' '}
              {query.data.hotel.timeZone}
            </small>
          )}
        </div>
        <button disabled={query.isFetching} onClick={() => void query.refetch()}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      {query.isError ? (
        <p role="alert">Cannot load inventory for this property. Check access and retry.</p>
      ) : query.data ? (
        <Dashboard {...props} plan={query.data} />
      ) : (
        <p role="status">Checking products and supplying outlets…</p>
      )}
    </main>
  );
}
function Dashboard({ plan, data, launch, go, canConfigure, p }: Props & { plan: Plan }) {
  const { sites, products, routes, requirements, setup } = plan;
  const [tab, select] = useState('Products'),
    [term, find] = useState(''),
    [filter, choose] = useState('All'),
    [location, site] = useState('');
  const label = (id: string) =>
    sites.find((s) => s.id === id)?.label ??
    (id === 'shared'
      ? 'Shared stock'
      : (plan.cards.find((c) => c.site === id)?.location ?? 'Unavailable outlet'));
  const byId = new Map(products.map((i) => [i.id, i]));
  const money = (v: number | null) =>
    v === null
      ? '—'
      : (v / 100).toLocaleString('en-GB', { style: 'currency', currency: plan.hotel.baseCurrency });
  const missing = products.filter((i) => i.issues.includes('Missing cost'));
  const drinks = products.filter((i) => i.active && i.section === 'drinks');
  const priced = drinks.filter((i) => i.cost !== null && i.cost > 0);
  const supplierSites = sites.filter((s) => requirements.some((r) => r.site === s.id));
  const at = supplierSites.find((s) => s.id === location) ?? supplierSites[0];
  const physical = requirements.filter((r) => r.site === at?.id);
  const openable = physical
    .filter((r) => !r.card?.used && !r.card?.opening)
    .map((r) => byId.get(r.id)!);
  const blocked = routes.filter(
    (r) => r.required && (r.issues.length || r.lines.some((l) => l.issues.length)),
  );
  const authorised = (key: string) => data?.forms.some((f) => f.action === key);
  const command = (key: string, title: string, initial?: Record<string, string>) =>
    authorised(key) && <button onClick={() => launch(key, initial)}>{title}</button>;
  const matches = (i: Product) =>
    [i.name, i.sku, i.category, i.section]
      .join(' ')
      .toLowerCase()
      .includes(term.toLowerCase().trim());
  const shown = products.filter(
    (i) =>
      matches(i) &&
      (filter === 'All' ||
        filter === i.section ||
        (filter === 'Missing costs' && i.issues.includes('Missing cost')) ||
        (filter === 'Unclassified' && !i.category) ||
        (filter === 'Recipes' && i.consume)),
  );
  const change = (name: string) => {
    select(name);
    find('');
    choose('All');
  };
  const exportReport = () =>
    downloadStock(
      [
        ['Ordering outlet', 'Menu', 'Supplying outlet', 'SKU', 'Product', 'Stock source', 'Action'],
        ...routes.flatMap((r) => {
          const common = [
            label(r.source),
            r.section + (r.shiftStart ? ' · shift deductions from ' + r.shiftStart + ' UTC' : ''),
            label(r.target),
          ];
          if (!r.required || !r.lines.length)
            return [
              [
                ...common,
                '',
                '',
                '',
                r.required ? r.issues.join(', ') || 'No listings' : 'Outside plan',
              ],
            ];
          return r.lines.map((l) => [
            ...common,
            byId.get(l.id)!.sku,
            byId.get(l.id)!.name,
            [
              ...new Set(
                requirements
                  .filter((n) => n.site === r.target && n.items.includes(l.id))
                  .flatMap((n) => n.locations.map(label)),
              ),
            ].join(', '),
            r.issues.concat(l.issues).join(', ') || 'Checked',
          ]);
        }),
      ],
      'Inventory-route-review',
      true,
    );
  return (
    <>
      <section className="activation">
        <div className="run-row">
          <div>
            <h2>Supplying outlet readiness</h2>
            <p>
              <strong>
                Drinks pilot · {priced.length} of {drinks.length} costed
              </strong>{' '}
              · {setup.suppliers} active suppliers · {setup.keepers} storekeepers
            </p>
            {(!drinks.length ||
              priced.length !== drinks.length ||
              !setup.suppliers ||
              !setup.keepers) && (
              <p>
                Before the pilot, classify drinks, complete the cost sheet, register a supplier and
                assign a storekeeper.
              </p>
            )}
            <span>
              Each physical product is counted once, including drinks supplied to other outlets.
            </span>
          </div>
          <button
            onClick={() =>
              downloadStock(
                [
                  [
                    'Supplying outlet',
                    'Ordering outlets',
                    'Ready',
                    'Required',
                    'Unsigned',
                    'Checks',
                  ],
                  ...plan.progress.map((a) => [
                    label(a.id),
                    a.origins.map(label).join(', '),
                    String(a.ready),
                    String(a.total),
                    String(a.missing),
                    a.issues.join(', '),
                  ]),
                ],
                'Stock-activation',
                true,
              )
            }
          >
            Readiness Excel
          </button>
        </div>
        <div className="activation-sites">
          {plan.progress.map((a) => (
            <button
              key={a.id}
              onClick={() => {
                site(a.id);
                select('Opening stock');
              }}
            >
              <strong>
                {label(a.id)} · {a.total ? a.percent + '%' : 'No products'}
              </strong>
              <progress max={100} value={a.percent} aria-label={label(a.id)} />
              <span>
                {a.ready} / {a.total} ready · {a.missing} unsigned
              </span>
              <small>Supplies {a.origins.map(label).join(', ')}</small>
              <small>{a.issues.join(' · ')}</small>
            </button>
          ))}
        </div>
        {!plan.progress.length && (
          <p>No count routes are enabled. Confirm the physical stock source before opening.</p>
        )}
        <details>
          <summary>Procurement · {plan.low.length} at or below minimum</summary>
          <p>
            Suggestions use available stock after reservations, rounded up to a full pack. Check
            existing orders, approved price and budget before submitting.
          </p>
          {plan.low.map((a) => {
            const product = byId.get(a.item);
            return (
              <div className="run-row" key={a.site + a.item}>
                <div>
                  <b>
                    {label(a.site)} · {product?.sku} · {product?.name}
                  </b>
                  <br />
                  {a.supplier ?? 'Active supplier required'} · Available {a.free} · Minimum{' '}
                  {a.minimum} · Target {a.target} · Pack {a.pack}
                </div>
                <strong>
                  {a.pending
                    ? 'Open purchase order'
                    : a.units
                      ? 'Suggest ' + a.units
                      : 'Check count or rule'}
                </strong>
                {!a.pending &&
                  a.vendor &&
                  !!a.units &&
                  product &&
                  command('Order', 'Prepare order', {
                    source: a.site,
                    supplier: a.vendor,
                    lines: [
                      product.sku,
                      a.units,
                      product.cost ? (product.cost / 100).toFixed(2) : '',
                    ].join(','),
                    note: 'Review replenishment for ' + product.sku,
                  })}
                {!a.vendor && command('Rule', 'Review supplier', { item: a.item, source: a.site })}
              </div>
            );
          })}
          {command('Supplier', 'Register supplier')} {command('Delegate', 'Assign stock duty')}
        </details>
        <details>
          <summary>Latest closed counts · {plan.variance.length} differences</summary>
          <p>
            Latest completed stocktake for each location. Differences have already been recorded.
            Investigate before making adjustments.
          </p>
          {plan.variance.length > 0 && (
            <button
              onClick={() =>
                downloadStock(
                  [
                    ['Source', 'Day', 'Count', 'SKU', 'Unit', 'Expected', 'Counted', 'Difference'],
                    ...plan.variance.map((a) => [
                      label(a.site),
                      a.day,
                      a.doc,
                      a.sku,
                      a.unit,
                      String(a.expected),
                      String(a.actual),
                      String(a.actual - a.expected),
                    ]),
                  ],
                  'Count-variance',
                  true,
                )
              }
            >
              Variance Excel
            </button>
          )}
          {plan.variance.map((a) => (
            <div className="run-row" key={a.site + a.sku}>
              <div>
                {label(a.site)} · {a.day} · {a.doc} · {a.sku}
              </div>
              <b>
                {a.actual} counted − {a.expected} expected = {a.actual - a.expected} {a.unit}
              </b>
              {command('Incident', 'Investigate', { source: a.site, note: a.doc + ' · ' + a.sku })}
            </div>
          ))}
        </details>
      </section>
      <div className="run-status">
        <div>
          <b>
            {setup.activated
              ? 'Opening window closed'
              : setup.keepers &&
                  setup.suppliers &&
                  !missing.length &&
                  !blocked.length &&
                  requirements.length
                ? 'Review opening evidence'
                : 'Setup in progress'}
          </b>
          <div>
            {setup.keepers} active storekeepers · {setup.suppliers} active suppliers ·{' '}
            {setup.pending} documents awaiting review
          </div>
        </div>
        <button onClick={exportReport}>
          <FileDown size={16} />
          Route review
        </button>
      </div>
      <nav aria-label="Inventory steps">
        {(
          [
            [
              'Products',
              Tags,
              products.length - missing.length + ' / ' + products.length + ' costed',
            ],
            ['Supply routes', Waypoints, blocked.length + ' routes need attention'],
            [
              'Opening stock',
              Boxes,
              requirements.filter((r) => r.card?.opening).length +
                ' / ' +
                requirements.length +
                ' signed',
            ],
            ['Checks', ClipboardList, setup.pending + ' pending documents'],
          ] as const
        ).map(([t, Icon, text]) => (
          <button key={t} aria-pressed={tab === t} onClick={() => change(t)}>
            <Icon size={22} />
            <span>
              {t}
              <small>{text}</small>
            </span>
          </button>
        ))}
      </nav>
      {tab === 'Products' && (
        <section>
          <h2>Product costing</h2>
          <p>
            Use verified costs per base unit. Ingredient totals use the recorded recipe. A blank
            cost means the value is unknown. Service entries are excluded. Only Accounts and
            administrators can see recorded costs.
          </p>
          <div className="run-row">
            <input
              type="search"
              aria-label="Find product"
              placeholder="Product, SKU or class"
              value={term}
              onChange={(e) => find(e.target.value)}
            />
            <select
              aria-label="Product filter"
              value={filter}
              onChange={(e) => choose(e.target.value)}
            >
              {['All', 'drinks', 'food', 'Missing costs', 'Unclassified', 'Recipes'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <button
              onClick={() =>
                downloadStock(
                  [
                    [
                      'SKU',
                      'Product',
                      'Menu',
                      'Unit',
                      'Classification',
                      'Unit cost',
                      'Recipe cost',
                      'Action',
                    ],
                    ...shown.map((i) => [
                      i.sku,
                      i.name,
                      i.section,
                      i.unit,
                      i.category ?? '',
                      i.cost ? (i.cost / 100).toFixed(2) : '',
                      i.recipeCost ? (i.recipeCost / 100).toFixed(2) : '',
                      i.issues.join(', '),
                    ]),
                  ],
                  'Product-review',
                  true,
                )
              }
            >
              Product list ({shown.length})
            </button>
            {command('Classify', 'Classify products')}
            {command('Recipe', 'Recipe')}
            {command('VendorImport', 'Register suppliers')}
          </div>
          <div className="run-table">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Class</th>
                  <th>Unit cost</th>
                  <th>Recipe cost</th>
                  <th>Checks</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <b>{i.name}</b>
                      <small>
                        {i.sku} · {i.section} · {i.unit}
                      </small>
                    </td>
                    <td>{i.category || '—'}</td>
                    <td>
                      {i.cost
                        ? money(i.cost)
                        : i.issues.includes('Missing cost')
                          ? 'Missing'
                          : 'Recorded'}
                    </td>
                    <td>{money(i.recipeCost)}</td>
                    <td>{i.issues.join(' · ') || 'Checked'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!shown.length && <p>No matching products.</p>}
          </div>
          <Sheet
            key={filter + term}
            items={shown}
            today={data?.today ?? ''}
            review={authorised('CostSheet') ? (lines) => launch('CostSheet', { lines }) : undefined}
            money={money}
          />
        </section>
      )}
      {tab === 'Supply routes' && (
        <section>
          <div className="run-row">
            <div>
              <h2>From sale to physical count</h2>
            </div>
            {canConfigure && (
              <Link to="/duty-stock" search={{ propertyId: p }}>
                Shift count settings
              </Link>
            )}
          </div>
          <p>
            Check the supplying outlet first. Each split sale uses its destination’s stock settings.
            Drinks on split routes need counts. Food can stay outside drinks-only controls.
          </p>
          <div className="run-table">
            <table>
              <thead>
                <tr>
                  <th>Ordering outlet</th>
                  <th>Menu</th>
                  <th>Supplying outlet</th>
                  <th>Counting</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {routes.map((r) => {
                  const errors = r.lines.filter((l) => l.issues.length);
                  return (
                    <tr key={r.source + r.section}>
                      <td>{label(r.source)}</td>
                      <td>{r.section}</td>
                      <td>{label(r.target)}</td>
                      <td>
                        {r.counted ? 'Enabled' : 'Off'}
                        {r.shiftStart && <small> · Shift deductions from {r.shiftStart} UTC</small>}
                      </td>
                      <td>
                        {r.issues.length > 0 && (
                          <strong data-pass="false">{r.issues.join(' · ')}</strong>
                        )}
                        {!r.required ? (
                          'Outside plan'
                        ) : errors.length ? (
                          <details>
                            <summary>
                              {errors.length} of {r.lines.length} products need attention
                            </summary>
                            {errors.map((l) => (
                              <p key={l.id}>
                                <b>{byId.get(l.id)?.sku}</b> · {l.issues.join(', ')}
                              </p>
                            ))}
                          </details>
                        ) : (
                          !r.issues.length && (r.lines.length ? 'Checked' : 'No listings')
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button onClick={() => change('Opening stock')}>
            View count locations <ArrowRight size={15} />
          </button>
        </section>
      )}
      {tab === 'Opening stock' && (
        <section>
          <div className="run-row">
            <div>
              <h2>One count per supplying location</h2>
            </div>
            {at && (
              <select
                aria-label="Physical location"
                value={at.id}
                onChange={(e) => site(e.target.value)}
              >
                {supplierSites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
          </div>
          {!at ? (
            <p>
              No physical stock required by the current plan. Review the supply routes and count
              settings.
            </p>
          ) : (
            <>
              <p>
                {physical.length} stock items for{' '}
                {[...new Set(physical.flatMap((r) => r.origins.map(label)))].join(', ')}. Each
                ingredient or product appears once.
              </p>
              <p data-pass="false">
                Approving an opening can activate stock checks across the hotel. Coordinate every
                supplying location and review shared stock before approval. An empty balance can
                stop sales.
              </p>
              <div className="run-table">
                <table>
                  <thead>
                    <tr>
                      <th>Stock item</th>
                      <th>Current draw</th>
                      <th>On hand</th>
                      <th>Reserved</th>
                      <th>Unit cost</th>
                      <th>Action needed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {physical.map((r) => {
                      const i = byId.get(r.id)!;
                      return (
                        <tr key={r.id}>
                          <td>
                            {i.name}
                            <small>
                              {i.sku} · {i.unit}
                            </small>
                          </td>
                          <td>{r.locations.map(label).join(', ')}</td>
                          <td>{r.card?.qty ?? '—'}</td>
                          <td>{r.card?.reserved ?? '—'}</td>
                          <td>
                            {i.cost
                              ? money(i.cost)
                              : i.issues.includes('Missing cost')
                                ? 'Missing'
                                : 'Recorded'}
                          </td>
                          <td>{r.issues.join(' · ') || 'Checked'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!setup.activated && (
                <Sheet
                  key={at.id}
                  place={at.label}
                  items={openable}
                  today={data?.today ?? ''}
                  review={
                    authorised('Intake')
                      ? (lines) => launch('Intake', { lines, source: at.id })
                      : undefined
                  }
                  money={money}
                />
              )}
              <div className="run-row">
                {command('SupplyRoute', 'Review stock source', {
                  source: at.id,
                  destination: at.id,
                })}
                {command('Rule', 'Reorder rule', { source: at.id })}
                {command('Certificate', 'Certify count', { source: at.id, stage28: 'Opening' })}
              </div>
            </>
          )}
        </section>
      )}
      {tab === 'Checks' && (
        <section>
          <h2>Before parallel operations</h2>
          <ol>
            <li>
              Assign a hotel-wide storekeeper and an independent reviewer. Register suppliers and
              classify each stock product.
            </li>
            <li>
              Verify invoice costs and recipe units. Investigate any missing costs before using
              margin reports.
            </li>
            <li>
              Review split destinations and count scopes. Count each physical location once, then
              arrange approval of openings and stock sources together.
            </li>
            <li>
              Set reorder rules and certify opening counts. Resolve pending documents before
              checking the parallel registers.
            </li>
          </ol>
          <div className="run-row">
            {command('VendorImport', 'Register suppliers')}
            {command('Delegate', 'Assign duties')}
            <button className="run-cta" onClick={() => go('rollout')}>
              Parallel operations <ArrowRight size={16} />
            </button>
          </div>
          <div className="run-table">
            <table>
              <thead>
                <tr>
                  <th>Location</th>
                  <th>Product</th>
                  <th>On hand</th>
                  <th>Value at unit cost</th>
                  <th>Opening</th>
                  <th>Reorder rule</th>
                </tr>
              </thead>
              <tbody>
                {plan.cards.map((c) => {
                  const i = byId.get(c.id)!;
                  return (
                    <tr key={c.site + c.id}>
                      <td>{c.location}</td>
                      <td>{i.sku}</td>
                      <td>{c.qty}</td>
                      <td>
                        {i.cost && Number.isSafeInteger(c.qty * i.cost)
                          ? money(c.qty * i.cost)
                          : '—'}
                      </td>
                      <td>{c.opening ? 'Signed' : 'Missing'}</td>
                      <td>{c.rule ? 'Set' : 'Missing'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!plan.cards.length && <p>No stock balances have been recorded.</p>}
          </div>
        </section>
      )}
    </>
  );
}
function Sheet({
  place,
  items,
  today,
  review,
  money,
}: {
  place?: string;
  items: Product[];
  today: string;
  review?: (lines: string) => void;
  money: (value: number) => string;
}) {
  const [lines, set] = useState(''),
    [error, fail] = useState('');
  const opening = !!place;
  const title = opening ? 'Opening count · ' + place : 'Unit cost sheet';
  let checked;
  let invalid = error;
  if (lines)
    try {
      checked = checkSheet(lines, items, opening, today);
    } catch (e) {
      invalid = (e as Error).message;
    }
  return (
    <div className="inventory-sheet">
      <h2>{title}</h2>
      <p>
        {opening
          ? 'Use verified whole quantities, cost per unit and a batch reference. Leave optional expiry blank or use YYYY-MM-DD. Only unopened items are included.'
          : 'Download the filtered list. Keep quantity at 1 and fill in the cost per unit. Remove unchanged rows.'}{' '}
        Upload to check up to 500 rows before review.
      </p>
      <div className="run-row">
        <button
          disabled={!items.length}
          onClick={() =>
            downloadStock(
              [
                opening
                  ? ['SKU', 'quantity', 'cost', 'batch', 'expiry']
                  : ['SKU', 'quantity', 'cost'],
                ...items.map((i) =>
                  opening
                    ? [i.sku, '', i.cost ? (i.cost / 100).toFixed(2) : '', '', '']
                    : [i.sku, '1', ''],
                ),
              ],
              title,
              true,
            )
          }
        >
          <FileDown size={16} />
          Download template ({items.length})
        </button>
        {review && (
          <label>
            Check file{' '}
            <input
              type="file"
              accept=".xlsx,.csv,.tsv"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                e.target.value = '';
                set('');
                fail('');
                try {
                  set(await stockFile(file));
                } catch {
                  fail('Check the file format and size. Use up to 500 rows and 1 MB.');
                }
              }}
            />
          </label>
        )}
      </div>
      {invalid && <p role="alert">{invalid}</p>}
      {checked && review && (
        <>
          <p>
            {checked.rows.length} products ·{' '}
            {opening
              ? 'Opening value ' + money(checked.total)
              : checked.rows.filter((r) => !!r.item.cost).length + ' existing costs selected'}{' '}
            · No changes saved
          </p>
          <div className="run-table">
            <table>
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Product</th>
                  <th>Unit</th>
                  <th>Current cost</th>
                  <th>Submitted cost</th>
                  {opening && (
                    <>
                      <th>Count</th>
                      <th>Batch</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {checked.rows.map((r) => (
                  <tr key={r.item.sku}>
                    <td>{r.item.sku}</td>
                    <td>{r.item.name}</td>
                    <td>{r.item.unit}</td>
                    <td>{r.item.cost ? money(r.item.cost) : '—'}</td>
                    <td>{money(r.minor)}</td>
                    {opening && (
                      <>
                        <td>{r.qty}</td>
                        <td>{r.batch}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="run-cta" onClick={() => review(lines)}>
            Review document
          </button>
        </>
      )}
    </div>
  );
}
