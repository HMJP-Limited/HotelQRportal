import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  DietaryTagSchema,
  CreateMenuItemSchema,
  UpdateMenuItemSchema,
  StockAdjustmentSchema,
  ProductOutletSettingsSchema,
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
} from 'lucide-react';
import { api } from '../../lib/api.js';
import { useWorkspace } from './context.js';
import { Drawer, ConfirmButton, formatMoney } from './ui.js';
import { Panel, QueryNotice, SearchField, useOnline } from '../operations/ui.js';
import type { MenuItem, StockBalance } from './types.js';
import { catalogueGroups, productCatalogueGroup, type CatalogueGroup } from './catalogue-groups.js';
import './catalogue.css';

function safeHttpUrl(value?: string | null) {
  try {
    const url = new URL(value ?? '');
    return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
function productImageUrl(value?: string | null) {
  if (value?.startsWith('/api/v1/catalog/images/')) return value;
  if (/^data:image\/(png|jpeg|webp);base64,/i.test(value ?? '')) return value!;
  const url = safeHttpUrl(value);
  return url
    ? new URL(url).pathname.startsWith('/api/v1/catalog/images/')
      ? new URL(url).pathname
      : url
    : undefined;
}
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
      trigger={item.imageUrl ? 'Replace image' : 'Add image'}
      disabled={disabled}
      busy={busy}
    >
      <div className="dish-editor">
        <ProductImageForm item={item} onBusyChange={setBusy} />
      </div>
    </Drawer>
  );
}
export function ProductCatalogue({
  renderTranslation,
  group = 'all',
}: {
  renderTranslation: (item: MenuItem) => ReactNode;
  group?: CatalogueGroup;
}) {
  const { menuItems, outlets, menuCategories, currentProperty, mutate } = useWorkspace(),
    online = useOnline();
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState('all'),
    [category, setCategory] = useState('all'),
    [outlet, setOutlet] = useState('all'),
    [sort, setSort] = useState('recent'),
    [page, setPage] = useState(0);
  const allItems = menuItems.data ?? [],
    items = allItems.filter((item) => group === 'all' || productCatalogueGroup(item) === group);
  const counts = { all: allItems.length, red: 0, blue: 0, other: 0 };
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
    .filter(
      (item) =>
        outlet === 'all' ||
        (item.catalogManaged
          ? !item.catalogOutletId || item.catalogOutletId === outlet
          : item.outletMenuItems?.some((binding) => binding.outletId === outlet)),
    );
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
  const last = Math.max(0, Math.ceil(filtered.length / 20) - 1),
    current = Math.min(page, last),
    activeFilters = Boolean(search || filter !== 'all' || category !== 'all' || outlet !== 'all');
  const blocked = !online || menuItems.isError || mutate.isPending,
    metadataBlocked =
      blocked ||
      outlets.isPending ||
      outlets.isError ||
      menuCategories.isPending ||
      menuCategories.isError;
  function clear() {
    setSearch('');
    setFilter('all');
    setCategory('all');
    setOutlet('all');
    setPage(0);
  }
  if (!menuItems.data) return <QueryNotice query={menuItems} label="Products" />;
  return (
    <div className="dish-library">
      <QueryNotice query={menuItems} label="Products" />
      <QueryNotice query={outlets} label="Outlets" />
      <QueryNotice query={menuCategories} label="Categories" />
      <nav className="catalogue-group-nav" aria-label="Catalogue groups">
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
      <div className="catalogue-summary" aria-label="Catalogue summary">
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
        title={group === 'all' ? 'Product catalogue' : `${catalogueGroups[group].title} products`}
        description="The shared dish and product library. Update details once, then manage outlet-specific prices and stock separately."
        actions={
          (group === 'all' || group === 'other') && (
            <Drawer modern title="Create product" disabled={metadataBlocked}>
              <div className="dish-editor">
                <ProductForm />
              </div>
            </Drawer>
          )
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
        <div className="dish-library__results">
          <span role="status">
            {filtered.length} of {items.length} products
            {group !== 'all' ? ` in ${catalogueGroups[group].title}` : ''}
          </span>
          {activeFilters && (
            <button type="button" className="ops-button" onClick={clear}>
              <SlidersHorizontal aria-hidden="true" /> Clear filters
            </button>
          )}
        </div>
        <ul className="catalogue-records dish-library__records" aria-label="Product records">
          {filtered.slice(current * 20, current * 20 + 20).map((item) => {
            const name = productName(item),
              shared = item.stockBalances?.find((b) => b.locationKey === 'shared');
            return (
              <li key={item.id}>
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
                      {item.catalogManaged
                        ? item.catalogOutletId
                          ? labelName(
                              outlets.data?.find((o) => o.id === item.catalogOutletId)?.nameI18n,
                            ) || 'Assigned outlet'
                          : 'Shared across all outlets'
                        : 'Outlet menus managed separately'}
                    </small>
                  </div>
                </div>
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
                {item.reviewNote && (
                  <details className="dish-library__review">
                    <summary>Review notes</summary>
                    <p>{item.reviewNote}</p>
                  </details>
                )}
                <div
                  className="management-row-actions dish-library__actions"
                  role="group"
                  aria-label={`Actions for ${name}`}
                >
                  <Drawer
                    modern
                    title={`Edit ${name}`}
                    trigger="Edit product"
                    disabled={metadataBlocked}
                  >
                    <div className="dish-editor">
                      <ProductForm item={item} />
                    </div>
                  </Drawer>
                  <ImageEditor item={item} disabled={blocked} />
                  <Drawer
                    modern
                    title={`Stock: ${name}`}
                    trigger="Stock"
                    closeOnSave={false}
                    disabled={blocked || outlets.isError || outlets.isPending}
                  >
                    <div className="dish-editor">
                      <ProductStock item={item} />
                    </div>
                  </Drawer>
                  {item.catalogManaged && (
                    <Drawer
                      modern
                      title={`Outlet overrides: ${name}`}
                      trigger="Outlet overrides"
                      closeOnSave={false}
                      disabled={blocked || outlets.isError || outlets.isPending}
                    >
                      <div className="dish-editor">
                        <OutletOverrides item={item} />
                      </div>
                    </Drawer>
                  )}
                  <Drawer
                    modern
                    title={`Translations: ${name}`}
                    trigger="Translations"
                    disabled={blocked}
                  >
                    <div className="dish-editor">{renderTranslation(item)}</div>
                  </Drawer>
                </div>
              </li>
            );
          })}
        </ul>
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
        <div className="management-pagination dish-library__pagination">
          <span>
            {filtered.length} products · Page {current + 1} of {last + 1}
          </span>
          <button
            type="button"
            className="ops-button"
            disabled={!current}
            onClick={() => setPage(current - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="ops-button"
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            Next
          </button>
        </div>
      </Panel>
      <p className="dish-library__footnote">
        <CheckCheck aria-hidden="true" /> Shared changes apply to assigned outlets. Products marked
        for review stay hidden until their details are confirmed.
      </p>
    </div>
  );
}

function ProductForm({ item: initialItem }: { item?: MenuItem }) {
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
          const allergens = form.getAll('allergens') as string[];
          if (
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
            ...(item ? { expectedRevision: item.revision ?? 0 } : { propertyId }),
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
            catalogManaged: managed,
            ...(managed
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
            allergenTags: allergens,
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
          <label className="check-row span-2">
            <input
              type="checkbox"
              checked={managed}
              onChange={(e) => setManaged(e.target.checked)}
            />{' '}
            Manage this product from the shared catalogue
          </label>
          {managed ? (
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
      <div className="catalogue-stock-balances">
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
          <input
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

function OutletOverrides({ item }: { item: MenuItem }) {
  const { outlets, currentProperty, mutate } = useWorkspace(),
    online = useOnline();
  const assigned =
    outlets.data?.filter(
      (o) => o.status === 'active' && (!item.catalogOutletId || item.catalogOutletId === o.id),
    ) ?? [];
  const [outletId, setOutletId] = useState(assigned[0]?.id ?? '');
  const dirty = useRef(false);
  const binding = item.outletMenuItems?.find((b) => b.outletId === outletId);
  return (
    <div>
      <p className="dish-editor__intro">
        Leave the price blank to inherit the shared price. Independent outlet stock starts at zero
        and does not transfer shared stock. Existing orders keep their original reservation.
      </p>
      {assigned.length ? (
        <>
          <label>
            Outlet
            <select
              value={outletId}
              onChange={(e) => {
                if (dirty.current && !window.confirm('Discard the unsaved outlet override?'))
                  return;
                dirty.current = false;
                setOutletId(e.target.value);
                mutate.reset();
              }}
            >
              {assigned.map((o) => (
                <option key={o.id} value={o.id}>
                  {labelName(o.nameI18n) || o.id}
                </option>
              ))}
            </select>
          </label>
          <OutletOverrideForm
            key={outletId}
            item={item}
            outletId={outletId}
            binding={binding}
            currency={currentProperty.baseCurrency}
            online={online}
            onDirtyChange={(value) => {
              dirty.current = value;
            }}
          />
        </>
      ) : (
        <p className="ops-feedback">No active outlets are available for this product.</p>
      )}
      {mutate.isSuccess && (
        <p role="status" className="form-success">
          Outlet settings saved.
        </p>
      )}
    </div>
  );
}
function OutletOverrideForm({
  item,
  outletId,
  binding,
  currency,
  online,
  onDirtyChange,
}: {
  item: MenuItem;
  outletId: string;
  binding: NonNullable<MenuItem['outletMenuItems']>[number] | undefined;
  currency: string;
  online: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { mutate } = useWorkspace(),
    [error, setError] = useState('');
  const [baseline, setBaseline] = useState(binding),
    formRef = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={formRef}
      className="catalog-form dish-override-form"
      onChangeCapture={() => onDirtyChange(true)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!baseline || mutate.isPending || !online) return;
        setError('');
        const form = new FormData(event.currentTarget);
        try {
          const body = ProductOutletSettingsSchema.safeParse({
            outletId,
            priceOverrideMinor: amount(form.get('price'), 'Selling price override', true),
            stockMode: form.get('stockMode'),
            expectedRevision: baseline.revision ?? 0,
          });
          if (!body.success) throw new Error('Check the outlet price and stock source.');
          mutate.mutate(
            {
              path: `/api/v1/admin/menu-items/${item.id}/outlet-settings`,
              method: 'PUT',
              body: body.data,
            },
            {
              onSuccess: (result) => {
                onDirtyChange(false);
                setBaseline((previous) =>
                  previous
                    ? {
                        ...previous,
                        priceOverrideMinor: body.data.priceOverrideMinor,
                        stockMode: body.data.stockMode,
                        revision:
                          result &&
                          typeof result === 'object' &&
                          'revision' in result &&
                          typeof result.revision === 'number'
                            ? result.revision
                            : body.data.expectedRevision + 1,
                      }
                    : previous,
                );
              },
            },
          );
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : 'Check the outlet settings.');
        }
      }}
    >
      <label>
        Selling price override ({currency})
        <input
          name="price"
          inputMode="decimal"
          defaultValue={
            baseline?.priceOverrideMinor == null
              ? ''
              : (baseline.priceOverrideMinor / 100).toFixed(2)
          }
          placeholder={
            item.basePriceMinor == null
              ? 'Inherit shared price'
              : `Inherit ${(item.basePriceMinor / 100).toFixed(2)}`
          }
        />
      </label>
      <label>
        Stock source
        <select
          aria-label="Stock source"
          name="stockMode"
          defaultValue={baseline?.stockMode ?? 'shared'}
        >
          <option value="shared">Use shared stock</option>
          <option value="outlet">Use this outlet’s own stock</option>
        </select>
      </label>
      {!baseline && (
        <p className="span-2 dish-editor__help">
          This product is not yet assigned to that outlet. Refresh the catalogue or check the outlet
          menu.
        </p>
      )}
      {error && (
        <p className="span-2 ops-feedback is-error" role="alert">
          {error}
        </p>
      )}
      <button disabled={mutate.isPending || !baseline || !online}>Save outlet overrides</button>
    </form>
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
    [preview, setPreview] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [sourceUrl, setSourceUrl] = useState(item.imageSourceUrl ?? '');
  const processing = useRef(false);
  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <form
      className="catalog-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!file || processing.current || mutate.isPending || !online) return;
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
      {(preview || productImageUrl(item.imageUrl)) && (
        <img
          className="catalogue-image-preview span-2"
          src={preview || productImageUrl(item.imageUrl)}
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
          Selected: {file.name}. Save to replace the current image.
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
      <button disabled={busy || mutate.isPending || !file || !online}>
        {busy ? 'Preparing image…' : 'Save image'}
      </button>
      {item.imageUrl && (
        <ConfirmButton
          title={`Remove image: ${productName(item)}`}
          label="Remove image"
          description="Remove this product photo from the shared library and assigned outlets? The product itself is kept."
          modern
          disabled={busy || mutate.isPending || !online}
          action={() =>
            mutate.mutate({
              path: `/api/v1/admin/menu-items/${item.id}`,
              method: 'PUT',
              body: {
                imageUrl: null,
                imageSourceUrl: null,
                expectedRevision: baseline.revision ?? 0,
              },
            })
          }
        />
      )}
    </form>
  );
}
