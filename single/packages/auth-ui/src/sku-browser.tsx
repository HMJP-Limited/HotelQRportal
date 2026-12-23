import { useRef, useState } from 'react';
import type { State } from './sku.js';

const catalogue: Record<string, string> = {
  red: 'Drinks',
  blue: 'Food',
  other: 'Personal care',
  services: 'Services',
  ungrouped: 'Other',
};
type Props = Pick<State, 'links' | 'products'> & {
  propertyId: string;
  busy: boolean;
  imageUrl?: (value: string | null) => string | undefined;
  onLink?: (id: string) => void;
};

function ProductPhoto({ src, name }: { src?: string; name: string }) {
  const [failed, setFailed] = useState('');
  return (
    <span aria-hidden className="sku-photo">
      {src && failed !== src ? (
        <img loading="lazy" src={src} alt="" onError={() => setFailed(src)} />
      ) : (
        name
          .split(/\s+/)
          .slice(0, 2)
          .map((word) => word[0])
          .join('')
          .toUpperCase()
      )}
    </span>
  );
}

export function SkuBrowser({ products, links, onLink, propertyId, imageUrl, busy }: Props) {
  const key = 'hotelqr.sku.view.' + propertyId;
  const [view, setView] = useState(() => {
    try {
      return localStorage.getItem(key) === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const [text, search] = useState(''),
    [group, choose] = useState(''),
    [status, filter] = useState('');
  const [page, go] = useState(0),
    [limit, size] = useState(24);
  const root = useRef<HTMLElement>(null);
  const codes = new Map<string, State['links']>();
  for (const link of links) {
    const entries = codes.get(link.item_id) ?? [];
    entries.push(link);
    codes.set(link.item_id, entries);
  }
  const term = text.toLowerCase().trim();
  const matches = products.flatMap((product) => {
    if (group && group !== product.group) return [];
    const all = codes.get(product.id) ?? [];
    const active = all.filter((l) => l.state === 'active');
    const pending = all.filter((l) => l.state === 'pending');
    if (
      (status === 'linked' && !active.length) ||
      (status === 'missing' && active.length) ||
      (status === 'pending' && !pending.length) ||
      (status === 'hidden' && product.active)
    )
      return [];
    if (
      term &&
      ![product.name, product.sku, ...all.map((l) => l.code)].join(' ').toLowerCase().includes(term)
    )
      return [];
    return [{ product, active, pending }];
  });
  const last = Math.max(0, Math.ceil(matches.length / limit) - 1);
  const index = Math.min(last, page);
  const start = index * limit;
  const records = matches.slice(start, start + limit);
  const reset = () => {
    go(0);
    search('');
    filter('');
    choose('');
  };
  function move(n: number) {
    go(n);
    root.current?.scrollIntoView({ block: 'start' });
  }
  return (
    <section className="sku-browser" ref={root} aria-label="Product codes">
      <div className="sku-toolbar">
        <label>
          Search products
          <input
            type="search"
            placeholder="Name, SKU or barcode"
            aria-label="Search products"
            value={text}
            onChange={(e) => {
              search(e.target.value);
              go(0);
            }}
          />
        </label>
        <label>
          Catalogue
          <select
            value={group}
            onChange={(e) => {
              choose(e.target.value);
              go(0);
            }}
          >
            <option value="">All catalogues</option>
            {Array.from(new Set(products.map((p) => p.group)))
              .sort()
              .map((g) => (
                <option key={g} value={g}>
                  {catalogue[g] ?? g}
                </option>
              ))}
          </select>
        </label>
        <label>
          Product status
          <select
            value={status}
            aria-label="Filter products"
            onChange={(e) => {
              filter(e.target.value);
              go(0);
            }}
          >
            <option value="">All products</option>
            <option value="linked">Registered</option>
            <option value="missing">Unregistered</option>
            <option value="pending">Awaiting approval</option>
            <option value="hidden">Hidden</option>
          </select>
        </label>
        <div className="sku-views" role="group" aria-label="Product layout">
          {['list', 'grid'].map((v) => (
            <button
              key={v}
              aria-pressed={view === v}
              onClick={() => {
                setView(v);
                try {
                  localStorage.setItem(key, v);
                } catch {
                  /* Session only */
                }
              }}
            >
              <svg
                aria-hidden
                width="17"
                height="17"
                viewBox="0 0 20 20"
                stroke="currentColor"
                strokeWidth="1.7"
                fill="none"
                strokeLinejoin="round"
                strokeLinecap="round"
              >
                <path
                  d={
                    v === 'list'
                      ? 'M3 4h1m4 0h9M3 10h1m4 0h9M3 16h1m4 0h9'
                      : 'M2 2h6v6H2z M12 2h6v6h-6z M2 12h6v6H2z M12 12h6v6h-6z'
                  }
                />
              </svg>
              {v === 'list' ? 'List' : 'Grid'}
            </button>
          ))}
        </div>
      </div>
      <div className="sku-count">
        <strong role="status">
          {matches.length ? start + 1 + '–' + (start + records.length) + ' of ' : ''}
          {matches.length} {matches.length === 1 ? 'product' : 'products'}
        </strong>
        {(status || term || group) && <button onClick={reset}>Clear filters</button>}
        <label>
          Per page
          <select
            value={limit}
            onChange={(e) => {
              size(+e.target.value);
              go(0);
            }}
          >
            {[12, 24, 48, 96].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      {records.length ? (
        <div className={'sku-results sku-' + view} data-actions={!!onLink}>
          {view === 'list' && (
            <div className="sku-columns" aria-hidden>
              <span>Product</span>
              <span>Internal SKU</span>
              <span>Pack size</span>
              <span>Barcodes</span>
              {onLink && <span>Action</span>}
            </div>
          )}
          {records.map(({ product: p, active, pending }) => (
            <article className="sku-product" key={p.id}>
              <div className="sku-identity">
                <ProductPhoto name={p.name} src={imageUrl?.(p.image)} />
                <div>
                  <strong>{p.name}</strong>
                  <small>
                    {catalogue[p.group] ?? p.group}
                    {!p.active && <b>Hidden</b>}
                  </small>
                </div>
              </div>
              <div className="sku-number">
                <small>SKU</small>
                <code>{p.sku}</code>
              </div>
              <div className="sku-pack">
                <small>Pack</small>
                {p.size || 'Check pack'}
              </div>
              <div className="sku-codes">
                {!!active.length && <span data-state="linked">Linked</span>}
                {!!pending.length && <span data-state="pending">{pending.length} pending</span>}
                {!active.length && !pending.length && <span>Unlinked</span>}
                {active.map((l) => (
                  <code key={l.id}>{l.code}</code>
                ))}
              </div>
              {onLink && (
                <button
                  className="sku-connect"
                  aria-label={'Link code to ' + p.name}
                  disabled={busy}
                  onClick={() => onLink(p.id)}
                >
                  + Link code
                </button>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p className="sku-empty">
          {products.length
            ? 'No products match these filters.'
            : 'No products in this hotel catalogue.'}
        </p>
      )}
      {last > 0 && (
        <nav className="sku-paging" aria-label="Product pages">
          <button disabled={!index} onClick={() => move(index - 1)}>
            Previous
          </button>
          Page {index + 1} of {last + 1}
          <button disabled={index >= last} onClick={() => move(index + 1)}>
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
