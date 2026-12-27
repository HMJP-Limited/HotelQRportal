import { ReasonField } from '@hotelqr/report-ui';
import { useSkuProperties } from '../../lib/sku-properties.js';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { useRasterPreview } from '@hotelqr/auth-ui/raster-preview';
import { StoreOperations } from './store-operations.js';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  DietaryTagSchema,
  CreateMenuItemSchema,
  UpdateMenuItemSchema,
  StockAdjustmentSchema,
  ProductImageUploadSchema,
} from '@hotelqr/contracts';
import { Link } from '@tanstack/react-router';
import {
  BookOpen,
  CircleAlert,
  Coins,
  ImageOff,
  Package,
  Search as SearchIcon,
  SlidersHorizontal,
  CheckCheck,
  ArrowUpRight,
  Grid2X2,
  Table2,
} from 'lucide-react';
import { useWorkspace } from './context.js';
import { Drawer, formatMoney } from './ui.js';
import { Panel, QueryNotice, SearchField, useOnline } from '../operations/ui.js';
import type { MenuItem, StockBalance } from './types.js';
import { catalogueGroups, productCatalogueGroup, type CatalogueGroup } from './catalogue-groups.js';
import './catalogue.css';
import { ProductExport } from './product-export.js';
import { ProductStudio } from './product-studio.js';
import { BulkPricing } from './bulk-pricing.js';
import { productAssigned } from './product-workspace-model.js';

import { productImageUrl, safeHttpUrl } from './product-image-url.js';
function amount(value: FormDataEntryValue | null, label: string, optional = false) {
  const text = String(value ?? '').trim();
  if (!text && optional) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text))
    throw new Error(`${label}: enter an amount with no more than two decimal places.`);
  const [whole, fraction = ''] = text.split('.'),
    result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(result) || result > 2147483647)
    throw new Error(`${label}: enter an amount between 0 and 21,474,836.47.`);
  return result;
}
const productName = (item: MenuItem) =>
  item.baseNameI18n.en ?? Object.values(item.baseNameI18n)[0] ?? item.sku;
const labelName = (values?: Record<string, string> | null) =>
  values?.en ?? Object.values(values ?? {})[0] ?? '';
function ProductThumbnail({ item }: { item: MenuItem }) {
  const [failed, setFailed] = useState(false),
    src = productImageUrl(item.imageUrl);
  useEffect(() => setFailed(false), [item.imageUrl]);
  return (
    <div className="catalogue-thumbnail">
      {src && !failed ? (
        <img src={src} alt={productName(item)} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span role="img" aria-label="No product image">
          <ImageOff aria-hidden="true" />
        </span>
      )}
    </div>
  );
}
function ImageEditor({ item, disabled }: { item: MenuItem; disabled: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <Drawer
      modern
      title={`Image: ${productName(item)}`}
      trigger={item.imageUrl ? 'Manage photos' : 'Add image'}
      disabled={disabled}
      busy={busy}
    >
      <div className="dish-editor">
        <ProductImageForm key={item.id + ':' + item.revision} item={item} onBusyChange={setBusy} />
      </div>
    </Drawer>
  );
}
const pageSizeOptions = ['10', '20', '50', '100', 'all'];
const pageSizeKey = 'hotelqr.staff.catalogue.pageSize';

function savedLayout(): 'grid' | 'table' {
  try {
    return localStorage.getItem('hotelqr.staff.catalogue.layout') === 'table' ? 'table' : 'grid';
  } catch {
    return 'grid';
  }
}

function savedPageSize() {
  try {
    const size = localStorage.getItem(pageSizeKey);
    if (size && pageSizeOptions.includes(size)) return size;
  } catch {
    // The grid also works when browser storage is unavailable.
  }
  return '20';
}

