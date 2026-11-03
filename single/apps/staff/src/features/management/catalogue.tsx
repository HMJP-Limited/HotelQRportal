import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DietaryTagSchema } from '@hotelqr/contracts';
import { Link } from '@tanstack/react-router';
import { api } from '../../lib/api.js';
import { useWorkspace } from './context.js';
import { Drawer, Empty, Panel, Search, formatMoney } from './ui.js';
import type { MenuItem, StockBalance } from './types.js';
import { catalogueGroups, productCatalogueGroup, type CatalogueGroup } from './catalogue-groups.js';
import './catalogue.css';

function productImageUrl(value: string) {
  try {
    const url = new URL(value);
    return url.pathname.startsWith('/api/v1/catalog/images/') ? url.pathname : value;
  } catch {
    return value;
  }
}

export function ProductCatalogue({
  renderTranslation,
  group = 'all',
}: {
  renderTranslation: (item: MenuItem) => ReactNode;
  group?: CatalogueGroup;
}) {
  const { menuItems, outlets, currentProperty } = useWorkspace();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(0);
  const allItems = menuItems.data ?? [];
  const items = allItems.filter((item) => group === 'all' || productCatalogueGroup(item) === group);
  const counts = { all: allItems.length, red: 0, blue: 0, other: 0 };
  for (const item of allItems) counts[productCatalogueGroup(item)]++;
  const filtered = items
    .filter((item) =>
      `${item.sku} ${Object.values(item.baseNameI18n).join(' ')} ${item.brand ?? ''} ${item.category?.nameI18n.en ?? ''}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    )
    .filter(
      (item) =>
        filter === 'all' ||
        (filter === 'review' && item.reviewRequired) ||
        (filter === 'cost' && item.costPriceMinor == null) ||
        (filter === 'image' && !item.imageUrl) ||
        (filter === 'draft' && !item.isActive) ||
        (filter === 'stock' && !item.stockTracked),
    );
  const last = Math.max(0, Math.ceil(filtered.length / 20) - 1),
    current = Math.min(page, last);
  return (
    <Panel
      title={group === 'all' ? 'Product catalogue' : `${catalogueGroups[group].title} products`}
      subtitle="Edit a product once. All assigned outlets share its details, image and defaults."
    >
      <nav className="catalogue-group-nav" aria-label="Catalogue groups">
        {(Object.keys(catalogueGroups) as CatalogueGroup[]).map((key) => (
          <Link
            key={key}
            to={catalogueGroups[key].to}
            aria-current={key === group ? 'page' : undefined}
          >
            <span>{catalogueGroups[key].title}</span>
            <strong>{counts[key]}</strong>
            <small>products</small>
          </Link>
        ))}
      </nav>
      <div className="catalogue-summary" aria-label="Catalogue summary">
        <span>
          <strong>{items.length}</strong> products
        </span>
        <span>
          <strong>{items.filter((item) => item.reviewRequired).length}</strong> need review
        </span>
        <span>
          <strong>{items.filter((item) => item.costPriceMinor == null).length}</strong> missing cost
          prices
        </span>
        <span>
          <strong>{items.filter((item) => !item.imageUrl).length}</strong> missing images
        </span>
      </div>
      <div className="management-toolbar">
        <Search
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(0);
          }}
          label="Search products"
        />
        <label>
          Show
          <select
            aria-label="Filter products"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(0);
            }}
          >
            <option value="all">All products</option>
            <option value="review">Needs review</option>
            <option value="cost">Missing cost price</option>
            <option value="image">Missing image</option>
            <option value="stock">Opening stock not set</option>
            <option value="draft">Hidden products</option>
          </select>
        </label>
        {(group === 'all' || group === 'other') && (
          <Drawer title="Create product">
            <ProductForm />
          </Drawer>
        )}
      </div>
      <ul className="record-list management-records catalogue-records">
        {filtered.slice(current * 20, current * 20 + 20).map((item) => {
          const name = item.baseNameI18n.en ?? item.sku;
          const shared = item.stockBalances?.find((balance) => balance.locationKey === 'shared');
          return (
            <li key={item.id}>
              <div className="catalogue-product">
                <div className="catalogue-thumbnail">
                  {item.imageUrl ? (
                    <img src={productImageUrl(item.imageUrl)} alt={name} loading="lazy" />
                  ) : (
                    <span aria-label="No product image">{name.slice(0, 2).toUpperCase()}</span>
                  )}
                </div>
                <div>
                  <strong>{name}</strong>
                  <span>
                    {item.sku} · {item.category?.nameI18n.en ?? 'Uncategorised'}
                  </span>
                  <small>
                    {item.catalogManaged
                      ? item.catalogOutletId
                        ? (outlets.data?.find((outlet) => outlet.id === item.catalogOutletId)
                            ?.nameI18n.en ?? 'Selected outlet')
                        : 'All outlets'
                      : 'Outlet menus managed separately'}{' '}
                    · {item.isActive ? 'Published' : 'Hidden'}
                    {item.reviewRequired ? ' · Needs review' : ''}
                  </small>
                  <small>
                    {item.basePriceMinor == null
                      ? 'Selling price not set'
                      : formatMoney(item.basePriceMinor, currentProperty.baseCurrency)}{' '}
                    · Cost:{' '}
                    {item.costPriceMinor == null
                      ? 'Not set'
                      : formatMoney(item.costPriceMinor, currentProperty.baseCurrency)}
                  </small>
                  <small>
                    {item.stockTracked
                      ? `${shared ? shared.onHand - shared.reserved : 0} ${item.stockUnit ?? 'units'} available in shared stock · ${shared?.reserved ?? 0} reserved`
                      : 'Opening stock not set · quantity tracking off'}
                  </small>
                  {item.reviewNote && <small className="catalogue-review">{item.reviewNote}</small>}
                </div>
              </div>
              <div className="management-row-actions">
                <Drawer title={`Edit ${name}`} trigger="Edit product">
                  <ProductForm item={item} />
                </Drawer>
                <Drawer
                  title={`Image: ${name}`}
                  trigger={item.imageUrl ? 'Replace image' : 'Add image'}
                >
                  <ProductImageForm item={item} />
                </Drawer>
                <Drawer title={`Stock: ${name}`} trigger="Stock" closeOnSave={false}>
                  <ProductStock item={item} />
                </Drawer>
                {item.catalogManaged && (
                  <Drawer
                    title={`Outlet overrides: ${name}`}
                    trigger="Outlet overrides"
                    closeOnSave={false}
                  >
                    <OutletOverrides item={item} />
                  </Drawer>
                )}
                <Drawer title={`Translations: ${name}`} trigger="Translations">
                  {renderTranslation(item)}
                </Drawer>
              </div>
            </li>
          );
        })}
      </ul>
      {!filtered.length && (
        <Empty>
          {items.length
            ? 'No products match this filter.'
            : 'Create a product to make it available across the hotel.'}
        </Empty>
      )}
      <div className="management-pagination">
        <span>
          {filtered.length} products · Page {current + 1} of {last + 1}
        </span>
        <button className="secondary" disabled={!current} onClick={() => setPage(current - 1)}>
          Previous
        </button>
        <button
          className="secondary"
          disabled={current === last}
          onClick={() => setPage(current + 1)}
        >
          Next
        </button>
      </div>
    </Panel>
  );
}

function ProductForm({ item }: { item?: MenuItem }) {
  const { propertyId, currentProperty, outlets, menuCategories, mutate, submit } = useWorkspace();
  const [managed, setManaged] = useState(item?.catalogManaged ?? true);
  const [review, setReview] = useState(item?.reviewRequired ?? false);
  return (
    <form
      className="catalog-form"
      onSubmit={submit((form) =>
        mutate.mutate({
          path: item ? `/api/v1/admin/menu-items/${item.id}` : '/api/v1/admin/menu-items',
          method: item ? 'PUT' : 'POST',
          body: {
            ...(item ? { expectedRevision: item.revision ?? 0 } : { propertyId }),
            sku: String(form.get('sku')).trim(),
            baseNameI18n: { ...item?.baseNameI18n, en: String(form.get('name')).trim() },
            baseDescI18n: { ...item?.baseDescI18n, en: String(form.get('description') ?? '') },
            categoryId: form.get('categoryId') || null,
            brand: form.get('brand') || null,
            packageSize: form.get('packageSize') || null,
            alcoholic: form.get('alcoholic') === '' ? null : form.get('alcoholic') === 'true',
            costPriceMinor:
              form.get('cost') === '' ? null : Math.round(Number(form.get('cost')) * 100),
            catalogManaged: managed,
            ...(managed
              ? {
                  basePriceMinor: Math.round(Number(form.get('price')) * 100),
                  catalogOutletId: form.get('outletId') || null,
                }
              : {}),
            stockTracked: form.get('trackStock') === 'on',
            kitchenStation: form.get('station'),
            stockUnit: form.get('unit'),
            reviewRequired: review,
            reviewNote: form.get('reviewNote') || null,
            isActive: !review && form.get('published') === 'on',
            allergenTags: form.getAll('allergens'),
            dietaryTags: form.getAll('dietary'),
          },
        }),
      )}
    >
      <label>
        SKU
        <input name="sku" defaultValue={item?.sku ?? ''} maxLength={80} required />
      </label>
      <label>
        Product name
        <input name="name" defaultValue={item?.baseNameI18n.en ?? ''} maxLength={200} required />
      </label>
      <label>
        Category
        <select name="categoryId" defaultValue={item?.categoryId ?? ''}>
          <option value="">Uncategorised</option>
          {menuCategories.data
            ?.filter((category) => category.isActive || category.id === item?.categoryId)
            .map((category) => (
              <option key={category.id} value={category.id}>
                {category.nameI18n.en ?? Object.values(category.nameI18n)[0]}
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
        Cost price ({currentProperty.baseCurrency})
        <input
          name="cost"
          type="number"
          min="0"
          max="21474836.47"
          step="0.01"
          defaultValue={item?.costPriceMinor == null ? '' : item.costPriceMinor / 100}
          placeholder="Not set"
        />
      </label>
      <label className="check-row span-2">
        <input type="checkbox" name="trackStock" defaultChecked={item?.stockTracked ?? false} />
        Track stock quantities (enable with a confirmed opening count)
      </label>
      <label>
        Stock unit
        <input name="unit" defaultValue={item?.stockUnit ?? 'unit'} maxLength={40} required />
      </label>
      <label className="check-row span-2">
        <input
          type="checkbox"
          checked={managed}
          onChange={(event) => setManaged(event.target.checked)}
        />
        Manage this product from the shared catalogue
      </label>
      {managed && (
        <>
          <label>
            Default selling price ({currentProperty.baseCurrency})
            <input
              name="price"
              type="number"
              min="0"
              max="21474836.47"
              step="0.01"
              defaultValue={item?.basePriceMinor == null ? '' : item.basePriceMinor / 100}
              required
            />
          </label>
          <label>
            Available to
            <select name="outletId" defaultValue={item?.catalogOutletId ?? ''}>
              <option value="">All outlets</option>
              {outlets.data
                ?.filter(
                  (outlet) => outlet.status === 'active' || outlet.id === item?.catalogOutletId,
                )
                .map((outlet) => (
                  <option key={outlet.id} value={outlet.id}>
                    {outlet.nameI18n.en ?? outlet.id} only
                  </option>
                ))}
            </select>
          </label>
        </>
      )}
      <label>
        Preparation station
        <select name="station" defaultValue={item?.kitchenStation ?? 'general'}>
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
      <fieldset className="span-2">
        <legend>Review and publication</legend>
        <label className="check-row">
          <input
            type="checkbox"
            checked={review}
            onChange={(event) => setReview(event.target.checked)}
          />
          Needs review
        </label>
        <label>
          Review notes
          <textarea
            name="reviewNote"
            defaultValue={item?.reviewNote ?? ''}
            maxLength={2000}
            rows={2}
          />
        </label>
        <label className="check-row">
          <input
            name="published"
            type="checkbox"
            defaultChecked={item?.isActive ?? false}
            disabled={review}
          />
          Published to assigned outlets
        </label>
        <p>Keep uncertain entries hidden until their product details have been checked.</p>
      </fieldset>
      <fieldset className="span-2">
        <legend>Dietary tags</legend>
        <div className="check-row">
          {DietaryTagSchema.options.map((tag) => (
            <label key={tag}>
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
      <fieldset className="span-2">
        <legend>Confirmed allergens</legend>
        <p>Only select verified allergens. An empty selection does not mean allergen-free.</p>
        <div className="check-row">
          {currentProperty.allergenTags.map((tag) => (
            <label key={tag}>
              <input
                type="checkbox"
                name="allergens"
                value={tag}
                defaultChecked={item?.allergenTags.includes(tag)}
              />
              {tag.replaceAll('_', ' ')}
            </label>
          ))}
        </div>
      </fieldset>
      <button disabled={mutate.isPending}>Save product</button>
    </form>
  );
}

function ProductStock({ item }: { item: MenuItem }) {
  const { outlets, mutate, submit } = useWorkspace();
  const stock = useQuery({
    queryKey: ['product-stock', item.id],
    queryFn: () => api<StockBalance[]>(`/api/v1/admin/menu-items/${item.id}/stock`),
  });
  const [location, setLocation] = useState('shared');
  const key = useRef(crypto.randomUUID());
  const formRef = useRef<HTMLFormElement>(null);
  const balance = stock.data?.find((entry) => entry.locationKey === location);
  const name = (locationKey: string) =>
    locationKey === 'shared'
      ? 'Shared stock'
      : (outlets.data?.find((outlet) => outlet.id === locationKey)?.nameI18n.en ?? locationKey);
  return (
    <div>
      <p>
        Available = on hand − reserved. Checkout reserves stock; confirmed delivery deducts it.
        Cancellations release reservations. Financial refunds do not automatically return products
        to stock.
      </p>
      {stock.isPending && <p role="status">Loading stock…</p>}
      {stock.isError && <p role="alert">{stock.error.message}</p>}
      <div className="catalogue-stock-balances">
        {stock.data?.map((entry) => (
          <div key={entry.id}>
            <strong>{name(entry.locationKey)}</strong>
            <span>
              {entry.onHand} on hand · {entry.reserved} reserved · {entry.onHand - entry.reserved}{' '}
              available
            </span>
          </div>
        ))}
      </div>
      <form
        ref={formRef}
        className="catalog-form"
        onSubmit={submit((form) =>
          mutate.mutate(
            {
              path: `/api/v1/admin/menu-items/${item.id}/stock-adjustments`,
              body: {
                locationKey: location,
                kind: form.get('kind'),
                quantity: Number(form.get('quantity')),
                reason: form.get('reason'),
                expectedRevision: balance?.revision ?? 0,
                idempotencyKey: key.current,
              },
            },
            {
              onSuccess: () => {
                key.current = crypto.randomUUID();
                formRef.current?.reset();
              },
            },
          ),
        )}
      >
        <label>
          Stock location
          <select
            value={location}
            onChange={(event) => {
              setLocation(event.target.value);
              key.current = crypto.randomUUID();
            }}
          >
            <option value="shared">Shared stock</option>
            {item.outletMenuItems
              ?.filter((binding) => binding.stockMode === 'outlet')
              .map((binding) => (
                <option key={binding.outletId} value={binding.outletId}>
                  {name(binding.outletId)}
                </option>
              ))}
          </select>
        </label>
        <label>
          Stock action
          <select name="kind">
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
        <p className="span-2">
          The first receipt enables stock tracking for this product. Outlets with a stock override
          use their own balance; all others draw from shared stock.
        </p>
        <button disabled={mutate.isPending || !stock.isSuccess}>Save stock movement</button>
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
  const { outlets, mutate, submit } = useWorkspace();
  const assigned =
    outlets.data?.filter(
      (outlet) =>
        outlet.status === 'active' && (!item.catalogOutletId || item.catalogOutletId === outlet.id),
    ) ?? [];
  const [outletId, setOutletId] = useState(assigned[0]?.id ?? '');
  const binding = item.outletMenuItems?.find((entry) => entry.outletId === outletId);
  return (
    <>
      <p>
        Leave the price blank to inherit the shared price. An outlet stock override creates an
        independent balance starting at zero; it does not copy or transfer shared stock. Existing
        orders keep their original stock reservation.
      </p>
      <form
        className="catalog-form"
        onSubmit={submit((form) =>
          mutate.mutate({
            path: `/api/v1/admin/menu-items/${item.id}/outlet-settings`,
            method: 'PUT',
            body: {
              outletId,
              priceOverrideMinor:
                form.get('price') === '' ? null : Math.round(Number(form.get('price')) * 100),
              stockMode: form.get('stockMode'),
              expectedRevision: binding?.revision ?? 0,
            },
          }),
        )}
      >
        <label className="span-2">
          Outlet
          <select value={outletId} onChange={(event) => setOutletId(event.target.value)}>
            {assigned.map((outlet) => (
              <option key={outlet.id} value={outlet.id}>
                {outlet.nameI18n.en ?? outlet.id}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="span-2 catalog-form" key={`${outletId}:${binding?.revision ?? 0}`}>
          <legend>Overrides</legend>
          <label>
            Selling price override (NGN)
            <input
              name="price"
              type="number"
              min="0"
              max="21474836.47"
              step="0.01"
              defaultValue={
                binding?.priceOverrideMinor == null ? '' : binding.priceOverrideMinor / 100
              }
              placeholder={
                item.basePriceMinor == null
                  ? 'Inherit shared price'
                  : `Inherit ${item.basePriceMinor / 100}`
              }
            />
          </label>
          <label>
            Stock source
            <select name="stockMode" defaultValue={binding?.stockMode ?? 'shared'}>
              <option value="shared">Use shared stock</option>
              <option value="outlet">Use this outlet’s own stock</option>
            </select>
          </label>
        </fieldset>
        <button disabled={mutate.isPending || !binding}>Save outlet overrides</button>
      </form>
    </>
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
function ProductImageForm({ item }: { item: MenuItem }) {
  const { mutate } = useWorkspace();
  const [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [sourceUrl, setSourceUrl] = useState(item.imageSourceUrl ?? '');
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
        if (!file) return;
        setBusy(true);
        setError('');
        try {
          const data = await imageBase64(file);
          mutate.mutate({
            path: `/api/v1/admin/menu-items/${item.id}/image`,
            body: {
              data,
              sourceUrl: sourceUrl.trim() || null,
              expectedRevision: item.revision ?? 0,
            },
          });
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : 'Unable to process image');
        } finally {
          setBusy(false);
        }
      }}
    >
      {(preview || item.imageUrl) && (
        <img
          className="catalogue-image-preview span-2"
          src={preview || productImageUrl(item.imageUrl!)}
          alt={`Preview of ${item.baseNameI18n.en ?? item.sku}`}
        />
      )}
      <p className="span-2">
        Choose the exact product and pack variant. Images are resized and stored by HotelQR, and
        replacements update every assigned outlet.
      </p>
      <p className="span-2">
        <a
          href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(item.baseNameI18n.en ?? item.sku)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Find a product image
        </a>
        {item.imageSourceUrl && (
          <>
            {' '}
            ·{' '}
            <a href={item.imageSourceUrl} target="_blank" rel="noopener noreferrer">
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
            setFile(event.target.files?.[0] ?? null);
            setSourceUrl('');
            setError('');
          }}
        />
      </label>
      <label className="span-2">
        Image source page (optional)
        <input
          name="sourceUrl"
          type="url"
          value={sourceUrl}
          onChange={(event) => setSourceUrl(event.target.value)}
          maxLength={2000}
        />
      </label>
      {file && <p className="span-2">Selected: {file.name}. Save to replace the current image.</p>}
      {error && (
        <p className="span-2" role="alert">
          {error}
        </p>
      )}
      <button disabled={busy || mutate.isPending || !file}>
        {busy ? 'Preparing image…' : 'Save image'}
      </button>
      {item.imageUrl && (
        <button
          type="button"
          className="secondary"
          disabled={busy || mutate.isPending}
          onClick={() =>
            mutate.mutate({
              path: `/api/v1/admin/menu-items/${item.id}`,
              method: 'PUT',
              body: { imageUrl: null, imageSourceUrl: null, expectedRevision: item.revision ?? 0 },
            })
          }
        >
          Remove image
        </button>
      )}
    </form>
  );
}
