import { useEffect, useState } from 'react';
import { SkuBrowser } from './sku-browser.js';
import { retailCode } from '@hotelqr/contracts';
import { labelFile, readRows, csv } from './sku-files.js';
import './sku.css';
import './sku-browser.css';
const flags = {
  sales: 'Enable barcode sales',
  approval: 'Require a second manager for all registrations',
  offline: 'Allow offline capture',
  sound: 'Scan sound',
  vibrate: 'Vibration',
  continuous: 'Continue to next product',
  autoSubmit: 'Submit verified single packs immediately',
  labels: 'Enable label downloads',
};
type Product = {
  name: string;
  sku: string;
  id: string;
  active: boolean;
  size: string;
  group: string;
  image: string | null;
  offers: { outletId: string; currency: string; priceMinor: string; isAvailable: boolean }[];
};
type Entry = {
  label: string;
  item: string;
  code: string;
  units: number;
  alternative?: string;
  stockOnly: boolean;
  reason?: string;
  replacement?: string;
};
export type State = {
  property: string;
  products: Product[];
  outlets: { id: string; name: string }[];
  revision: number;
  settings: Record<keyof typeof flags, boolean> & {
    grants: Record<string, string>;
    labelWidth: number;
    labelHeight: number;
  };
  people: { id: string; name: string }[];
  links: {
    id: string;
    code: string;
    item_id: string;
    state: string;
    normalized: string;
    details: Entry;
  }[];
  access: { admin: boolean; manager: boolean; register: boolean };
  events: {
    id: string;
    created: string;
    action: string;
    name: string;
    details: {
      device: string;
      data: { code?: string; number?: string; quantity?: number; sku?: string };
    };
  }[];
};
type Api = <T>(path: string, init?: RequestInit) => Promise<T>;
type Props = {
  propertyId: string;
  api: Api;
  imageUrl?: (value: string | null) => string | undefined;
};
export function SkuPanel(props: Props) {
  return <HotelSku key={props.propertyId} {...props} />;
}
function HotelSku({ propertyId, api, imageUrl }: Props) {
  const path = '/api/v1/staff/sku/' + propertyId;
  const [data, set] = useState<State>(),
    [tab, page] = useState('Products'),
    [linking, link] = useState(false),
    [msg, tell] = useState(''),
    [busy, lock] = useState(false),
    [selected, select] = useState(''),
    [code, scan] = useState(''),
    [batch, prepare] = useState<Entry[]>([]),
    [design, style] = useState('Standard'),
    [format, file] = useState('PDF'),
    [location, outlet] = useState(''),
    [target, pick] = useState(''),
    [width, w] = useState(50),
    [height, h] = useState(30);
  async function refresh() {
    const v = await api<State>(path);
    set(v);
    w(v.settings.labelWidth);
    h(v.settings.labelHeight);
  }
  useEffect(() => {
    void refresh().catch((e) => tell(e.message));
  }, [path]);
  async function work(fn: () => Promise<void>) {
    lock(true);
    tell('');
    try {
      await fn();
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Try again');
    } finally {
      lock(false);
    }
  }
  const send = async (b: unknown) => {
    const r = await api<{ results?: { state: string }[] }>(path, {
      method: 'POST',
      body: JSON.stringify(b),
    });
    tell(
      r.results?.some((x) => x.state === 'pending')
        ? 'Saved for review. Check the approvals queue.'
        : 'Saved successfully.',
    );
    await refresh();
  };
  if (!data)
    return (
      <div className="sku-panel" role="status">
        {msg || 'Opening SKU & Barcodes…'}
        <button onClick={() => work(refresh)}>Refresh</button>
      </div>
    );
  const { products, links, access, settings, events } = data;
  const active = links.filter((l) => l.state === 'active'),
    pending = links.filter((l) => l.state === 'pending');
  const mapped = new Set(active.map((l) => l.item_id));
  const item = products.find((p) => p.id === selected),
    byId = (id: string) => products.find((p) => p.id === id);
  const owned = active.find((l) => l.normalized === retailCode(code));
  const selectedCode = active.find((l) => l.id === target);
  const eventRows = events.map((e) => [
    e.created,
    e.name,
    e.action,
    e.details.device,
    JSON.stringify(e.details.data),
  ]);
  const panel = (name: string) => {
    if (name === 'Labels') {
      pick('');
      outlet('');
    }
    link(false);
    page(name);
    tell('');
  };
  function decide(action: string, id: string) {
    const reason = prompt('Record the reason for this change')?.trim();
    if (reason) void work(() => send({ action, id, reason }));
  }
  const offer = item?.offers.find((o) => o.outletId === location && o.isAvailable);
  const eligible = products.filter((p) => p.active);
  const activeCount = eligible.filter((p) => mapped.has(p.id)).length;
  return (
    <section className="sku-panel">
      <div className="sku-row sku-summary">
        <div>
          <strong>{data.property}</strong>
          <span>
            {eligible.length ? Math.round((activeCount / eligible.length) * 100) : 0}% linked
          </span>
          <progress
            aria-label="Active products with barcodes"
            max={eligible.length || 1}
            value={activeCount}
          />
        </div>
        <button disabled={busy} onClick={() => work(refresh)}>
          Refresh
        </button>
      </div>
      <div className="sku-fields sku-metrics">
        {[
          [activeCount, 'Active products linked'],
          [eligible.length - activeCount, 'Active without codes'],
          [pending.length, 'Awaiting approval'],
          [events.filter((e) => e.action === 'unknown').length, 'Recent unknown scans'],
        ].map(([n, label]) => (
          <div key={label} className="sku-card">
            <strong className="sku-kpi">{n}</strong>
            {label}
          </div>
        ))}
      </div>
      <nav className="sku-row sku-tabs" aria-label="Barcode tools">
        {[
          'Products',
          'Assignments',
          'Approvals',
          ...(access.register ? ['Import'] : []),
          ...(settings.labels ? ['Labels'] : []),
          'Activity',
          ...(access.admin ? ['Settings'] : []),
        ].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => panel(t)}>
            {t}
          </button>
        ))}
      </nav>
      {msg && (
        <p className="sku-msg" role="status">
          {msg}
        </p>
      )}
      {tab === 'Products' && (
        <>
          <SkuBrowser
            key={propertyId}
            products={products}
            links={links}
            propertyId={propertyId}
            imageUrl={imageUrl}
            busy={busy}
            onLink={
              access.register
                ? (product) => {
                    select(product);
                    scan('');
                    tell('');
                    link(true);
                  }
                : undefined
            }
          />
          {linking && item && access.register && (
            <dialog
              className="sku-editor"
              aria-labelledby="sku-editor-title"
              ref={(node) => {
                if (node && !node.open) node.showModal();
              }}
              onCancel={(e) => {
                if (busy) e.preventDefault();
                else link(false);
              }}
            >
              <form
                key={item.id}
                className="sku-card"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const replacement = owned && owned.item_id !== item.id ? owned.id : undefined;
                  void work(async () => {
                    await send({
                      action: 'register',
                      entries: [
                        {
                          code,
                          item: item.id,
                          label: f.get('label'),
                          units: Number(f.get('units')),
                          alternative: f.get('alt') || undefined,
                          stockOnly: f.has('stockOnly'),
                          replacement,
                          reason: f.get('reason') || undefined,
                        },
                      ],
                    });
                    link(false);
                    select('');
                    scan('');
                  });
                }}
              >
                <h3 id="sku-editor-title">
                  {item.name} · {item.sku}
                </h3>
                <div className="sku-fields">
                  <label>
                    Barcode
                    <input required autoFocus value={code} onChange={(e) => scan(e.target.value)} />
                  </label>
                  <label>
                    Verified size or selling unit
                    <input required name="label" defaultValue={item.size || ''} minLength={2} />
                  </label>
                  <label>
                    Units per scan
                    <input type="number" required name="units" defaultValue={1} min={1} max={99} />
                  </label>
                  <label>
                    Offer another selling unit
                    <select name="alt">
                      <option value="">No choice</option>
                      {products
                        .filter((p) => p.id !== item.id && p.active)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    <input type="checkbox" name="stockOnly" />
                    Inventory only
                  </label>
                </div>
                {owned && owned.item_id !== item.id && (
                  <label>
                    Assigned to {byId(owned.item_id)?.name}. A second administrator must approve
                    replacement.
                    <input
                      required
                      minLength={3}
                      name="reason"
                      placeholder="Reason for reassignment"
                    />
                  </label>
                )}
                <div className="sku-row">
                  <button
                    type="button"
                    onClick={() => scan('HS-' + crypto.randomUUID().slice(0, 8).toUpperCase())}
                  >
                    Generate hotel code
                  </button>
                  <button type="button" disabled={busy} onClick={() => link(false)}>
                    Cancel
                  </button>
                  <button className="sku-primary" disabled={busy || !retailCode(code)}>
                    Submit barcode
                  </button>
                </div>
                {msg && (
                  <p role="status" className="sku-msg">
                    {msg}
                  </p>
                )}
              </form>
            </dialog>
          )}
        </>
      )}
      {['Assignments', 'Approvals'].includes(tab) && (
        <>
          <button
            onClick={() =>
              csv(
                [
                  ['SKU', 'Barcode', 'Unit', 'Quantity', 'Alternative SKU', 'Inventory only'],
                  ...active.map((l) => [
                    byId(l.item_id)?.sku ?? '',
                    l.code,
                    l.details.label,
                    String(l.details.units),
                    byId(l.details.alternative ?? '')?.sku ?? '',
                    String(l.details.stockOnly),
                  ]),
                ],
                'Hotel-SKU',
              )
            }
          >
            Export active links
          </button>
          {(tab === 'Approvals' ? pending : active).map((l) => (
            <div className="sku-card" key={l.id}>
              <strong>
                {byId(l.item_id)?.name} · {l.code}
              </strong>
              <p>
                {l.details.units} × {l.details.label}{' '}
                {l.details.stockOnly ? '· Inventory only' : ''}{' '}
                {l.details.alternative && ' / ' + byId(l.details.alternative)?.name}{' '}
                {l.details.reason}
              </p>
              {l.state === 'pending' && active.some((x) => x.normalized === l.normalized) && (
                <b>
                  Conflict with{' '}
                  {byId(active.find((x) => x.normalized === l.normalized)!.item_id)?.name}
                </b>
              )}
              {access.manager && (
                <div className="sku-row">
                  {l.state === 'active' ? (
                    <button onClick={() => decide('retire', l.id)}>Retire link</button>
                  ) : (
                    <>
                      <button onClick={() => decide('approve', l.id)}>Approve</button>
                      <button onClick={() => decide('decline', l.id)}>Decline</button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
          {!(tab === 'Approvals' ? pending : active).length && <p>No {tab.toLowerCase()} yet.</p>}
        </>
      )}
      {tab === 'Import' && (
        <div className="sku-card">
          <h3>Import existing products</h3>
          <p>
            CSV or first Excel sheet. Use text cells and one row per code. Up to 250 rows. Import
            leaves prices, availability and balances unchanged.
          </p>
          <button
            onClick={() =>
              csv(
                [
                  ['SKU', 'Barcode', 'Unit', 'Quantity', 'Alternative SKU', 'Inventory only'],
                  ...products.map((p) => [p.sku, '', p.size || '', '1', '', 'false']),
                ],
                'Barcode-template',
              )
            }
          >
            Download worksheet
          </button>
          <input
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => {
              const f = e.target.files?.[0];
              prepare([]);
              if (f)
                void work(async () => {
                  const [header, ...rows] = await readRows(f);
                  if (header?.[0] !== 'SKU' || header[1] !== 'Barcode')
                    throw Error('Use the worksheet headings.');
                  const id = (sku: string) => {
                    const p = products.find((p) => p.sku === sku);
                    if (!p) throw Error('Unknown SKU ' + sku);
                    return p.id;
                  };
                  const codes = new Set();
                  prepare(
                    rows
                      .filter((r) => r[1])
                      .map(([sku, c, label, units, alt, inv]) => {
                        const k = retailCode(c!);
                        if (
                          !k ||
                          codes.has(k) ||
                          !label ||
                          !['true', 'false', ''].includes((inv ?? '').toLowerCase())
                        )
                          throw Error('Invalid or duplicate row for ' + sku);
                        codes.add(k);
                        return {
                          item: id(sku!),
                          code: c!,
                          label,
                          units: Number(units || 1),
                          alternative: alt ? id(alt) : undefined,
                          stockOnly: inv?.toLowerCase() === 'true',
                        };
                      }),
                  );
                });
            }}
          />
          {batch.map((d) => (
            <div key={d.code}>
              {byId(d.item)?.name} · {d.code} · {d.units} × {d.label}
            </div>
          ))}
          <button
            disabled={busy || !batch.length || batch.length > 250}
            onClick={() =>
              work(async () => {
                await send({ action: 'register', entries: batch });
                prepare([]);
              })
            }
          >
            Submit {batch.length} links
          </button>
        </div>
      )}
      {tab === 'Labels' && (
        <form
          className="sku-card"
          onSubmit={(e) => {
            e.preventDefault();
            if (!selectedCode || !item || selectedCode.item_id !== item.id) return;
            if (
              ['Retail', 'Shelf'].includes(design) &&
              (!offer || selectedCode.details.stockOnly)
            ) {
              tell('Choose a sales barcode and an available outlet.');
              return;
            }
            const count = Number(new FormData(e.currentTarget).get('copies'));
            const sub =
              design === 'Branded'
                ? data.property
                : design === 'Inventory'
                  ? item.sku + ' · ' + selectedCode.details.label
                  : ['Retail', 'Shelf'].includes(design) && offer
                    ? offer.currency +
                      ' ' +
                      ((Number(offer.priceMinor) * selectedCode.details.units) / 100).toFixed(2)
                    : design === 'Minimal'
                      ? ''
                      : item.sku;
            void work(() =>
              labelFile(
                width,
                height,
                design === 'Shelf' ? sub : item.name,
                design === 'Shelf' ? item.name : sub,
                selectedCode.code,
                format,
                count,
              ),
            );
          }}
        >
          <h3>Code 128 product labels</h3>
          <div className="sku-fields">
            <label>
              Registered code
              <select
                required
                value={target}
                onChange={(e) => {
                  pick(e.target.value);
                  select(active.find((l) => l.id === e.target.value)?.item_id ?? '');
                }}
              >
                <option value="">Select</option>
                {active.map((l) => (
                  <option key={l.id} value={l.id}>
                    {byId(l.item_id)?.name} · {l.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Design
              <select value={design} onChange={(e) => style(e.target.value)}>
                {['Minimal', 'Standard', 'Retail', 'Branded', 'Inventory', 'Shelf'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            {['Retail', 'Shelf'].includes(design) && (
              <label>
                Price at
                <select value={location} required onChange={(e) => outlet(e.target.value)}>
                  <option value="">Select outlet</option>
                  {data.outlets
                    .filter((o) => item?.offers.some((f) => f.outletId === o.id && f.isAvailable))
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              Format
              <select value={format} onChange={(e) => file(e.target.value)}>
                {['PDF', 'A4', 'PNG', 'SVG', 'JPEG'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Width mm
              <input
                type="number"
                min="30"
                max="150"
                required
                value={width}
                onChange={(e) => w(Number(e.target.value))}
              />
            </label>
            <label>
              Height mm
              <input
                type="number"
                min="20"
                max="150"
                required
                value={height}
                onChange={(e) => h(Number(e.target.value))}
              />
            </label>
            <label>
              PDF copies
              <input name="copies" type="number" min={1} max={250} defaultValue={1} />
            </label>
          </div>
          <button
            disabled={
              busy ||
              !selectedCode ||
              item?.id !== selectedCode.item_id ||
              (['Retail', 'Shelf'].includes(design) && !offer)
            }
          >
            Download labels
          </button>
        </form>
      )}
      {tab === 'Activity' && (
        <>
          <button
            onClick={() =>
              csv(
                [['Date', 'Operator', 'Event', 'Device', 'Details'], ...eventRows],
                'Hotel-SKU-activity',
              )
            }
          >
            Export latest {eventRows.length} events
          </button>
          <div className="sku-fields">
            {['sale', 'matched', 'unknown', 'verify', 'conflict'].map((k) => (
              <div key={k} className="sku-card">
                {k} · {events.filter((e) => e.action === k).length}
              </div>
            ))}
          </div>
          {events.map((e) => (
            <details className="sku-card" key={e.id}>
              <summary>
                {e.action} · {e.name} · {new Date(e.created).toLocaleString()} {e.details.data.code}
                {e.action === 'sale' && (
                  <>
                    {' '}
                    · Order {e.details.data.number} · {e.details.data.quantity} ×{' '}
                    {e.details.data.sku}
                  </>
                )}
              </summary>
              <pre>{JSON.stringify(e.details, null, 2)}</pre>
            </details>
          ))}
        </>
      )}
      {tab === 'Settings' && access.admin && (
        <form
          className="sku-card"
          key={data.revision}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void work(() =>
              send({
                action: 'settings',
                revision: data.revision,
                settings: {
                  ...Object.fromEntries(Object.keys(flags).map((k) => [k, f.has(k)])),
                  labelWidth: Number(f.get('width')),
                  labelHeight: Number(f.get('height')),
                  grants: Object.fromEntries(
                    data.people.map((p) => [p.id, f.get(p.id)]).filter((pair) => pair[1]),
                  ),
                },
              }),
            );
          }}
        >
          <h3>Scanner and sales controls</h3>
          <div className="sku-fields">
            {Object.entries(flags).map(([k, v]) => (
              <label key={k} className="sku-card">
                <input
                  name={k}
                  type="checkbox"
                  defaultChecked={settings[k as keyof typeof flags]}
                />
                {v}
              </label>
            ))}
            <label>
              Default width mm
              <input
                type="number"
                required
                name="width"
                min={30}
                max={150}
                defaultValue={settings.labelWidth}
              />
            </label>
            <label>
              Default height mm
              <input
                type="number"
                required
                name="height"
                min={20}
                max={150}
                defaultValue={settings.labelHeight}
              />
            </label>
          </div>
          <h3>Additional property-wide access</h3>
          <p>
            Registrars see products and outlet prices and submit codes for review. Inventory staff
            can also post tracked stock movements. Existing administrator and manager permissions
            remain in effect.
          </p>
          <div className="sku-fields">
            {data.people.map((p) => (
              <label key={p.id}>
                {p.name}
                <select name={p.id} defaultValue={settings.grants[p.id] ?? ''}>
                  <option value="">No additional access</option>
                  <option value="registrar">Registrar</option>
                  <option value="inventory">Inventory officer</option>
                </select>
              </label>
            ))}
          </div>
          <button disabled={busy}>Save settings</button>
        </form>
      )}
    </section>
  );
}