export function ProductCatalogue({
  renderTranslation,
  group = 'all',
}: {
  renderTranslation: (item: MenuItem) => ReactNode;
  group?: CatalogueGroup;
}) {
  const sku = useSkuProperties(currentUser()!.id);
  const { menuItems, outlets, menuCategories, currentProperty, mutate, setScopeProtection } =
      useWorkspace(),
    online = useOnline();
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState('all'),
    [category, setCategory] = useState('all'),
    [outlet, setOutlet] = useState('all'),
    [sort, setSort] = useState('recent'),
    [page, setPage] = useState(0),
    [pageSize, setPageSize] = useState(savedPageSize),
    [layout, setLayout] = useState(savedLayout),
    [view, setView] = useState<'products' | 'bulk'>('products'),
    [selectedProductId, setSelectedProductId] = useState<string | null>(() =>
      new URLSearchParams(window.location.search).get('product'),
    ),
    [workspaceDirty, setWorkspaceDirty] = useState(false),
    [workspaceBusy, setWorkspaceBusy] = useState(false);
  useLayoutEffect(() => {
    setScopeProtection?.({ dirty: workspaceDirty, busy: workspaceBusy });
  }, [workspaceDirty, workspaceBusy, setScopeProtection]);
  useEffect(() => () => setScopeProtection?.({ dirty: false, busy: false }), [setScopeProtection]);
  const allItems = menuItems.data ?? [],
    items = allItems.filter((item) => group === 'all' || productCatalogueGroup(item) === group);
  const counts = { all: allItems.length, red: 0, blue: 0, other: 0, services: 0, ungrouped: 0 };
  for (const item of allItems) counts[productCatalogueGroup(item)]++;
  const categories = [
    ...new Map([
      ...allItems
        .filter((i) => i.categoryId && i.category)
        .map((i) => [i.categoryId!, labelName(i.category!.nameI18n)] as const),
      ...(menuCategories.data ?? []).map((c) => [c.id, labelName(c.nameI18n)] as const),
    ]).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const filtered = items
    .filter((item) =>
      `${item.sku} ${Object.values(item.baseNameI18n).join(' ')} ${Object.values(item.baseDescI18n ?? {}).join(' ')} ${item.brand ?? ''} ${item.packageSize ?? ''} ${Object.values(item.category?.nameI18n ?? {}).join(' ')} ${(item.allergenTags ?? []).join(' ')} ${(item.dietaryTags ?? []).join(' ')}`
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
    )
    .filter(
      (item) =>
        filter === 'all' ||
        (filter === 'review' && item.reviewRequired) ||
        (filter === 'cost' && item.costPriceMinor == null) ||
        (filter === 'image' && !item.imageUrl) ||
        (filter === 'draft' && !item.isActive) ||
        (filter === 'published' && item.isActive) ||
        (filter === 'stock' && !item.stockTracked) ||
        (filter === 'tracked' && item.stockTracked),
    )
    .filter(
      (item) =>
        category === 'all' ||
        (category === 'none' ? !item.categoryId : item.categoryId === category),
    )
    .filter((item) => outlet === 'all' || productAssigned(item, outlet));
  if (sort !== 'recent')
    filtered.sort((a, b) =>
      sort === 'price'
        ? (a.basePriceMinor ?? Infinity) - (b.basePriceMinor ?? Infinity) ||
          productName(a).localeCompare(productName(b))
        : sort === 'review'
          ? Number(Boolean(b.reviewRequired)) - Number(Boolean(a.reviewRequired)) ||
            productName(a).localeCompare(productName(b))
          : sort === 'sku'
            ? a.sku.localeCompare(b.sku, undefined, { numeric: true })
            : productName(a).localeCompare(productName(b)),
    );
  const limit = pageSize === 'all' ? Math.max(1, filtered.length) : Number(pageSize),
    last = Math.max(0, Math.ceil(filtered.length / limit) - 1),
    current = Math.min(page, last),
    start = current * limit,
    end = Math.min(start + limit, filtered.length),
    activeFilters = Boolean(search || filter !== 'all' || category !== 'all' || outlet !== 'all');
  const blocked = !online || menuItems.isError || mutate.isPending,
    metadataBlocked =
      blocked ||
      outlets.isPending ||
      outlets.isError ||
      menuCategories.isPending ||
      menuCategories.isError;
  const resultStatus = useRef<HTMLSpanElement>(null);
  function goToPage(next: number) {
    setPage(next);
    resultStatus.current?.focus({ preventScroll: true });
    resultStatus.current?.scrollIntoView({ block: 'start' });
  }
  function clear() {
    setSearch('');
    setFilter('all');
    setCategory('all');
    setOutlet('all');
    setPage(0);
  }
  function navigateWorkspace(nextView: 'products' | 'bulk', productId: string | null = null) {
    if (mutate.isPending || workspaceBusy) return;
    if (workspaceDirty && !window.confirm('Discard unsaved product workspace changes?')) return;
    setWorkspaceDirty(false);
    setSelectedProductId(productId);
    setView(nextView);
  }
  const selectedProduct = allItems.find((item) => item.id === selectedProductId);
  if (!menuItems.data) return <QueryNotice query={menuItems} label="Products" />;
  const Row = layout === 'table' ? 'tr' : 'li';
  const Cell = layout === 'table' ? 'td' : 'div';
  const records =
    !selectedProduct && view === 'products' && group !== 'services'
      ? filtered.slice(start, end).map((item) => {
          const name = productName(item),
            shared = item.stockBalances?.find((b) => b.locationKey === 'shared');
          return (
            <Row key={item.id}>
              <Cell>
                <div className="catalogue-product">
                  <ProductThumbnail item={item} />
                  <div>
                    <h3>{name}</h3>
                    <span className="dish-library__sku">{item.sku}</span>
                    <small>
                      {labelName(item.category?.nameI18n) || 'Uncategorised'}
                      {item.brand ? ` · ${item.brand}` : ''}
                      {item.packageSize ? ` · ${item.packageSize}` : ''}
                    </small>
                    <div className="dish-library__badges">
                      <span
                        className={`ops-badge ${item.isActive ? 'is-delivered' : 'is-pending'}`}
                      >
                        {item.isActive ? 'Published' : 'Hidden'}
                      </span>
                      {item.reviewRequired && (
                        <span className="ops-badge is-delayed">Needs review</span>
                      )}
                    </div>
                    <small>
                      {(outlets.data ?? []).filter((o) => productAssigned(item, o.id)).length}{' '}
                      assigned outlets
                      {item.basePriceMinor == null
                        ? ' · Outlet prices retained'
                        : ' · Shared product'}
                    </small>
                  </div>
                </div>
              </Cell>
              <Cell>
                <dl className="dish-library__price">
                  <div>
                    <dt>Selling price</dt>
                    <dd>
                      {item.basePriceMinor == null
                        ? 'Not set'
                        : formatMoney(item.basePriceMinor, currentProperty.baseCurrency)}
                    </dd>
                  </div>
                  <div>
                    <dt>Cost price</dt>
                    <dd>
                      {item.costPriceMinor == null
                        ? 'Not set'
                        : formatMoney(item.costPriceMinor, currentProperty.baseCurrency)}
                    </dd>
                  </div>
                </dl>
              </Cell>
              <Cell>
                <div className="dish-library__stock">
                  <Package aria-hidden="true" />
                  <strong>
                    {item.stockTracked
                      ? `${shared ? shared.onHand - shared.reserved : 0} ${item.stockUnit ?? 'unit'} available`
                      : 'Stock tracking off'}
                  </strong>
                  <small>
                    {item.stockTracked
                      ? `Shared stock · ${shared?.reserved ?? 0} reserved`
                      : 'Confirm an opening count to enable tracking'}
                  </small>
                  {!!item.stockBalances?.filter((b) => b.locationKey !== 'shared').length && (
                    <small>
                      {item.stockBalances.filter((b) => b.locationKey !== 'shared').length} separate
                      outlet balances
                    </small>
                  )}
                </div>
              </Cell>
              {(item.reviewNote || layout === 'table') && (
                <Cell>
                  {item.reviewNote ? (
                    <details className="dish-library__review">
                      <summary>Review notes</summary>
                      <p>{item.reviewNote}</p>
                    </details>
                  ) : (
                    '—'
                  )}
                </Cell>
              )}
              <Cell className="catalogue-action-cell">
                <div
                  className="management-row-actions dish-library__actions"
                  role="group"
                  aria-label={`Actions for ${name}`}
                >
                  <button
                    type="button"
                    className="ops-button is-primary"
                    disabled={metadataBlocked}
                    onClick={() => navigateWorkspace('products', item.id)}
                  >
                    Open Product Studio <ArrowUpRight aria-hidden="true" />
                  </button>
                </div>
              </Cell>
            </Row>
          );
        })
      : null;
  return (
    <div className="dish-library">
      <nav className="product-workspace-nav" aria-label="Product workspace views">
        <button
          type="button"
          className="ops-button"
          aria-pressed={view === 'products'}
          onClick={() => navigateWorkspace('products')}
        >
          <Package aria-hidden="true" /> {group === 'services' ? 'Services' : 'Products'}
        </button>
        <button
          type="button"
          className="ops-button"
          aria-pressed={view === 'bulk'}
          onClick={() => navigateWorkspace('bulk')}
        >
          <Grid2X2 aria-hidden="true" /> Bulk pricing
        </button>
        {sku.isSuccess && sku.data.some((p) => p.id === currentProperty.id) && (
          <Link
            className="ops-button"
            to="/management/catalogue/sku"
            search={{ propertyId: currentProperty.id }}
          >
            SKU &amp; Barcodes
          </Link>
        )}
        <span>
          {group === 'services'
            ? 'Guest requests and outlet pricing'
            : 'One product record for every outlet'}
        </span>
      </nav>
      <QueryNotice query={menuItems} label="Products" />
      <QueryNotice query={outlets} label="Outlets" />
      <QueryNotice query={menuCategories} label="Categories" />
      {view === 'bulk' ? (
        <BulkPricing
          items={items}
          group={group}
          onDirtyChange={setWorkspaceDirty}
          onBusyChange={setWorkspaceBusy}
          onOpenProduct={(id) => navigateWorkspace('products', id)}
        />
      ) : selectedProduct ? (
        <ProductStudio
          key={selectedProduct.id}
          item={selectedProduct}
          onBack={() => navigateWorkspace('products')}
          onDirtyChange={setWorkspaceDirty}
          onBusyChange={setWorkspaceBusy}
          renderDetails={(item) => <ProductForm item={item} studio />}
          renderStock={(item) => <ProductStock item={item} />}
          renderMedia={(item) => <ImageEditor item={item} disabled={blocked} />}
          renderTranslation={renderTranslation}
          renderThumbnail={(item) => <ProductThumbnail item={item} />}
        />
      ) : group === 'services' ? (
        <>
          <Panel
            title="Service pricing"
            description="Set a shared unit price or override it for an individual outlet. Paid requests go through guest checkout."
          >
            <ProductExport
              key={currentProperty.id}
              items={items}
              scope={catalogueGroups.services.title}
              disabled={menuItems.isError}
            />
            <div className="hotel-service-list">
              {items.map((item) => (
                <article key={item.id}>
                  <div>
                    <h3>{productName(item)}</h3>
                    <small>
                      {item.isActive ? 'Published' : 'Hidden'} ·{' '}
                      {item.outletMenuItems?.filter(
                        (o) => o.isAvailable && productAssigned(item, o.outletId),
                      ).length ?? 0}{' '}
                      outlets enabled
                    </small>
                  </div>
                  <strong>
                    {item.basePriceMinor === 0
                      ? 'Complimentary'
                      : item.basePriceMinor == null
                        ? 'Outlet pricing'
                        : formatMoney(item.basePriceMinor, currentProperty.baseCurrency) +
                          ' / ' +
                          (item.stockUnit || 'request')}
                  </strong>
                  <button
                    type="button"
                    className="ops-button"
                    disabled={metadataBlocked}
                    onClick={() => navigateWorkspace('products', item.id)}
                    aria-label={'Manage ' + productName(item)}
                  >
                    Manage <ArrowUpRight aria-hidden="true" />
                  </button>
                </article>
              ))}
              {!items.length && <p>No priced services are configured for this hotel.</p>}
            </div>
          </Panel>
          <Panel
            title="Complimentary assistance"
            description="These requests go directly to the service team."
          >
            <ul>
              <li>Housekeeping</li>
              <li>Request the bill</li>
              <li>Call a team member</li>
            </ul>
          </Panel>
        </>
      ) : (
        <>
          {selectedProductId && (
            <p className="ops-feedback is-warning">
              This product is no longer available in the selected hotel. Choose another product
              below.
            </p>
          )}
          <nav className="catalogue-group-nav" data-staff-widgets="" aria-label="Catalogue groups">
            {(Object.keys(catalogueGroups) as CatalogueGroup[]).map((key) => (
              <Link
                key={key}
                to={catalogueGroups[key].to}
                aria-current={key === group ? 'page' : undefined}
              >
                <BookOpen aria-hidden="true" />
                <span>{catalogueGroups[key].title}</span>
                <strong>{counts[key]}</strong>
                <small>products</small>
              </Link>
            ))}
          </nav>
          <div className="catalogue-summary" data-staff-widgets="" aria-label="Catalogue summary">
            <span>
              <Package aria-hidden="true" />
              <strong>{items.length}</strong> products<small>In this catalogue group</small>
            </span>
            <span>
              <CircleAlert aria-hidden="true" />
              <strong>{items.filter((i) => i.reviewRequired).length}</strong> need review
              <small>Check before publishing</small>
            </span>
            <span>
              <Coins aria-hidden="true" />
              <strong>{items.filter((i) => i.costPriceMinor == null).length}</strong> missing cost
              prices<small>Complete your cost records</small>
            </span>
            <span>
              <ImageOff aria-hidden="true" />
              <strong>{items.filter((i) => !i.imageUrl).length}</strong> missing images
              <small>Add a product photo</small>
            </span>
          </div>
          <Panel
            title={group === 'all' ? 'Product catalogue' : catalogueGroups[group].title}
            description="Open a product to manage its details, outlet assignments, prices and stock from one workspace."
            actions={
              <Drawer modern title="Create product" disabled={metadataBlocked}>
                <div className="dish-editor">
                  <ProductForm initialGroup={group} />
                </div>
              </Drawer>
            }
          >
            <div className="dish-library__toolbar">
              <SearchField
                value={search}
                label="Search products"
                onChange={(value) => {
                  setSearch(value);
                  setPage(0);
                }}
              />
              <label>
                Show
                <select
                  aria-label="Filter products"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="all">All products</option>
                  <option value="review">Needs review</option>
                  <option value="cost">Missing cost price</option>
                  <option value="image">Missing image</option>
                  <option value="stock">Stock tracking off</option>
                  <option value="tracked">Stock tracked</option>
                  <option value="draft">Hidden products</option>
                  <option value="published">Published products</option>
                </select>
              </label>
              <label>
                Category
                <select
                  aria-label="Category filter"
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="all">All categories</option>
                  <option value="none">Uncategorised</option>
                  {categories.map(([id, name]) => (
                    <option value={id} key={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Outlet
                <select
                  aria-label="Assigned outlet filter"
                  value={outlet}
                  onChange={(e) => {
                    setOutlet(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="all">All outlet scopes</option>
                  {outlets.data?.map((o) => (
                    <option key={o.id} value={o.id}>
                      {labelName(o.nameI18n)}
                      {o.status === 'inactive' ? ' (inactive)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Sort by
                <select
                  aria-label="Sort products"
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="recent">Recently added</option>
                  <option value="name">Name A–Z</option>
                  <option value="sku">SKU</option>
                  <option value="price">Selling price: low to high</option>
                  <option value="review">Needs review first</option>
                </select>
              </label>
            </div>
            <ProductExport
              key={[currentProperty.id, group, category, filter, outlet, search, sort].join('|')}
              items={filtered}
              scope={[
                catalogueGroups[group].title,
                outlet !== 'all' && labelName(outlets.data?.find((o) => o.id === outlet)?.nameI18n),
              ]
                .filter(Boolean)
                .join(' · ')}
              outletId={outlet === 'all' ? undefined : outlet}
              disabled={menuItems.isError}
            />
            <div className="dish-library__results">
              <span role="status" ref={resultStatus} tabIndex={-1}>
                {filtered.length
                  ? `Showing ${start + 1}–${end} of ${filtered.length} products`
                  : '0 products'}
                {activeFilters && ` · ${filtered.length} of ${items.length} match filters`}
                {group !== 'all' ? ` in ${catalogueGroups[group].title}` : ''}
              </span>
              {activeFilters && (
                <button type="button" className="ops-button" onClick={clear}>
                  <SlidersHorizontal aria-hidden="true" /> Clear filters
                </button>
              )}
              <div role="group" aria-label="Product layout" className="catalogue-layout-switch">
                {(['grid', 'table'] as const).map((next) => (
                  <button
                    type="button"
                    className="ops-button"
                    key={next}
                    aria-pressed={layout === next}
                    onClick={() => {
                      setLayout(next);
                      try {
                        localStorage.setItem('hotelqr.staff.catalogue.layout', next);
                      } catch {
                        /* Current visit only. */
                      }
                    }}
                  >
                    {next === 'grid' ? (
                      <Grid2X2 aria-hidden="true" />
                    ) : (
                      <Table2 aria-hidden="true" />
                    )}
                    {next === 'grid' ? 'Grid' : 'Table'}
                  </button>
                ))}
              </div>
              <label className="catalogue-page-size">
                Items per page
                <select
                  value={pageSize}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPageSize(value);
                    setPage(0);
                    try {
                      localStorage.setItem(pageSizeKey, value);
                    } catch {
                      // Keep the selection for this visit.
                    }
                  }}
                >
                  {pageSizeOptions.map((size) => (
                    <option key={size} value={size}>
                      {size === 'all' ? 'All' : size}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {layout === 'table' ? (
              <div
                className="catalogue-table-scroll"
                role="region"
                aria-label="Product table"
                tabIndex={0}
              >
                <table className="catalogue-table">
                  <thead>
                    <tr>
                      {['Product', 'Pricing', 'Stock', 'Review notes', 'Actions'].map((label) => (
                        <th key={label} scope="col">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>{records}</tbody>
                </table>
              </div>
            ) : (
              <ul className="catalogue-records dish-library__records" aria-label="Product records">
                {records}
              </ul>
            )}
            {!filtered.length && (
              <div className="ops-empty">
                <SearchIcon aria-hidden="true" />
                <h3>{items.length ? 'No matching products' : 'This catalogue group is empty'}</h3>
                <p>
                  {items.length
                    ? 'Try another search or clear the filters.'
                    : 'Products will appear here once added to this hotel’s catalogue.'}
                </p>
                {activeFilters && (
                  <button className="ops-button" onClick={clear}>
                    Clear filters
                  </button>
                )}
              </div>
            )}
            {last > 0 && (
              <div className="management-pagination dish-library__pagination">
                <span>
                  {filtered.length} products · Page {current + 1} of {last + 1}
                </span>
                <button
                  type="button"
                  className="ops-button"
                  disabled={!current}
                  onClick={() => goToPage(current - 1)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="ops-button"
                  disabled={current === last}
                  onClick={() => goToPage(current + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </Panel>
          <p className="dish-library__footnote">
            <CheckCheck aria-hidden="true" /> Shared changes apply to assigned outlets. Products
            marked for review stay hidden until their details are confirmed.
          </p>
        </>
      )}
    </div>
  );
}

export function ProductForm({
  item: initialItem,
  studio = false,
  initialGroup = 'all',
}: {
  item?: MenuItem;
  studio?: boolean;
  initialGroup?: CatalogueGroup;
}) {
  // A refresh must not silently advance the revision of an open editor.
  const [item] = useState(initialItem);
  const { propertyId, currentProperty, outlets, menuCategories, mutate } = useWorkspace();
  const [managed, setManaged] = useState(item?.catalogManaged ?? true),
    [review, setReview] = useState(item?.reviewRequired ?? false),
    [error, setError] = useState('');
  const online = useOnline();
  return (
    <form
      className="catalog-form dish-product-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (mutate.isPending || !online) return;
        setError('');
        const form = new FormData(event.currentTarget);
        try {
          const allergens =
            currentProperty.allergensEnabled === false
              ? (item?.allergenTags ?? [])
              : (form.getAll('allergens') as string[]);
          if (
            currentProperty.allergensEnabled !== false &&
            allergens.some(
              (tag) =>
                !currentProperty.allergenTags.includes(
                  tag as (typeof currentProperty.allergenTags)[number],
                ),
            )
          )
            throw new Error(
              'Review the saved allergens outside the hotel’s current policy before saving.',
            );
          const categoryId = form.get('categoryId') || null;
          const payload = {
            ...(item
              ? { expectedRevision: item.revision ?? 0 }
              : { propertyId, catalogueGroup: form.get('catalogueGroup') || undefined }),
            sku: String(form.get('sku')).trim(),
            baseNameI18n: { ...item?.baseNameI18n, en: String(form.get('name')).trim() },
            baseDescI18n: {
              ...item?.baseDescI18n,
              en: String(form.get('description') ?? '').trim(),
            },
            ...(!item || categoryId !== (item.categoryId ?? null) ? { categoryId } : {}),
            brand: String(form.get('brand') ?? '').trim() || null,
            packageSize: String(form.get('packageSize') ?? '').trim() || null,
            alcoholic: form.get('alcoholic') === '' ? null : form.get('alcoholic') === 'true',
            costPriceMinor: amount(form.get('cost'), 'Cost price', true),
            ...(!studio ? { catalogManaged: managed } : {}),
            ...(managed && !studio
              ? {
                  basePriceMinor: amount(form.get('price'), 'Selling price'),
                  catalogOutletId: form.get('outletId') || null,
                }
              : {}),
            stockTracked: form.get('trackStock') === 'on',
            kitchenStation: form.get('station'),
            stockUnit: String(form.get('unit') ?? '').trim(),
            reviewRequired: review,
            reviewNote: String(form.get('reviewNote') ?? '').trim() || null,
            isActive: !review && form.get('published') === 'on',
            ...(currentProperty.allergensEnabled !== false
              ? { allergenTags: allergens }
              : item
                ? {}
                : { allergenTags: [] }),
            dietaryTags: form.getAll('dietary'),
          };
          const checked = item
            ? UpdateMenuItemSchema.safeParse(payload)
            : CreateMenuItemSchema.safeParse(payload);
          if (!checked.success)
            throw new Error(
              'Check the product name, SKU, tags, stock unit and category. All required fields must contain a supported value.',
            );
          mutate.mutate({
            path: item ? `/api/v1/admin/menu-items/${item.id}` : '/api/v1/admin/menu-items',
            method: item ? 'PUT' : 'POST',
            body: checked.data,
          });
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : 'Check the product details.');
        }
      }}
    >
      <p className="dish-editor__intro">
        {item
          ? 'Update this shared product. Existing translations and imported menu membership are preserved.'
          : 'Create a shared product, then add its photo, opening stock and reviewed translations.'}
      </p>
      <fieldset className="dish-editor__section">
        <legend>Product details</legend>
        {!item && (
          <label>
            Product group
            <select name="catalogueGroup" defaultValue={initialGroup === 'all' ? '' : initialGroup}>
              <option value="">Unassigned</option>
              {(['red', 'blue', 'other'] as const).map((key) => (
                <option key={key} value={key}>
                  {catalogueGroups[key].title}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="catalog-form">
          <label>
            SKU
            <input name="sku" defaultValue={item?.sku ?? ''} maxLength={80} required />
          </label>
          <label>
            Product name
            <input
              name="name"
              defaultValue={item?.baseNameI18n.en ?? ''}
              maxLength={200}
              required
            />
          </label>
          <label>
            Category
            <select aria-label="Category" name="categoryId" defaultValue={item?.categoryId ?? ''}>
              <option value="">Uncategorised</option>
              {menuCategories.data
                ?.filter((c) => c.isActive || c.id === item?.categoryId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {labelName(c.nameI18n)}
                    {!c.isActive ? ' (inactive)' : ''}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Brand
            <input name="brand" defaultValue={item?.brand ?? ''} maxLength={120} />
          </label>
          <label>
            Pack or serving size
            <input
              name="packageSize"
              defaultValue={item?.packageSize ?? ''}
              placeholder="For example, 330 ml can or 25 ml shot"
              maxLength={120}
            />
          </label>
          <label>
            Alcohol classification
            <select
              name="alcoholic"
              defaultValue={item?.alcoholic == null ? '' : String(item.alcoholic)}
            >
              <option value="">Unknown / not applicable</option>
              <option value="true">Alcoholic</option>
              <option value="false">Non-alcoholic</option>
            </select>
          </label>
          <label>
            Preparation station
            <select
              aria-label="Preparation station"
              name="station"
              defaultValue={item?.kitchenStation ?? 'general'}
            >
              {['general', 'hot', 'cold', 'bar', 'pastry'].map((station) => (
                <option key={station} value={station}>
                  {station}
                </option>
              ))}
            </select>
          </label>
          <label className="span-2">
            Description
            <textarea
              name="description"
              defaultValue={item?.baseDescI18n.en ?? ''}
              maxLength={4000}
              rows={3}
            />
          </label>
        </div>
      </fieldset>
      <fieldset className="dish-editor__section">
        <legend>Pricing & outlet scope</legend>
        <div className="catalog-form">
          <label>
            Cost price ({currentProperty.baseCurrency})
            <input
              name="cost"
              type="text"
              inputMode="decimal"
              defaultValue={
                item?.costPriceMinor == null ? '' : (item.costPriceMinor / 100).toFixed(2)
              }
              placeholder="Not set"
            />
          </label>
          {!studio && (
            <label className="check-row span-2">
              <input
                type="checkbox"
                checked={managed}
                onChange={(e) => setManaged(e.target.checked)}
              />{' '}
              Manage this product from the shared catalogue
            </label>
          )}
          {!studio &&
            (managed ? (
              <>
                <label>
                  Default selling price ({currentProperty.baseCurrency})
                  <input
                    name="price"
                    inputMode="decimal"
                    defaultValue={
                      item?.basePriceMinor == null ? '' : (item.basePriceMinor / 100).toFixed(2)
                    }
                    required
                  />
                </label>
                <label>
                  Available to
                  <select
                    aria-label="Available to"
                    name="outletId"
                    defaultValue={item?.catalogOutletId ?? ''}
                  >
                    <option value="">All outlets</option>
                    {outlets.data
                      ?.filter((o) => o.status === 'active' || o.id === item?.catalogOutletId)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {labelName(o.nameI18n) || o.id} only
                          {o.status !== 'active' ? ' (inactive)' : ''}
                        </option>
                      ))}
                  </select>
                </label>
              </>
            ) : (
              <p className="span-2 dish-editor__help">
                Selling prices and availability are managed in each outlet menu.
              </p>
            ))}
          {studio && (
            <p className="span-2 dish-editor__help">
              Manage selling prices and outlet assignments in the Outlets & prices tab. Existing
              outlet prices and service settings are preserved when saving these details.
            </p>
          )}
        </div>
      </fieldset>
      <fieldset className="dish-editor__section">
        <legend>Stock defaults</legend>
        <div className="catalog-form">
          <label className="check-row span-2">
            <input type="checkbox" name="trackStock" defaultChecked={item?.stockTracked ?? false} />{' '}
            Track stock quantities (enable with a confirmed opening count)
          </label>
          <label>
            Stock unit
            <input name="unit" defaultValue={item?.stockUnit ?? 'unit'} maxLength={40} required />
          </label>
          <p className="span-2 dish-editor__help">
            Use the Stock panel to receive or adjust quantities. Enabling tracking here starts an
            empty balance if none exists.
          </p>
        </div>
      </fieldset>
      <fieldset className="dish-editor__section">
        <legend>Review and publication</legend>
        <div className="catalog-form">
          <label className="check-row span-2">
            <input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} />{' '}
            Needs review
          </label>
          <label className="span-2">
            Review notes
            <textarea
              name="reviewNote"
              defaultValue={item?.reviewNote ?? ''}
              maxLength={2000}
              rows={2}
            />
          </label>
          <label className="check-row span-2">
            <input
              name="published"
              type="checkbox"
              defaultChecked={item?.isActive ?? false}
              disabled={review}
            />{' '}
            Published to assigned outlets
          </label>
          <p className="span-2 dish-editor__help">
            Keep uncertain entries hidden until their product details have been checked.
          </p>
        </div>
      </fieldset>
      <fieldset className="dish-editor__section">
        <legend>Dietary tags</legend>
        <div className="dish-editor__checks">
          {[...new Set([...DietaryTagSchema.options, ...(item?.dietaryTags ?? [])])].map((tag) => (
            <label className="check-row" key={tag}>
              <input
                type="checkbox"
                name="dietary"
                value={tag}
                defaultChecked={item?.dietaryTags.includes(tag)}
              />
              {tag.replaceAll('_', ' ')}
            </label>
          ))}
        </div>
      </fieldset>
      {currentProperty.allergensEnabled !== false && (
        <fieldset className="dish-editor__section">
          <legend>Confirmed allergens</legend>
          <p className="dish-editor__help">
            Only select verified allergens. An empty selection does not mean allergen-free.
          </p>
          {!!item?.allergenTags.some(
            (tag) =>
              !currentProperty.allergenTags.includes(
                tag as (typeof currentProperty.allergenTags)[number],
              ),
          ) && (
            <p className="ops-feedback is-warning">
              This product has saved allergens outside the hotel’s current policy. Review these
              selections before saving.
            </p>
          )}
          <div className="dish-editor__checks">
            {[...new Set([...currentProperty.allergenTags, ...(item?.allergenTags ?? [])])].map(
              (tag) => (
                <label className="check-row" key={tag}>
                  <input
                    type="checkbox"
                    name="allergens"
                    value={tag}
                    defaultChecked={item?.allergenTags.includes(tag)}
                  />
                  {tag.replaceAll('_', ' ')}
                </label>
              ),
            )}
          </div>
        </fieldset>
      )}
      {error && (
        <p className="ops-feedback is-error" role="alert">
          {error}
        </p>
      )}
      <div className="dish-editor__save">
        <p>Changes apply to this product’s assigned outlets.</p>
        <button type="submit" disabled={mutate.isPending || !online}>
          Save product
        </button>
      </div>
    </form>
  );
}

function ProductStock({ item }: { item: MenuItem }) {
  const { outlets, mutate } = useWorkspace(),
    online = useOnline();
  const stock = useQuery({
    queryKey: ['product-stock', item.id],
    queryFn: ({ signal }) =>
      api<StockBalance[]>(`/api/v1/admin/menu-items/${item.id}/stock`, { signal }),
  });
  const [location, setLocation] = useState('shared'),
    [error, setError] = useState('');
  const request = useRef<{ fingerprint: string; key: string; revision: number } | null>(null),
    formRef = useRef<HTMLFormElement>(null);
  const balance = stock.data?.find((entry) => entry.locationKey === location);
  function clearMovement() {
    const form = formRef.current;
    for (const field of ['quantity', 'reason']) {
      const input = form?.elements.namedItem(field) as HTMLInputElement | null;
      if (input) input.value = '';
    }
    const kind = form?.elements.namedItem('kind') as HTMLSelectElement | null;
    if (kind) kind.value = 'receipt';
  }

  const name = (key: string) =>
    key === 'shared'
      ? 'Shared stock'
      : labelName(outlets.data?.find((o) => o.id === key)?.nameI18n) || key;
  return (
    <div>
      <p className="dish-editor__intro">
        Available stock is on hand minus reserved. Delivery deducts reserved stock; cancellations
        release it. Financial refunds do not automatically return products to stock.
      </p>
      <QueryNotice query={stock} label="Stock balances" />
      <div className="catalogue-stock-balances" data-staff-widgets="">
        {stock.data?.map((entry) => (
          <div key={entry.id}>
            <strong>{name(entry.locationKey)}</strong>
            <dl>
              <div>
                <dt>On hand</dt>
                <dd>{entry.onHand}</dd>
              </div>
              <div>
                <dt>Reserved</dt>
                <dd>{entry.reserved}</dd>
              </div>
              <div>
                <dt>Available</dt>
                <dd>{entry.onHand - entry.reserved}</dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
      {stock.isSuccess && !stock.data.length && (
        <p className="dish-editor__help">
          No stock balances yet. Record a confirmed opening count to start tracking.
        </p>
      )}
      <form
        ref={formRef}
        className="catalog-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!stock.isSuccess || stock.isError || !online || mutate.isPending) return;
          setError('');
          const form = new FormData(event.currentTarget);
          try {
            const values = {
              locationKey: location,
              kind: form.get('kind'),
              quantity: Number(form.get('quantity')),
              reason: String(form.get('reason') ?? '').trim(),
            };
            if (
              !Number.isInteger(values.quantity) ||
              !values.quantity ||
              Math.abs(values.quantity) > 1000000
            )
              throw new Error('Enter a non-zero whole quantity between −1,000,000 and 1,000,000.');
            if (values.kind !== 'adjustment' && values.quantity < 0)
              throw new Error('Receipts and returns must add a positive quantity.');
            const fingerprint = JSON.stringify(values);
            if (!request.current || request.current.fingerprint !== fingerprint)
              request.current = {
                fingerprint,
                key: crypto.randomUUID(),
                revision: balance?.revision ?? 0,
              };
            const body = StockAdjustmentSchema.safeParse({
              ...values,
              expectedRevision: request.current.revision,
              idempotencyKey: request.current.key,
            });
            if (!body.success)
              throw new Error('Choose a stock action and enter a reason of 3–500 characters.');
            mutate.mutate(
              { path: `/api/v1/admin/menu-items/${item.id}/stock-adjustments`, body: body.data },
              {
                onSuccess: () => {
                  request.current = null;
                  clearMovement();
                  setError('');
                },
              },
            );
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Check the stock movement.');
          }
        }}
      >
        <label>
          Stock location
          <select
            value={location}
            onChange={(e) => {
              if (
                formRef.current &&
                (formRef.current.elements.namedItem('quantity') as HTMLInputElement)?.value &&
                !window.confirm('Discard the unfinished stock movement?')
              )
                return;
              setLocation(e.target.value);
              request.current = null;
              clearMovement();
              setError('');
            }}
          >
            <option value="shared">Shared stock</option>
            {item.outletMenuItems
              ?.filter((b) => b.stockMode === 'outlet')
              .map((b) => (
                <option key={b.outletId} value={b.outletId}>
                  {name(b.outletId)}
                </option>
              ))}
          </select>
        </label>
        <label>
          Stock action
          <select aria-label="Stock action" name="kind">
            <option value="receipt">Receive stock / opening balance</option>
            <option value="adjustment">Adjust stock (+ or −)</option>
            <option value="return">Return to stock</option>
          </select>
        </label>
        <label>
          Quantity ({item.stockUnit ?? 'unit'})
          <input name="quantity" type="number" step="1" min="-1000000" max="1000000" required />
        </label>
        <label>
          Reason
          <ReasonField
            category="stock"
            name="reason"
            minLength={3}
            maxLength={500}
            required
            placeholder="For example, opening count or supplier delivery"
          />
        </label>
        <p className="span-2 dish-editor__help">
          The first receipt enables tracking. Outlet stock overrides use independent balances. If a
          movement fails, retry the same values; refresh stock if you need to check the latest
          balance.
        </p>
        {error && (
          <p className="span-2 ops-feedback is-error" role="alert">
            {error}
          </p>
        )}
        <button disabled={mutate.isPending || !stock.isSuccess || stock.isError || !online}>
          Save stock movement
        </button>
        <button
          type="button"
          className="secondary"
          disabled={mutate.isPending || !online}
          onClick={async () => {
            const latest = await stock.refetch();
            if (!latest.isError && request.current) {
              request.current.revision =
                latest.data?.find((entry) => entry.locationKey === location)?.revision ?? 0;
            }
          }}
        >
          Refresh stock
        </button>
      </form>
      {stock.data && (
        <StoreOperations
          id={item.id}
          balances={stock.data}
          locations={[
            { key: 'shared', name: 'Shared stock' },
            ...(item.outletMenuItems ?? [])
              .filter((b) => b.stockMode === 'outlet')
              .map((b) => ({ key: b.outletId, name: name(b.outletId) })),
          ]}
          onSave={() => stock.refetch()}
        />
      )}
      {!!balance?.movements?.length && (
        <div className="catalogue-history">
          <h3>Recent movements</h3>
          <ul>
            {balance.movements.map((entry) => (
              <li key={entry.id}>
                <strong>
                  {entry.kind} {entry.quantity > 0 ? '+' : ''}
                  {entry.quantity}
                </strong>
                <span>
                  {entry.reason} · {new Date(entry.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!balance?.reservations?.length && (
        <div className="catalogue-history">
          <h3>Open reservations</h3>
          <ul>
            {balance.reservations.map((entry, index) => (
              <li key={`${entry.orderId}:${index}`}>
                <span>
                  {entry.quantity} reserved · Order {entry.orderId} ·{' '}
                  {new Date(entry.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

async function imageBase64(file: File) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 20 * 1024 * 1024
  )
    throw new Error('Choose a JPEG, PNG or WebP smaller than 20 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing is unavailable in this browser.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('Could not read image.'))),
        'image/webp',
        0.88,
      ),
    );
    if (blob.size > 700000)
      throw new Error('Choose a smaller or simpler image. The resized image must be under 700 KB.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  } finally {
    bitmap.close();
  }
}
function ProductImageForm({
  item,
  onBusyChange,
}: {
  item: MenuItem;
  onBusyChange: (busy: boolean) => void;
}) {
  const { mutate } = useWorkspace(),
    online = useOnline();
  const [baseline] = useState(item),
    [file, setFile] = useState<File | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [sourceUrl, setSourceUrl] = useState('');
  const original = [
    ...(item.imageUrl ? [{ url: item.imageUrl, alt: item.imageAlt ?? '' }] : []),
    ...(item.galleryPhotos ?? []).map(({ url, alt }) => ({ url, alt })),
  ];
  const [photos, setPhotos] = useState(original),
    [fit, setFit] = useState(item.imageFit ?? ''),
    [target, setTarget] = useState(original.length < 5 ? 'append' : original[0].url);
  const dirty =
    JSON.stringify(original) !== JSON.stringify(photos) || fit !== (item.imageFit ?? '');
  function movePhoto(index: number, to: number) {
    const next = [...photos];
    next.splice(to, 0, ...next.splice(index, 1));
    setPhotos(next);
  }
  async function saveGallery() {
    if (processing.current || !online) return;
    processing.current = true;
    setBusy(true);
    onBusyChange(true);
    setError('');
    try {
      await mutate.mutateAsync({
        path: `/api/v1/admin/menu-items/${item.id}/gallery`,
        method: 'PUT',
        body: {
          expectedRevision: baseline.revision ?? 0,
          imageFit: fit || null,
          photos,
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save gallery.');
    } finally {
      processing.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }
  const processing = useRef(false);
  const preview = useRasterPreview(file);
  return (
    <form
      className="catalog-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (dirty || !file || processing.current || mutate.isPending || !online) return;
        processing.current = true;
        setBusy(true);
        onBusyChange(true);
        setError('');
        try {
          const source = sourceUrl.trim();
          if (source && !safeHttpUrl(source))
            throw new Error('Use a complete HTTP or HTTPS image source page.');
          const data = await imageBase64(file),
            body = ProductImageUploadSchema.safeParse({
              data,
              append: target === 'append',
              replaceUrl: target === 'append' ? undefined : target,
              sourceUrl: source || null,
              expectedRevision: baseline.revision ?? 0,
            });
          if (!body.success) throw new Error('Check the image file and source page.');
          await mutate.mutateAsync({
            path: `/api/v1/admin/menu-items/${item.id}/image`,
            body: body.data,
          });
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : 'Unable to process image.');
        } finally {
          processing.current = false;
          setBusy(false);
          onBusyChange(false);
        }
      }}
    >
      <fieldset
        className="shared-photo-editor span-2"
        disabled={busy || mutate.isPending || !online}
      >
        <legend>Product gallery · {photos.length}/5</legend>
        {photos.map((photo, index) => (
          <div className="shared-photo-row" key={photo.url}>
            <img src={productImageUrl(photo.url)} alt={photo.alt || productName(item)} />
            <label>
              {index === 0 ? 'Cover photo' : 'Photo ' + (index + 1)} · Alt text
              <input
                maxLength={200}
                value={photo.alt}
                onChange={(event) =>
                  setPhotos(
                    photos.map((p, i) => (index === i ? { ...p, alt: event.target.value } : p)),
                  )
                }
              />
            </label>
            <div className="shared-photo-tools">
              {index > 0 && (
                <button type="button" onClick={() => movePhoto(index, 0)}>
                  Set as cover
                </button>
              )}
              {index > 1 && (
                <button type="button" onClick={() => movePhoto(index, index - 1)}>
                  Move earlier
                </button>
              )}
              {index < photos.length - 1 && (
                <button type="button" onClick={() => movePhoto(index, index + 1)}>
                  Move later
                </button>
              )}
              <button
                type="button"
                onClick={() => setPhotos(photos.filter((p) => p.url !== photo.url))}
              >
                Remove photo
              </button>
            </div>
          </div>
        ))}
        <label>
          Photo framing
          <select value={fit} onChange={(e) => setFit(e.target.value)}>
            <option value="">Use the menu design setting</option>
            <option value="contain">Show whole product</option>
            <option value="cover">Fill frame</option>
          </select>
        </label>
        {dirty && (
          <div className="shared-photo-tools">
            <button type="button" onClick={() => void saveGallery()}>
              Save gallery changes
            </button>
            <button
              type="button"
              onClick={() => {
                setPhotos(original);
                setFit(item.imageFit ?? '');
              }}
            >
              Discard edits
            </button>
          </div>
        )}
      </fieldset>
      <label className="span-2">
        Upload destination
        <select
          value={target}
          disabled={dirty || busy}
          onChange={(e) => {
            setTarget(e.target.value);
            setSourceUrl('');
          }}
        >
          {original.length < 5 && <option value="append">Add a photo</option>}
          {original.map((p, i) => (
            <option key={p.url} value={p.url}>
              {i === 0 ? 'Replace cover photo' : 'Replace photo ' + (i + 1)}
            </option>
          ))}
        </select>
      </label>
      {preview && (
        <img
          className="catalogue-image-preview span-2"
          src={preview}
          alt={`Preview of ${productName(item)}`}
        />
      )}
      <p className="span-2 dish-editor__intro">
        Choose the exact product and pack variant. Images are resized and stored by HotelQR;
        replacements update every assigned outlet.
      </p>
      <p className="span-2">
        <a
          href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(productName(item))}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Find a product image
        </a>
        {safeHttpUrl(item.imageSourceUrl) && (
          <>
            {' '}
            ·{' '}
            <a href={safeHttpUrl(item.imageSourceUrl)} target="_blank" rel="noopener noreferrer">
              View current image source
            </a>
          </>
        )}
      </p>
      <label className="span-2">
        Product image
        <input
          name="image"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          required
          onChange={(event) => {
            const next = event.target.files?.[0] ?? null;
            if (
              next &&
              (!['image/jpeg', 'image/png', 'image/webp'].includes(next.type) ||
                next.size > 20 * 1024 * 1024)
            ) {
              setFile(null);
              setError('Choose a JPEG, PNG or WebP smaller than 20 MB.');
              return;
            }
            setFile(next);
            setSourceUrl('');
            setError('');
          }}
        />
      </label>
      <p className="span-2 dish-editor__help">
        JPEG, PNG or WebP · up to 20 MB. The saved image is resized to a maximum edge of 1,200
        pixels.
      </p>
      <label className="span-2">
        Image source page (optional)
        <input
          name="sourceUrl"
          type="url"
          value={sourceUrl}
          onChange={(e) => setSourceUrl(e.target.value)}
          maxLength={2000}
        />
      </label>
      {file && (
        <p className="span-2 dish-editor__help">
          Selected: {file.name}. Save to upload this photo.
        </p>
      )}
      {error && (
        <p className="span-2 ops-feedback is-error" role="alert">
          {error}
        </p>
      )}
      {busy && (
        <p className="span-2" role="status">
          Preparing and saving image…
        </p>
      )}
      <button disabled={dirty || busy || mutate.isPending || !file || !online}>
        {busy ? 'Preparing image…' : 'Save image'}
      </button>
    </form>
  );
}
