import { useState } from 'react';
import { useWorkspace } from './context.js';
import { catalogueGroups, productCatalogueGroup, type CatalogueGroup } from './catalogue-groups.js';
import { ProductExport } from './product-export.js';
import { ProductForm } from './catalogue.js';
import type { MenuItem } from './types.js';

type RecordLine = {
  id: string;
  name: string;
  description: string;
  value: string;
  product?: MenuItem;
};
export function DelegatedDirectory({
  page,
  group,
  edit,
}: {
  page: string;
  group: CatalogueGroup;
  edit: boolean;
}) {
  const { currentProperty, menuItems, outlets, rooms, tables, outletMenu, savedVersion } =
    useWorkspace();
  const [query, search] = useState('');
  const [selection, select] = useState<{ version: number; item?: MenuItem }>();
  const products = (menuItems.data ?? []).filter(
    (p) => group === 'all' || productCatalogueGroup(p) === group,
  );
  const money = (value?: number | null, currency = currentProperty.baseCurrency) =>
    value == null
      ? 'Outlet pricing'
      : new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(value / 100);
  const title = (p: MenuItem) => p.baseNameI18n.en ?? Object.values(p.baseNameI18n)[0] ?? p.sku;
  const rows: RecordLine[] =
    page === 'destinations'
      ? [
          ...(rooms.data ?? []).map((r) => ({
            id: r.id,
            name: 'Room ' + r.number,
            description: [r.wing, r.floor, r.section].filter(Boolean).join(' · '),
            value: r.directions ?? '',
          })),
          ...(tables.data ?? []).map((t) => ({
            id: t.id,
            name: t.label,
            description: [t.section, t.seats && t.seats + ' seats'].filter(Boolean).join(' · '),
            value: t.directions ?? '',
          })),
        ]
      : page === 'outlets'
        ? (outlets.data ?? []).map((o) => ({
            id: o.id,
            name: o.nameI18n.en ?? Object.values(o.nameI18n)[0] ?? o.type,
            description: [
              o.type,
              ...(o.daypartConfig ?? []).map((d) => d.daypart + ' ' + d.start + ' – ' + d.end),
            ].join(' · '),
            value: o.status,
          }))
        : page === 'menu'
          ? (outletMenu.data ?? []).map((m) => ({
              id: m.id,
              name: title(m.menuItem),
              description: [
                m.menuItem.sku,
                m.kitchenStation,
                m.isAvailable ? 'Available' : 'Unavailable',
              ].join(' · '),
              value: money(m.priceMinor, m.currency),
            }))
          : products.map((p) => ({
              id: p.id,
              name: title(p),
              description: [
                p.sku,
                p.category?.nameI18n.en,
                p.isActive ? 'Published' : 'Hidden',
                p.stockTracked ? 'Stock tracked' : '',
              ]
                .filter(Boolean)
                .join(' · '),
              value: money(p.basePriceMinor),
              product: p,
            }));
  const matches = rows.filter((r) =>
    [r.name, r.description, r.value].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (page === 'dishes' && edit && selection?.version === savedVersion)
    return (
      <section className="staff-panel">
        <button type="button" className="ops-button" onClick={() => select(undefined)}>
          Back to products
        </button>
        <ProductForm item={selection.item} initialGroup={group} />
      </section>
    );
  return (
    <section className="staff-panel portal-directory">
      <header>
        <label>
          Search {page === 'dishes' ? 'products' : page}
          <input type="search" value={query} onChange={(e) => search(e.target.value)} />
        </label>
        <span role="status">
          {matches.length} of {rows.length} shown
        </span>
        {page === 'dishes' && edit && group !== 'services' && (
          <button
            className="ops-button is-primary"
            onClick={() => select({ version: savedVersion })}
          >
            Add product
          </button>
        )}
      </header>
      {page === 'dishes' && (
        <ProductExport
          items={matches.flatMap((m) => (m.product ? [m.product] : []))}
          scope={catalogueGroups[group].title}
          disabled={!matches.length}
        />
      )}
      {matches.map((r) => (
        <article key={r.id}>
          {r.product?.imageUrl && (
            <img src={r.product.imageUrl} alt="" width="50" height="50" loading="lazy" />
          )}
          <div>
            <strong>{r.name}</strong>
            <small>{r.description}</small>
          </div>
          <span>{r.value}</span>
          {edit && r.product && (
            <button
              className="ops-button"
              onClick={() => select({ item: r.product, version: savedVersion })}
            >
              Edit details
            </button>
          )}
        </article>
      ))}
      {!matches.length && (
        <p>
          No matching records.{' '}
          {query && (
            <button className="ops-button" onClick={() => search('')}>
              Clear search
            </button>
          )}
        </p>
      )}
    </section>
  );
}
