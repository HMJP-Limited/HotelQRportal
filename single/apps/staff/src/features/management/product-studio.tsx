import { useEffect, useLayoutEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreateModifierGroupSchema, type ProductWorkspaceUpdate } from '@hotelqr/contracts';
import {
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  CopyCheck,
  History,
  Info,
  Layers3,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Store,
  X,
} from 'lucide-react';
import { api } from '../../lib/api.js';
import { useWorkspace } from './context.js';
import { formatMoney } from './ui.js';
import { human, QueryNotice, useOnline } from '../operations/ui.js';
import type { MenuItem, Outlet } from './types.js';
import { outletLabel, parseProductPrice, productLabel } from './product-workspace-model.js';
import {
  studioDraft,
  studioPatch,
  type StudioChange,
  type StudioOutletDraft,
} from './product-studio-model.js';
import { ProductExport } from './product-export.js';
import './product-studio.css';

const tabs = [
  'outlets',
  'details',
  'media',
  'stock',
  'modifiers',
  'translations',
  'history',
] as const;
type StudioTab = (typeof tabs)[number];
const tabLabels: Record<StudioTab, string> = {
  outlets: 'Outlets & prices',
  details: 'Product details',
  media: 'Images',
  stock: 'Stock',
  modifiers: 'Modifiers',
  translations: 'Translations',
  history: 'History',
};
const stations = ['general', 'hot', 'cold', 'bar', 'pastry'];
const dayparts = ['all_day', 'breakfast', 'lunch', 'dinner', 'late_night'];
const snapshot = (item: MenuItem) =>
  JSON.stringify([
    item.revision,
    item.outletMenuItems,
    item.catalogAssignmentMode,
    item.catalogOutletIds,
  ]);

