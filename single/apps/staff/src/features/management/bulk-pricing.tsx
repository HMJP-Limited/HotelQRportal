import { useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { ProductWorkspaceUpdateSchema, type ProductWorkspaceUpdate } from '@hotelqr/contracts';
import {
  ArrowRight,
  CheckCheck,
  CircleAlert,
  CopyCheck,
  Grid2X2,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { api } from '../../lib/api.js';
import { useWorkspace } from './context.js';
import { useOnline } from '../operations/ui.js';
import { formatMoney } from './ui.js';
import { productCatalogueGroup, type CatalogueGroup } from './catalogue-groups.js';
import {
  outletLabel,
  parseProductPrice,
  priceInput,
  productAssigned,
  productLabel,
  productPriceMode,
} from './product-workspace-model.js';
import {
  buildBulkPricing,
  bulkDraftIsStale,
  type BulkDrafts,
  type BulkOutletDraft,
  type BulkPriceChange,
  type BulkProductDraft,
} from './bulk-pricing-model.js';
import type { MenuItem, ProductOutletBinding } from './types.js';
import './bulk-pricing.css';

const PAGE_SIZE = 15;

export function BulkPricing({
  items,
  group = 'all',
  onOpenProduct,
  onDirtyChange,
  onBusyChange,
}: {
  items: MenuItem[];
  group?: CatalogueGroup;
  onOpenProduct: (id: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { propertyId, currentProperty, outlets, menuItems } = useWorkspace();
  const client = useQueryClient();
  const online = useOnline();
  const [drafts, setDrafts] = useState<BulkDrafts>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [outletFilter, setOutletFilter] = useState('all');
  const [mobileOutlet, setMobileOutlet] = useState('');
  const [page, setPage] = useState(0);
  const [bulkMode, setBulkMode] = useState<'custom' | 'default'>('custom');
  const [bulkAmount, setBulkAmount] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState<{
    request: ProductWorkspaceUpdate;
    changes: BulkPriceChange[];
  } | null>(null);
  const reviewTrigger = useRef<HTMLButtonElement>(null);
  const dirty = Object.keys(drafts).length > 0;
  const baseCurrency = currentProperty.baseCurrency;
  const eligible = (outlets.data ?? []).filter(
    (o) =>
      o.status === 'active' ||
      items.some((item) => item.outletMenuItems?.some((binding) => binding.outletId === o.id)),
  );
  const scopedOutlets =
    outletFilter === 'all' ? eligible : eligible.filter((o) => o.id === outletFilter);
  const phoneOutlet = scopedOutlets.find((o) => o.id === mobileOutlet) ?? scopedOutlets[0];
  const filtered = items
    .filter((item) => group === 'all' || productCatalogueGroup(item) === group)
    .filter((item) =>
      `${productLabel(item)} ${item.sku} ${item.brand ?? ''} ${item.packageSize ?? ''}`
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
    );
  const last = Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, last);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const stale = Object.values(drafts).some((draft) =>
    bulkDraftIsStale(
      draft,
      items.find((item) => item.id === draft.baseline.id),
    ),
  );
  const calculated = useMemo(() => {
    try {
      return {
        ...buildBulkPricing(drafts, propertyId, baseCurrency, outlets.data ?? []),
        error: '',
      };
    } catch (failure) {
      return {
        request: { propertyId, products: [] },
        changes: [],
        error: failure instanceof Error ? failure.message : 'Check the entered prices.',
      };
    }
  }, [drafts, propertyId, baseCurrency, outlets.data]);

  useLayoutEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);
  const save = useMutation({
    networkMode: 'always',
    retry: 0,
    mutationFn: async (request: ProductWorkspaceUpdate) => {
      if (!navigator.onLine) throw new Error('You are offline. Reconnect before saving.');
      return api<{ products: MenuItem[]; updatedProducts: number }>(
        '/api/v1/admin/product-workspace',
        { method: 'PUT', body: JSON.stringify(ProductWorkspaceUpdateSchema.parse(request)) },
      );
    },
    onSuccess: async (result) => {
      client.setQueryData<MenuItem[]>(['menu-items', propertyId], (previous) =>
        previous?.map((item) => result.products.find((updated) => updated.id === item.id) ?? item),
      );
      setDrafts({});
      setSelected([]);
      setReview(null);
      setError('');
      setNotice(
        `Prices saved for ${result.updatedProducts} product${result.updatedProducts === 1 ? '' : 's'}. Outlet availability and stock settings were preserved.`,
      );
      await Promise.all(
        ['menu-items', 'outlet-menu', 'product-stock', 'product-history'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      reviewTrigger.current?.focus();
    },
  });
  useLayoutEffect(() => {
    onBusyChange?.(save.isPending);
    return () => onBusyChange?.(false);
  }, [save.isPending, onBusyChange]);
  const blocked =
    !online || save.isPending || outlets.isPending || outlets.isError || menuItems.isError;
  useBlocker({
    shouldBlockFn: () =>
      save.isPending ||
      (dirty && !window.confirm('Discard unsaved bulk price changes and leave this page?')),
    enableBeforeUnload: dirty || save.isPending,
  });

  function getDraft(item: MenuItem, source: BulkDrafts): BulkProductDraft {
    return source[item.id] ?? { baseline: structuredClone(item), outlets: {} };
  }
  function editBase(item: MenuItem, value: string) {
    setDrafts((previous) => {
      const draft = getDraft(item, previous);
      return { ...previous, [item.id]: { ...draft, basePrice: value } };
    });
    setNotice('');
    setError('');
  }
  function editOutlet(
    item: MenuItem,
    binding: ProductOutletBinding,
    edit: Partial<BulkOutletDraft>,
  ) {
    setDrafts((previous) => {
      const draft = getDraft(item, previous);
      const old = draft.outlets[binding.outletId] ?? {
        mode: productPriceMode(draft.baseline, binding, baseCurrency),
        price: priceInput(binding.priceMinor),
      };
      return {
        ...previous,
        [item.id]: {
          ...draft,
          outlets: { ...draft.outlets, [binding.outletId]: { ...old, ...edit } },
        },
      };
    });
    setNotice('');
    setError('');
  }
  function discard() {
    if (!dirty || window.confirm('Discard all unsaved bulk price changes?')) {
      setDrafts({});
      setError('');
      save.reset();
      setNotice('Draft changes discarded.');
    }
  }
  function choose(id: string, checked: boolean) {
    if (checked && selected.length >= 100) {
      setError('Select up to 100 products per batch.');
      return;
    }
    setSelected((previous) =>
      checked ? [...new Set([...previous, id])] : previous.filter((value) => value !== id),
    );
  }
  function applyBulk() {
    try {
      const value =
        bulkMode === 'custom' ? priceInput(parseProductPrice(bulkAmount, 'Bulk price')) : '';
      if (!selected.length) throw new Error('Select at least one product.');
      const next = { ...drafts };
      let updated = 0;
      for (const item of items.filter((item) => selected.includes(item.id))) {
        const draft = getDraft(item, next);
        const changes = { ...draft.outlets };
        const defaultPrice =
          draft.basePrice === undefined
            ? draft.baseline.basePriceMinor
            : parseProductPrice(draft.basePrice, `${productLabel(item)}: default price`);
        for (const outlet of scopedOutlets) {
          const binding = draft.baseline.outletMenuItems?.find((row) => row.outletId === outlet.id);
          if (
            !binding ||
            !productAssigned(draft.baseline, outlet.id) ||
            (binding.currency || baseCurrency) !== baseCurrency
          )
            continue;
          if (bulkMode === 'default' && defaultPrice == null)
            throw new Error(
              `${productLabel(item)} needs a default price before inheritance can be applied.`,
            );
          changes[outlet.id] = {
            mode: bulkMode,
            price: bulkMode === 'custom' ? value : priceInput(defaultPrice),
          };
          updated++;
        }
        if (Object.keys(changes).length) next[item.id] = { ...draft, outlets: changes };
      }
      if (!updated)
        throw new Error(`No assigned ${baseCurrency} outlet prices match this selection.`);
      if (Object.keys(next).length > 100)
        throw new Error('Save or discard this batch before editing more than 100 products.');
      setDrafts(next);
      setError('');
      setNotice(
        `Draft applied to ${updated} outlet price${updated === 1 ? '' : 's'}. Review changes before saving.`,
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Check the bulk price.');
    }
  }
  function openReview() {
    if (calculated.error) {
      setError(calculated.error);
      return;
    }
    if (!calculated.request.products.length) {
      setError('Change at least one price or inheritance rule before saving.');
      return;
    }
    const result = ProductWorkspaceUpdateSchema.safeParse(calculated.request);
    if (!result.success) {
      setError(
        'This batch is too large or contains an invalid value. Save up to 100 products and 1,000 outlet entries at a time.',
      );
      return;
    }
    save.reset();
    setError('');
    setReview({ request: result.data, changes: calculated.changes });
  }
  function defaultEditor(item: MenuItem) {
    return (
      <label className="bulk-price-field">
        <span>Default · {baseCurrency}</span>
        <input
          aria-label={`${productLabel(item)} default price (${baseCurrency})`}
          inputMode="decimal"
          value={drafts[item.id]?.basePrice ?? priceInput(item.basePriceMinor)}
          placeholder="Not set"
          disabled={blocked}
          onChange={(event) => editBase(item, event.target.value)}
        />
        <small>{item.catalogManaged ? 'Shared product price' : 'Outlet prices stay custom'}</small>
      </label>
    );
  }
  function outletEditor(item: MenuItem, outletId: string) {
    const draft = drafts[item.id];
    const record = draft?.baseline ?? item;
    const binding = record.outletMenuItems?.find((row) => row.outletId === outletId);
    const outlet = eligible.find((value) => value.id === outletId);
    if (!binding || !productAssigned(record, outletId))
      return (
        <div className="bulk-unassigned">
          <span>Not assigned</span>
          <button
            type="button"
            className="ops-button"
            disabled={blocked}
            onClick={() => onOpenProduct(item.id)}
          >
            Open product <ArrowRight aria-hidden="true" />
          </button>
        </div>
      );
    const mode = draft?.outlets[outletId]?.mode ?? productPriceMode(record, binding, baseCurrency);
    const currency = binding.currency || baseCurrency;
    const defaultValue = draft?.basePrice ?? priceInput(record.basePriceMinor);
    const value =
      mode === 'default'
        ? defaultValue || priceInput(binding.priceMinor)
        : (draft?.outlets[outletId]?.price ?? priceInput(binding.priceMinor));
    const hasDefault = defaultValue.trim() !== '';
    return (
      <div className={`bulk-price-field ${draft?.outlets[outletId] ? 'is-edited' : ''}`}>
        <label>
          <span className="bulk-mobile-currency">Price · {currency}</span>
          <input
            aria-label={`${productLabel(item)} at ${outlet ? outletLabel(outlet) : outletId} (${currency})`}
            inputMode="decimal"
            value={value}
            disabled={blocked}
            onChange={(event) =>
              editOutlet(record, binding, { mode: 'custom', price: event.target.value })
            }
          />
        </label>
        <label className="bulk-inheritance">
          <input
            type="checkbox"
            aria-label={`${productLabel(item)} at ${outlet ? outletLabel(outlet) : outletId}: inherit default price`}
            checked={mode === 'default'}
            disabled={blocked || currency !== baseCurrency || (!hasDefault && mode !== 'default')}
            onChange={(event) =>
              editOutlet(record, binding, {
                mode: event.target.checked ? 'default' : 'custom',
                price: value,
              })
            }
          />
          <span>
            {mode === 'default' ? 'Inherited' : 'Custom'}
            {currency !== baseCurrency ? ` · ${currency}` : ''}
          </span>
        </label>
        {binding.isAvailable === false && <small className="bulk-paused">Paused · preserved</small>}
      </div>
    );
  }

  return (
    <section className="bulk-pricing" aria-label="Bulk pricing workspace">
      <header className="bulk-heading">
        <div>
          <span className="staff-eyebrow">PRODUCT WORKSPACE</span>
          <h2>Bulk pricing</h2>
          <p>Compare outlet prices, adjust exceptions and review every change together.</p>
        </div>
        <span className="bulk-currency">
          <Grid2X2 aria-hidden="true" />
          {baseCurrency} default prices
        </span>
      </header>
      {!online && (
        <p className="ops-feedback" role="status">
          You are offline. Your draft stays here until you reconnect.
        </p>
      )}
      {stale && (
        <div className="ops-feedback is-error" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>
            One or more products changed while you were editing. Discard this draft and reload
            current prices before saving.
          </span>
          <button
            className="ops-button"
            type="button"
            disabled={save.isPending}
            onClick={() => {
              if (window.confirm('Discard your draft and load the latest prices?')) {
                setDrafts({});
                void menuItems.refetch();
              }
            }}
          >
            <RefreshCw aria-hidden="true" /> Reload latest
          </button>
        </div>
      )}
      {(error || calculated.error) && (
        <p className="ops-feedback is-error" role="alert">
          {error || calculated.error}
        </p>
      )}
      {notice && (
        <p className="ops-feedback" role="status">
          {notice}
        </p>
      )}
      <div className="bulk-controls">
        <label className="bulk-search">
          <span>Search products</span>
          <div>
            <Search aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
              placeholder="Product name, SKU or brand"
            />
          </div>
        </label>
        <label>
          <span>Outlet scope</span>
          <select value={outletFilter} onChange={(event) => setOutletFilter(event.target.value)}>
            <option value="all">All outlets</option>
            {eligible.map((outlet) => (
              <option value={outlet.id} key={outlet.id}>
                {outletLabel(outlet)}
                {outlet.status !== 'active' ? ' (inactive)' : ''}
              </option>
            ))}
          </select>
        </label>
        <div className="bulk-results">
          <strong>{filtered.length}</strong> products · {scopedOutlets.length} outlets
        </div>
      </div>
      <div className="bulk-selection-bar">
        <div>
          <strong>{selected.length} products selected</strong>
          <small>
            Bulk actions affect assigned {baseCurrency} prices in the outlet scope above.
          </small>
        </div>
        <label>
          <span>Action</span>
          <select
            value={bulkMode}
            disabled={blocked}
            onChange={(event) => setBulkMode(event.target.value as 'custom' | 'default')}
          >
            <option value="custom">Set custom outlet price</option>
            <option value="default">Use each product’s default</option>
          </select>
        </label>
        {bulkMode === 'custom' && (
          <label>
            <span>Amount · {baseCurrency}</span>
            <input
              inputMode="decimal"
              value={bulkAmount}
              disabled={blocked}
              onChange={(event) => setBulkAmount(event.target.value)}
              placeholder="0.00"
            />
          </label>
        )}
        <button
          type="button"
          className="ops-button"
          disabled={blocked || !selected.length}
          onClick={applyBulk}
        >
          <CopyCheck aria-hidden="true" /> Apply to draft
        </button>
      </div>
      <div
        className="bulk-desktop-grid"
        role="region"
        aria-label="Outlet price comparison"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>
                <label className="bulk-product-select">
                  <input
                    type="checkbox"
                    aria-label="Select all products on this page"
                    checked={
                      !!visible.length && visible.every((item) => selected.includes(item.id))
                    }
                    disabled={blocked || !visible.length}
                    onChange={(event) => {
                      const ids = visible.map((item) => item.id);
                      if (event.target.checked) {
                        const next = [...new Set([...selected, ...ids])];
                        if (next.length > 100) setError('Select up to 100 products per batch.');
                        else setSelected(next);
                      } else setSelected((previous) => previous.filter((id) => !ids.includes(id)));
                    }}
                  />
                  <span>Product</span>
                </label>
              </th>
              <th>Default · {baseCurrency}</th>
              {scopedOutlets.map((outlet) => (
                <th key={outlet.id}>
                  {outletLabel(outlet)}
                  <small>{outlet.status === 'active' ? 'Outlet price' : 'Inactive outlet'}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => (
              <tr key={item.id}>
                <th scope="row">
                  <label className="bulk-product-select">
                    <input
                      type="checkbox"
                      aria-label={`Select ${productLabel(item)}`}
                      checked={selected.includes(item.id)}
                      disabled={blocked}
                      onChange={(event) => choose(item.id, event.target.checked)}
                    />
                    <span>
                      <button
                        type="button"
                        className="bulk-product-link"
                        onClick={() => onOpenProduct(item.id)}
                        disabled={blocked}
                      >
                        {productLabel(item)}
                      </button>
                      <small>
                        {item.sku}
                        {item.packageSize ? ` · ${item.packageSize}` : ''}
                      </small>
                      {!item.isActive && <small>Product hidden</small>}
                    </span>
                  </label>
                </th>
                <td>{defaultEditor(item)}</td>
                {scopedOutlets.map((outlet) => (
                  <td key={outlet.id}>{outletEditor(item, outlet.id)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="bulk-mobile-grid">
        <label className="bulk-phone-outlet">
          <span>
            <Smartphone aria-hidden="true" /> Outlet to edit
          </span>
          <select
            value={phoneOutlet?.id ?? ''}
            onChange={(event) => setMobileOutlet(event.target.value)}
            disabled={!scopedOutlets.length}
          >
            {scopedOutlets.map((outlet) => (
              <option value={outlet.id} key={outlet.id}>
                {outletLabel(outlet)}
              </option>
            ))}
          </select>
        </label>
        {visible.map((item) => (
          <article key={item.id}>
            <div className="bulk-mobile-product">
              <label className="bulk-product-select">
                <input
                  type="checkbox"
                  aria-label={`Select ${productLabel(item)}`}
                  checked={selected.includes(item.id)}
                  disabled={blocked}
                  onChange={(event) => choose(item.id, event.target.checked)}
                />
                <span>
                  <strong>{productLabel(item)}</strong>
                  <small>
                    {item.sku} · {item.packageSize || 'Shared product'}
                  </small>
                </span>
              </label>
              <button
                type="button"
                className="ops-button"
                aria-label={`Open ${productLabel(item)}`}
                onClick={() => onOpenProduct(item.id)}
                disabled={blocked}
              >
                <ArrowRight aria-hidden="true" />
              </button>
            </div>
            <div className="bulk-mobile-fields">
              {defaultEditor(item)}
              <div>
                <span className="bulk-mobile-outlet-name">
                  {phoneOutlet ? outletLabel(phoneOutlet) : 'No outlets'}
                </span>
                {phoneOutlet && outletEditor(item, phoneOutlet.id)}
              </div>
            </div>
          </article>
        ))}
      </div>
      {!visible.length && (
        <div className="bulk-empty">
          <Search aria-hidden="true" />
          <h3>No matching products</h3>
          <p>Try a different product name or SKU.</p>
        </div>
      )}
      <div className="bulk-pagination">
        <span>
          {filtered.length
            ? `${currentPage * PAGE_SIZE + 1}–${Math.min((currentPage + 1) * PAGE_SIZE, filtered.length)} of ${filtered.length} products`
            : '0 products'}
        </span>
        <div>
          <button
            type="button"
            className="ops-button"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="ops-button"
            disabled={currentPage >= last}
            onClick={() => setPage(currentPage + 1)}
          >
            Next
          </button>
        </div>
      </div>
      <footer className="bulk-savebar">
        <div>
          <strong>{calculated.changes.length} price or rule changes</strong>
          <small>
            <ShieldCheck aria-hidden="true" /> Stock, outlet availability and existing orders are
            preserved.
          </small>
        </div>
        <div>
          <button
            type="button"
            className="ops-button"
            disabled={!dirty || save.isPending}
            onClick={discard}
          >
            Discard draft
          </button>
          <button
            ref={reviewTrigger}
            type="button"
            className="ops-button is-primary"
            disabled={blocked || stale || !dirty || !!calculated.error}
            onClick={openReview}
          >
            <CheckCheck aria-hidden="true" /> Review changes
          </button>
        </div>
      </footer>
      {review && (
        <BulkPriceReview
          changes={review.changes}
          products={review.request.products.length}
          pending={save.isPending}
          error={save.error?.message}
          disabled={!online || stale}
          close={() => {
            if (!save.isPending) {
              setReview(null);
              reviewTrigger.current?.focus();
            }
          }}
          save={() => save.mutate(review.request)}
        />
      )}
    </section>
  );
}

function BulkPriceReview({
  changes,
  products,
  pending,
  error,
  disabled,
  close,
  save,
}: {
  changes: BulkPriceChange[];
  products: number;
  pending: boolean;
  error?: string;
  disabled: boolean;
  close: () => void;
  save: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="bulk-review-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) close();
      }}
    >
      <header>
        <div>
          <span className="staff-eyebrow">REVIEW BEFORE SAVING</span>
          <h2 id={titleId}>
            Update {products} product{products === 1 ? '' : 's'}
          </h2>
          <p>Inherited prices are included below. Changes are saved together.</p>
        </div>
        <button
          type="button"
          className="ops-button"
          aria-label="Close price review"
          disabled={pending}
          onClick={close}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      {error && (
        <p role="alert" className="ops-feedback is-error">
          {error}
        </p>
      )}
      {disabled && (
        <p className="ops-feedback is-error" role="alert">
          Reconnect and resolve any product conflicts before saving.
        </p>
      )}
      <div className="bulk-review-list">
        {changes.map((change, index) => (
          <article key={`${change.product}-${change.outlet}-${index}`}>
            <div>
              <strong>{change.product}</strong>
              <span>{change.outlet}</span>
              <small>
                {change.beforeMode} → {change.afterMode}
                {change.inherited ? ' · Follows default price' : ''}
              </small>
            </div>
            <div className="bulk-review-amount">
              <span>
                {change.before == null ? 'Not set' : formatMoney(change.before, change.currency)}
              </span>
              <ArrowRight aria-hidden="true" />
              <strong>{formatMoney(change.after, change.currency)}</strong>
            </div>
          </article>
        ))}
      </div>
      <footer>
        <button type="button" className="ops-button" disabled={pending} onClick={close}>
          Back to editing
        </button>
        <button
          type="button"
          className="ops-button is-primary"
          disabled={pending || disabled}
          onClick={save}
        >
          {pending ? 'Saving prices…' : 'Save all price changes'}
        </button>
      </footer>
    </dialog>
  );
}