export function ProductStudio({
  item,
  onBack,
  onDirtyChange,
  onBusyChange,
  renderDetails,
  renderStock,
  renderMedia,
  renderTranslation,
  renderThumbnail,
}: {
  item: MenuItem;
  onBack: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
  renderDetails: (item: MenuItem) => ReactNode;
  renderStock: (item: MenuItem) => ReactNode;
  renderMedia: (item: MenuItem) => ReactNode;
  renderTranslation: (item: MenuItem) => ReactNode;
  renderThumbnail: (item: MenuItem) => ReactNode;
}) {
  const { currentProperty, outlets, mutate, savedVersion, menuItems } = useWorkspace();
  const online = useOnline(),
    client = useQueryClient();
  const [baseline, setBaseline] = useState(item);
  const [draft, setDraft] = useState(() =>
    studioDraft(item, outlets.data ?? [], currentProperty.baseCurrency),
  );
  const [tab, setTab] = useState<StudioTab>('outlets');
  const [editorDirty, setEditorDirty] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [review, setReview] = useState<{
    body: ProductWorkspaceUpdate;
    changes: StudioChange[];
  } | null>(null);
  const [serviceOutlet, setServiceOutlet] = useState<string | null>(null);
  const [filter, setFilter] = useState('all');
  const lastSavedVersion = useRef(savedVersion);
  const baseCurrency = currentProperty.baseCurrency,
    availableOutlets = outlets.data ?? [];
  const pristine = studioDraft(baseline, availableOutlets, baseCurrency);
  const dirty = JSON.stringify(draft) !== JSON.stringify(pristine);
  const stale = snapshot(item) !== snapshot(baseline);
  const mutation = useMutation({
    retry: 0,
    networkMode: 'always',
    mutationFn: (body: ProductWorkspaceUpdate) => {
      if (!navigator.onLine) throw new Error('You are offline. Reconnect before saving.');
      return api<{ products: MenuItem[]; updatedProducts: number }>(
        '/api/v1/admin/product-workspace',
        { method: 'PUT', body: JSON.stringify(body) },
      );
    },
    onSuccess: async (result) => {
      const saved = result.products.find((product) => product.id === item.id);
      if (saved) {
        setBaseline(saved);
        setDraft(studioDraft(saved, availableOutlets, baseCurrency));
        client.setQueryData<MenuItem[]>(['menu-items', item.propertyId], (products) =>
          products?.map((product) => (product.id === saved.id ? saved : product)),
        );
      }
      setReview(null);
      setError('');
      setSuccess('Product and outlet changes saved.');
      await Promise.all(
        ['menu-items', 'outlet-menu', 'product-stock', 'product-history'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
    onError: (failure) => {
      setError(failure instanceof Error ? failure.message : 'Could not save product changes.');
      setReview(null);
    },
  });
  const busy = mutation.isPending || mutate.isPending;
  const blocked = busy || !online || outlets.isError || outlets.isPending || menuItems.isError;
  useLayoutEffect(() => {
    onDirtyChange(dirty || editorDirty);
  }, [dirty, editorDirty, onDirtyChange]);
  useLayoutEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  useEffect(() => {
    if (savedVersion !== lastSavedVersion.current) {
      lastSavedVersion.current = savedVersion;
      setEditorDirty(false);
    }
  }, [savedVersion]);
  useEffect(() => {
    if (!dirty && !editorDirty && !busy) {
      setBaseline(item);
      setDraft(studioDraft(item, outlets.data ?? [], baseCurrency));
    }
    // Keep the baseline frozen while any editor contains a draft.
  }, [item, outlets.data, baseCurrency, editorDirty, busy]);
  useBlocker({
    shouldBlockFn: () =>
      busy ||
      ((dirty || editorDirty) && !window.confirm('Discard unsaved product workspace changes?')),
    enableBeforeUnload: dirty || editorDirty || busy,
  });
  function changeRow(outletId: string, values: Partial<StudioOutletDraft>) {
    setDraft((old) => ({
      ...old,
      outlets: { ...old.outlets, [outletId]: { ...old.outlets[outletId], ...values } },
    }));
    setError('');
    setSuccess('');
  }
  function discard() {
    if (busy) return;
    setDraft(studioDraft(baseline, availableOutlets, baseCurrency));
    setReview(null);
    setError('');
    setSuccess('');
  }
  function changeTab(next: StudioTab) {
    if (busy || (editorDirty && !window.confirm('Discard the unsaved changes in this section?')))
      return;
    setEditorDirty(false);
    setTab(next);
    mutate.reset();
  }
  function prepareReview() {
    setError('');
    setSuccess('');
    try {
      const prepared = studioPatch(baseline, availableOutlets, draft, baseCurrency);
      if (prepared.changes.length) setReview(prepared);
      else {
        setDraft(studioDraft(baseline, availableOutlets, baseCurrency));
        setSuccess('No changes to publish. The saved values are unchanged.');
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Check the outlet settings.');
    }
  }
  const visibleOutlets = availableOutlets.filter(
    (outlet) =>
      filter === 'all' ||
      (filter === 'assigned'
        ? draft.outlets[outlet.id]?.assigned
        : draft.outlets[outlet.id]?.priceMode === 'custom'),
  );
  const assignedCount = Object.values(draft.outlets).filter((row) => row.assigned).length;
  const draftDefault = /^\d+(\.\d{1,2})?$/.test(draft.basePrice)
    ? Number(draft.basePrice) * 100
    : null;
  const service = serviceOutlet
    ? availableOutlets.find((outlet) => outlet.id === serviceOutlet)
    : undefined;
  return (
    <section className="product-studio" aria-label={`Product Studio: ${productLabel(item)}`}>
      <header className="product-studio__heading">
        <div>
          <button type="button" className="ops-button" disabled={busy} onClick={onBack}>
            <ArrowLeft aria-hidden="true" /> All products
          </button>
          <p className="product-studio__eyebrow">Product Studio</p>
          <h2>{productLabel(item)}</h2>
          <p>One product record. Every outlet, together.</p>
        </div>
        <div className="product-studio__identity">
          {renderThumbnail(item)}
          <div>
            <strong>{item.sku}</strong>
            <span>{item.packageSize || item.brand || 'Shared hotel product'}</span>
            <span className={`ops-badge ${item.isActive ? 'is-delivered' : 'is-pending'}`}>
              {item.isActive ? 'Published' : 'Hidden'}
              {item.reviewRequired ? ' · Needs review' : ''}
            </span>
          </div>
        </div>
      </header>
      <ProductExport
        items={[item]}
        scope="Product Studio"
        single
        disabled={menuItems.isError || busy}
      />
      {!online && (
        <p className="ops-feedback is-warning" role="status">
          You are offline. Your draft is retained; reconnect before saving.
        </p>
      )}
      {stale && dirty && (
        <div className="ops-feedback is-warning" role="alert">
          <p>
            This product or an outlet changed after your draft started. Review your draft before
            reloading the latest values.
          </p>
          <button
            className="ops-button"
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm('Discard this draft and load the latest product and outlet values?')
              ) {
                setBaseline(item);
                setDraft(studioDraft(item, availableOutlets, baseCurrency));
                setError('');
              }
            }}
          >
            <RefreshCw aria-hidden="true" /> Reload latest values
          </button>
        </div>
      )}
      {error && (
        <p className="ops-feedback is-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="ops-feedback is-success" role="status">
          <CheckCheck aria-hidden="true" /> {success}
        </p>
      )}
      <nav className="product-studio__tabs" aria-label="Product sections">
        {tabs.map((section) => (
          <button
            key={section}
            type="button"
            aria-pressed={tab === section}
            disabled={busy}
            onClick={() => changeTab(section)}
          >
            {tabLabels[section]}
          </button>
        ))}
      </nav>
      {tab === 'outlets' ? (
        <div className="product-studio__surface">
          <div className="product-studio__pricebar">
            <div>
              <h3>Outlets & prices</h3>
              <p>
                {assignedCount} of {availableOutlets.length} outlets assigned. Custom prices stay
                independent.
              </p>
            </div>
            <label>
              Default selling price ({baseCurrency})
              <input
                inputMode="decimal"
                aria-label="Default selling price"
                placeholder="Not set"
                value={draft.basePrice}
                disabled={blocked}
                onChange={(event) => {
                  setDraft((old) => ({ ...old, basePrice: event.target.value }));
                  setError('');
                  setSuccess('');
                }}
              />
              <small>Only outlets using the default follow this price.</small>
            </label>
          </div>
          <div className="product-studio__toolbar">
            <label>
              Show outlets
              <select value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value="all">All outlets</option>
                <option value="assigned">Assigned outlets</option>
                <option value="custom">Custom prices</option>
              </select>
            </label>
            <button
              className="ops-button"
              type="button"
              disabled={blocked || draftDefault == null}
              onClick={() => {
                setDraft((old) => ({
                  ...old,
                  outlets: Object.fromEntries(
                    Object.entries(old.outlets).map(([id, row]) => {
                      const currency =
                        baseline.outletMenuItems?.find((binding) => binding.outletId === id)
                          ?.currency ?? baseCurrency;
                      return [
                        id,
                        row.assigned && currency === baseCurrency
                          ? { ...row, priceMode: 'default' as const }
                          : row,
                      ];
                    }),
                  ),
                }));
                setSuccess('');
              }}
            >
              <CopyCheck aria-hidden="true" /> Use default for assigned outlets
            </button>
          </div>
          <div className="product-studio__table-wrap">
            <table className="product-studio__table">
              <thead>
                <tr>
                  <th>Outlet</th>
                  <th>Assignment & availability</th>
                  <th>Price rule</th>
                  <th>Selling price</th>
                  <th>Stock source</th>
                  <th>Service settings</th>
                </tr>
              </thead>
              <tbody>
                {visibleOutlets.map((outlet) => {
                  const row = draft.outlets[outlet.id];
                  if (!row) return null;
                  const binding = baseline.outletMenuItems?.find(
                      (entry) => entry.outletId === outlet.id,
                    ),
                    currency = binding?.currency ?? baseCurrency;
                  const stockLocation = row.stockMode === 'outlet' ? outlet.id : 'shared';
                  const balance = item.stockBalances?.find(
                    (entry) => entry.locationKey === stockLocation,
                  );
                  const independent = row.stockMode === 'outlet' && !balance;
                  return (
                    <tr key={outlet.id} data-assigned={row.assigned}>
                      <td>
                        <strong>{outletLabel(outlet)}</strong>
                        <small>
                          {human(outlet.type)}
                          {outlet.status !== 'active' ? ' · Inactive outlet' : ''}
                        </small>
                        {binding?.currency !== undefined && currency !== baseCurrency && (
                          <span className="ops-badge">{currency} retained</span>
                        )}
                      </td>
                      <td data-label="Assignment & availability">
                        <label className="product-studio__check">
                          <input
                            type="checkbox"
                            aria-label={`Assign ${productLabel(item)} to ${outletLabel(outlet)}`}
                            checked={row.assigned}
                            disabled={blocked || (!row.assigned && outlet.status !== 'active')}
                            onChange={(event) =>
                              changeRow(outlet.id, { assigned: event.target.checked })
                            }
                          />
                          Assigned
                        </label>
                        <label className="product-studio__check">
                          <input
                            type="checkbox"
                            aria-label={`Available at ${outletLabel(outlet)}`}
                            checked={row.isAvailable}
                            disabled={blocked || !row.assigned}
                            onChange={(event) =>
                              changeRow(outlet.id, { isAvailable: event.target.checked })
                            }
                          />
                          {row.isAvailable ? 'Available' : 'Paused'}
                        </label>
                      </td>
                      <td data-label="Price rule">
                        <select
                          aria-label={`${outletLabel(outlet)} price rule`}
                          value={row.priceMode}
                          disabled={blocked || !row.assigned}
                          onChange={(event) =>
                            changeRow(outlet.id, {
                              priceMode: event.target.value as StudioOutletDraft['priceMode'],
                            })
                          }
                        >
                          <option value="default" disabled={currency !== baseCurrency}>
                            Default price
                          </option>
                          <option value="custom">Custom price</option>
                        </select>
                        <small>
                          {currency !== baseCurrency
                            ? `Independent ${currency} price`
                            : 'Shared or outlet-specific'}
                        </small>
                      </td>
                      <td
                        data-label={`Selling price (${currency})`}
                        className="product-studio__amount"
                      >
                        {row.priceMode === 'custom' ? (
                          <input
                            inputMode="decimal"
                            aria-label={`${outletLabel(outlet)} price in ${currency}`}
                            value={row.price}
                            disabled={blocked || !row.assigned}
                            onChange={(event) =>
                              changeRow(outlet.id, { price: event.target.value })
                            }
                          />
                        ) : (
                          <strong>
                            {draftDefault == null
                              ? 'Set default price'
                              : formatMoney(Math.round(draftDefault), currency)}
                          </strong>
                        )}
                        <small>
                          {currency}
                          {!row.assigned
                            ? ' · Not offered'
                            : row.priceMode === 'default'
                              ? ' · Follows product'
                              : ' · Custom'}
                        </small>
                      </td>
                      <td data-label="Stock source">
                        <select
                          aria-label={`${outletLabel(outlet)} stock source`}
                          value={row.stockMode}
                          disabled={blocked || !row.assigned}
                          onChange={(event) =>
                            changeRow(outlet.id, {
                              stockMode: event.target.value as StudioOutletDraft['stockMode'],
                            })
                          }
                        >
                          <option value="shared">Shared pool</option>
                          <option value="outlet">This outlet</option>
                        </select>
                        <small>
                          {!item.stockTracked
                            ? 'Tracking is off'
                            : independent
                              ? 'Starts empty · no transfer'
                              : `${balance ? balance.onHand - balance.reserved : 0} ${item.stockUnit ?? 'unit'} available${stockLocation === 'shared' ? ' · pooled' : ''}`}
                        </small>
                      </td>
                      <td data-label="Service settings">
                        <button
                          className="ops-button"
                          type="button"
                          disabled={blocked || !row.assigned}
                          onClick={() => setServiceOutlet(outlet.id)}
                        >
                          <SlidersHorizontal aria-hidden="true" /> Edit
                        </button>
                        <small>
                          {human(row.kitchenStation)} ·{' '}
                          {row.availabilityWindows.map(human).join(', ')}
                        </small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!visibleOutlets.length && (
            <div className="ops-empty">
              <Store aria-hidden="true" />
              <h3>No matching outlets</h3>
              <p>Choose All outlets to see every available location.</p>
            </div>
          )}
          <div className="product-studio__help">
            <Info aria-hidden="true" />
            <p>
              Unassigning retains existing orders, stock and outlet settings. Shared stock is
              counted once. A price change does not reopen a paused product or transfer stock.
            </p>
          </div>
          <footer className="product-studio__savebar">
            <div>
              <strong>{dirty ? 'Unsaved outlet changes' : 'Up to date'}</strong>
              <small>Review the exact changes before publishing.</small>
            </div>
            <div>
              <button
                className="ops-button"
                type="button"
                disabled={blocked || !dirty}
                onClick={discard}
              >
                Discard
              </button>
              <button
                className="ops-button primary"
                type="button"
                disabled={blocked || !dirty}
                onClick={prepareReview}
              >
                Review changes <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </footer>
        </div>
      ) : (
        <div
          className="product-studio__surface product-studio__editor"
          onChangeCapture={() => {
            if (tab !== 'history') setEditorDirty(true);
          }}
        >
          {dirty && tab !== 'history' && (
            <p className="ops-feedback is-warning">
              Save or discard your Outlets & prices draft before editing another section.
            </p>
          )}
          <fieldset
            disabled={blocked || (dirty && tab !== 'history')}
            className="product-studio__fieldset"
          >
            {tab === 'details' && (
              <div className="dish-editor" key={savedVersion}>
                {renderDetails(item)}
              </div>
            )}
            {tab === 'stock' && <div className="dish-editor">{renderStock(item)}</div>}
            {tab === 'media' && (
              <div className="product-studio__media">
                <div>{renderThumbnail(item)}</div>
                <h3>Product gallery</h3>
                <p>
                  The cover appears on the menu. Add up to four more photos for guests to browse in
                  Quick View and item details across every assigned outlet.
                </p>
                {renderMedia(item)}
              </div>
            )}
            {tab === 'translations' && <div className="dish-editor">{renderTranslation(item)}</div>}
            {tab === 'modifiers' && <ProductModifiers item={item} />}
            {tab === 'history' && <ProductHistory item={item} />}
          </fieldset>
        </div>
      )}
      {review && (
        <StudioDialog
          title="Review product changes"
          busy={mutation.isPending}
          onClose={() => setReview(null)}
        >
          <div className="product-studio__review-intro">
            <CheckCheck aria-hidden="true" />
            <p>
              {review.changes.length} changes across this product and its outlets. Existing orders
              keep their original prices.
            </p>
          </div>
          <div className="product-studio__table-wrap">
            <table className="product-studio__review-table">
              <thead>
                <tr>
                  <th>Product / outlet</th>
                  <th>Setting</th>
                  <th>Before</th>
                  <th>After</th>
                </tr>
              </thead>
              <tbody>
                {review.changes.map((change, index) => (
                  <tr key={index}>
                    <td>{change.label}</td>
                    <td>{change.field}</td>
                    <td>{change.before}</td>
                    <td>
                      <strong>{change.after}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {review.changes.some((change) => change.field === 'Stock source') && (
            <p className="ops-feedback is-warning">
              Changing a stock source does not transfer inventory. An outlet with no balance starts
              at zero; existing reservations keep their original stock location.
            </p>
          )}
          <footer className="product-studio__dialog-actions">
            <button
              className="ops-button"
              type="button"
              disabled={mutation.isPending}
              onClick={() => setReview(null)}
            >
              Keep editing
            </button>
            <button
              className="ops-button primary"
              type="button"
              disabled={mutation.isPending || !online}
              onClick={() => mutation.mutate(review.body)}
            >
              {mutation.isPending ? 'Saving…' : 'Publish changes'}
            </button>
          </footer>
        </StudioDialog>
      )}
      {service && (
        <StudioDialog
          title={`${outletLabel(service)} service settings`}
          busy={busy}
          onClose={() => setServiceOutlet(null)}
        >
          <ServiceSettings
            outlet={service}
            row={draft.outlets[service.id]}
            onChange={(values) => changeRow(service.id, values)}
          />
          <footer className="product-studio__dialog-actions">
            <button
              className="ops-button primary"
              type="button"
              onClick={() => setServiceOutlet(null)}
            >
              Done · keep in draft
            </button>
          </footer>
        </StudioDialog>
      )}
    </section>
  );
}

function StudioDialog({
  title,
  children,
  busy,
  onClose,
}: {
  title: string;
  children: ReactNode;
  busy: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="product-studio-dialog"
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <button
          className="ops-button"
          type="button"
          disabled={busy}
          aria-label="Close dialog"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      <div className="product-studio-dialog__body">{children}</div>
    </dialog>
  );
}

function ServiceSettings({
  outlet,
  row,
  onChange,
}: {
  outlet: Outlet;
  row: StudioOutletDraft;
  onChange: (values: Partial<StudioOutletDraft>) => void;
}) {
  return (
    <div className="product-studio__service">
      <p>
        These settings apply only to {outletLabel(outlet)}. They remain drafts until you review and
        publish.
      </p>
      <label>
        Preparation station
        <select
          value={row.kitchenStation}
          onChange={(event) => onChange({ kitchenStation: event.target.value })}
        >
          {[...new Set([...stations, row.kitchenStation])].map((station) => (
            <option value={station} key={station}>
              {human(station)}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Service periods</legend>
        <div className="product-studio__dayparts">
          {[...new Set([...dayparts, ...row.availabilityWindows])].map((daypart) => (
            <label className="product-studio__check" key={daypart}>
              <input
                type="checkbox"
                checked={row.availabilityWindows.includes(daypart)}
                onChange={(event) =>
                  onChange({
                    availabilityWindows: event.target.checked
                      ? [...row.availabilityWindows, daypart]
                      : row.availabilityWindows.filter((value) => value !== daypart),
                  })
                }
              />
              {human(daypart)}
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        Position on outlet menu
        <input
          type="number"
          step="1"
          min="-100000"
          max="100000"
          value={row.sortOrder}
          onChange={(event) => onChange({ sortOrder: event.target.value })}
        />
      </label>
      <label className="product-studio__check">
        <input
          type="checkbox"
          checked={row.featured}
          onChange={(event) => onChange({ featured: event.target.checked })}
        />
        Featured on this outlet’s menu
      </label>
    </div>
  );
}

type ProductAudit = {
  id: string;
  createdAt: string;
  actorId: string | null;
  action: string;
  before: unknown;
  after: unknown;
};
function ProductHistory({ item }: { item: MenuItem }) {
  const { savedVersion, currentProperty } = useWorkspace();
  const query = useQuery({
    queryKey: ['product-history', item.id, item.revision, savedVersion],
    queryFn: ({ signal }) =>
      api<ProductAudit[]>(`/api/v1/admin/menu-items/${item.id}/history`, { signal }),
  });
  return (
    <section>
      <div className="product-studio__section-title">
        <History aria-hidden="true" />
        <div>
          <h3>Product change history</h3>
          <p>Recorded changes to this product and its outlet settings.</p>
        </div>
      </div>
      <QueryNotice query={query} label="Product history" />
      {query.data && !query.data.length && <p className="ops-empty">No recorded changes yet.</p>}
      <ol className="product-studio__history">
        {query.data?.map((entry) => (
          <li key={entry.id}>
            <div>
              <strong>{human(entry.action.replaceAll('.', ' · '))}</strong>
              <time dateTime={entry.createdAt}>
                {new Date(entry.createdAt).toLocaleString(undefined, {
                  timeZone: currentProperty.timeZone,
                })}
              </time>
            </div>
            <small>{entry.actorId ? `Staff ${entry.actorId}` : 'System'}</small>
            <details>
              <summary>View recorded changes</summary>
              <div className="product-studio__history-values">
                <div>
                  <h4>Before</h4>
                  <pre>{JSON.stringify(entry.before, null, 2) ?? 'No previous value'}</pre>
                </div>
                <div>
                  <h4>After</h4>
                  <pre>{JSON.stringify(entry.after, null, 2) ?? 'No new value'}</pre>
                </div>
              </div>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ProductModifiers({ item }: { item: MenuItem }) {
  const { currentProperty, mutate } = useWorkspace();
  const [showForm, setShowForm] = useState(false),
    [error, setError] = useState('');
  const [options, setOptions] = useState([{ name: '', price: '0.00', allergens: [] as string[] }]);
  const online = useOnline();
  return (
    <section>
      <div className="product-studio__section-title">
        <Layers3 aria-hidden="true" />
        <div>
          <h3>Modifier groups</h3>
          <p>Choices and extras shared by this product across its outlets.</p>
        </div>
        <button className="ops-button" type="button" onClick={() => setShowForm(!showForm)}>
          <Plus aria-hidden="true" /> Add modifier group
        </button>
      </div>
      <div className="product-studio__modifier-groups">
        {item.modifierGroups?.map((group) => (
          <article key={group.id}>
            <h4>{group.nameI18n.en ?? Object.values(group.nameI18n)[0]}</h4>
            <p>
              {group.type === 'single' ? 'Single choice' : 'Multiple choices'} · Minimum {group.min}{' '}
              · Maximum {group.max ?? 'not limited'}
            </p>
            <ul>
              {group.options.map((option) => (
                <li key={option.id}>
                  <span>{option.nameI18n.en ?? Object.values(option.nameI18n)[0]}</span>
                  <strong>
                    {formatMoney(option.priceDeltaMinor, currentProperty.baseCurrency)}
                  </strong>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      {!item.modifierGroups?.length && (
        <p className="ops-empty">No modifier groups are configured for this product.</p>
      )}
      {showForm && (
        <form
          className="product-studio__modifier-form"
          onSubmit={(event) => {
            event.preventDefault();
            setError('');
            try {
              const form = new FormData(event.currentTarget);
              const parsed = CreateModifierGroupSchema.safeParse({
                nameI18n: { en: String(form.get('name') ?? '').trim() },
                type: form.get('type'),
                min: Number(form.get('min')),
                ...(form.get('max') ? { max: Number(form.get('max')) } : {}),
                options: options.map((option) => ({
                  nameI18n: { en: option.name.trim() },
                  priceDeltaMinor: parseProductPrice(option.price, 'Option price'),
                  allergenTags: option.allergens,
                })),
              });
              if (!parsed.success)
                throw new Error(parsed.error.issues.map((issue) => issue.message).join(' '));
              mutate.mutate(
                { path: `/api/v1/admin/menu-items/${item.id}/modifiers`, body: parsed.data },
                {
                  onSuccess: () => {
                    setShowForm(false);
                    setOptions([{ name: '', price: '0.00', allergens: [] }]);
                  },
                },
              );
            } catch (failure) {
              setError(failure instanceof Error ? failure.message : 'Check the modifier choices.');
            }
          }}
        >
          <div className="catalog-form">
            <label>
              Group name
              <input
                name="name"
                required
                maxLength={120}
                placeholder="For example, serving preference"
              />
            </label>
            <label>
              Selection type
              <select name="type">
                <option value="single">Single choice</option>
                <option value="multiple">Multiple choices</option>
              </select>
            </label>
            <label>
              Minimum choices
              <input name="min" type="number" min="0" defaultValue="0" required />
            </label>
            <label>
              Maximum choices
              <input name="max" type="number" min="1" placeholder="Optional" />
            </label>
          </div>
          {options.map((option, index) => (
            <fieldset key={index}>
              <legend>Choice {index + 1}</legend>
              <div className="catalog-form">
                <label>
                  Choice name
                  <input
                    value={option.name}
                    required
                    maxLength={120}
                    onChange={(event) =>
                      setOptions((old) =>
                        old.map((entry, i) =>
                          i === index ? { ...entry, name: event.target.value } : entry,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  Additional price ({currentProperty.baseCurrency})
                  <input
                    inputMode="decimal"
                    value={option.price}
                    required
                    onChange={(event) =>
                      setOptions((old) =>
                        old.map((entry, i) =>
                          i === index ? { ...entry, price: event.target.value } : entry,
                        ),
                      )
                    }
                  />
                </label>
              </div>
              {currentProperty.allergensEnabled !== false && (
                <div className="product-studio__dayparts">
                  {currentProperty.allergenTags.map((tag) => (
                    <label className="product-studio__check" key={tag}>
                      <input
                        type="checkbox"
                        checked={option.allergens.includes(tag)}
                        onChange={(event) =>
                          setOptions((old) =>
                            old.map((entry, i) =>
                              i === index
                                ? {
                                    ...entry,
                                    allergens: event.target.checked
                                      ? [...entry.allergens, tag]
                                      : entry.allergens.filter((value) => value !== tag),
                                  }
                                : entry,
                            ),
                          )
                        }
                      />
                      {human(tag)}
                    </label>
                  ))}
                </div>
              )}
              <button
                className="ops-button"
                type="button"
                disabled={options.length === 1}
                onClick={() => setOptions((old) => old.filter((_, i) => i !== index))}
              >
                Remove choice
              </button>
            </fieldset>
          ))}
          <button
            className="ops-button"
            type="button"
            disabled={options.length >= 30}
            onClick={() =>
              setOptions((old) => [...old, { name: '', price: '0.00', allergens: [] }])
            }
          >
            <Plus aria-hidden="true" /> Add choice
          </button>
          {error && (
            <p className="ops-feedback is-error" role="alert">
              {error}
            </p>
          )}
          <button
            className="ops-button primary"
            disabled={mutate.isPending || !online}
            type="submit"
          >
            Save modifier group
          </button>
        </form>
      )}
    </section>
  );
}
