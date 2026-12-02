import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { BadgePercent, ChefHat, Star, Utensils } from 'lucide-react';
import {
  BindOutletMenuItemSchema,
  UpdateOutletMenuItemSchema,
  CreatePromotionSchema,
  CreateMenuRecommendationSchema,
} from '@hotelqr/contracts';
import { useWorkspace } from './context.js';
import { Drawer, ConfirmButton } from './ui.js';
import type { OutletMenuItem } from './types.js';
import {
  Badge,
  Empty,
  Panel,
  SearchField,
  Summary,
  human,
  minor,
  money,
  useList,
  useOnline,
} from '../operations/ui.js';
const stations = ['general', 'hot', 'cold', 'bar', 'pastry'],
  dayparts = ['all_day', 'breakfast', 'lunch', 'dinner', 'late_night'];
const nameOf = (binding: OutletMenuItem) =>
  binding.menuItem.baseNameI18n.en ??
  Object.values(binding.menuItem.baseNameI18n)[0] ??
  'Untitled product';
const explain = (e: unknown) =>
  e instanceof Error && 'issues' in e
    ? (e as Error & { issues: Array<{ message: string }> }).issues.map((i) => i.message).join(' ')
    : e instanceof Error
      ? e.message
      : 'Check the entered values.';
export function OutletMenuPage() {
  const { outletId, currentProperty, currentOutlet, outletMenu, menuItems, mutate } =
      useWorkspace(),
    online = useOnline();
  const [availability, setAvailability] = useState('all'),
    [station, setStation] = useState('all'),
    [featured, setFeatured] = useState(false),
    [sort, setSort] = useState('order');
  const records = (outletMenu.data ?? []).filter(
      (binding) =>
        binding.menuItem.catalogAssignmentMode !== 'selected' ||
        binding.menuItem.catalogOutletIds?.includes(outletId),
    ),
    unbound = (menuItems.data ?? []).filter(
      (p) =>
        p.isActive !== false &&
        (!p.catalogOutletId || p.catalogOutletId === outletId) &&
        (p.catalogAssignmentMode !== 'selected' || p.catalogOutletIds?.includes(outletId)) &&
        !records.some((b) => b.menuItemId === p.id),
    );
  const list = useList(
    records,
    (b) =>
      [
        ...Object.values(b.menuItem.baseNameI18n),
        b.menuItem.sku,
        b.kitchenStation,
        ...b.availabilityWindows,
      ].join(' '),
    (b) =>
      (availability === 'all' || b.isAvailable === (availability === 'available')) &&
      (station === 'all' || b.kitchenStation === station) &&
      (!featured || b.featured),
    sort === 'name'
      ? (a, b) => nameOf(a).localeCompare(nameOf(b))
      : sort === 'price'
        ? (a, b) => a.priceMinor - b.priceMinor
        : undefined,
  );
  const blocked = !online || outletMenu.isError || menuItems.isError || mutate.isPending;
  return (
    <>
      <Summary
        items={[
          {
            label: 'Menu products',
            value: records.length,
            detail: currentOutlet?.nameI18n.en ?? 'Selected outlet',
            icon: <Utensils />,
          },
          {
            label: 'Available to guests',
            value: records.filter((b) => b.isAvailable).length,
            detail: 'Subject to service and stock availability',
            icon: <ChefHat />,
          },
          {
            label: 'Featured products',
            value: records.filter((b) => b.featured).length,
            detail: 'Highlighted on this outlet’s menu',
            icon: <Star />,
          },
          {
            label: 'Enabled promotions',
            value: records.reduce((s, b) => s + b.promotions.filter((p) => p.isActive).length, 0),
            detail: 'Promotion dates and windows still apply',
            icon: <BadgePercent />,
          },
        ]}
      />
      <Panel
        title="Menu workspace"
        description={`Prices use ${currentProperty.baseCurrency}. Control outlet prices, stations, dayparts and merchandising without changing other outlets.`}
        actions={
          <Drawer
            title="Add dish to outlet"
            trigger="Add dish"
            modern
            disabled={blocked || !unbound.length}
          >
            <BindingForm unbound={unbound} />
          </Drawer>
        }
      >
        <div className="ops-toolbar">
          <SearchField label="Search menu" value={list.search} onChange={list.setSearch} />
          <label>
            Menu availability
            <select
              value={availability}
              onChange={(e) => {
                setAvailability(e.target.value);
                list.reset();
              }}
            >
              <option value="all">All products</option>
              <option value="available">Available</option>
              <option value="unavailable">Unavailable</option>
            </select>
          </label>
          <label>
            Kitchen station filter
            <select
              value={station}
              onChange={(e) => {
                setStation(e.target.value);
                list.reset();
              }}
            >
              <option value="all">All stations</option>
              {stations.map((s) => (
                <option key={s} value={s}>
                  {human(s)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Menu sort
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="order">Menu order</option>
              <option value="name">Name · A–Z</option>
              <option value="price">Price · lowest</option>
            </select>
          </label>
          <label className="ops-inline-check">
            <input
              type="checkbox"
              checked={featured}
              onChange={(e) => {
                setFeatured(e.target.checked);
                list.reset();
              }}
            />
            Featured only
          </label>
        </div>
        {!unbound.length && (
          <p className="ops-help">
            All eligible library products are already on this menu. Add new products in the{' '}
            <Link to="/management/dishes">Product Catalogue</Link>.
          </p>
        )}
        <ul className="ops-card-grid menu-card-grid">
          {list.rows.map((b) => (
            <li className="ops-card menu-product-card" key={b.id}>
              <header>
                <div>
                  <span className="ops-badge">{human(b.kitchenStation)}</span>
                  {b.featured && <span className="ops-badge">Featured</span>}
                </div>
                <Badge value={b.isAvailable ? 'active' : 'inactive'} />
              </header>
              <div>
                <h3>{nameOf(b)}</h3>
                <small>
                  {b.menuItem.sku} ·{' '}
                  {b.menuItem.isActive === false ? 'Inactive library product' : 'Outlet menu item'}
                </small>
              </div>
              <strong className="menu-price">{money(b.priceMinor, b.currency)}</strong>
              <dl>
                <div>
                  <dt>Dayparts</dt>
                  <dd>
                    {b.availabilityWindows.length
                      ? b.availabilityWindows.map(human).join(', ')
                      : 'No dayparts configured'}
                  </dd>
                </div>
                <div>
                  <dt>Merchandising</dt>
                  <dd>
                    {b.promotions.length} promotions · {b.recommendationsFrom.length}{' '}
                    recommendations
                  </dd>
                </div>
              </dl>
              <p className="ops-note">
                {b.menuItem.catalogManaged
                  ? 'Saving a price here creates or updates this outlet’s price override. The shared product price is retained.'
                  : 'This price and availability apply to the selected outlet.'}
              </p>
              <footer>
                <a
                  className="ops-button"
                  href={`/management/dishes?product=${encodeURIComponent(b.menuItemId)}`}
                >
                  Open Product Studio
                </a>
                <Drawer
                  title={`Edit ${nameOf(b)}`}
                  trigger="Edit price & availability"
                  modern
                  disabled={blocked}
                >
                  <BindingForm binding={b} unbound={unbound} />
                </Drawer>
                <Drawer
                  title={`Promotions & recommendations: ${nameOf(b)}`}
                  trigger="Promotions & recommendations"
                  modern
                  closeOnSave={false}
                  disabled={blocked}
                >
                  <Merchandising binding={b} records={records} />
                </Drawer>
                <ConfirmButton
                  modern
                  disabled={blocked}
                  title={`Remove ${nameOf(b)} from this outlet?`}
                  description="The shared product and existing orders are retained. If a cart still references this item, the server makes it unavailable instead of removing it."
                  action={() =>
                    mutate.mutate({ path: `/api/v1/admin/outlet-menu/${b.id}`, method: 'DELETE' })
                  }
                />
              </footer>
            </li>
          ))}
        </ul>
        {!list.rows.length && (
          <Empty title={records.length ? 'No matching menu products' : 'No menu products yet'}>
            {records.length
              ? 'Change your search or filters.'
              : 'Add an eligible product from the library and set its outlet price to get started.'}
          </Empty>
        )}
        {list.pager}
      </Panel>
    </>
  );
}
function BindingForm({
  binding,
  unbound,
}: {
  binding?: OutletMenuItem;
  unbound: Array<{ id: string; baseNameI18n: Record<string, string> }>;
}) {
  const { outletId, currentProperty, mutate } = useWorkspace(),
    online = useOnline();
  const [error, setError] = useState('');
  return (
    <form
      className="catalog-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (mutate.isPending || !navigator.onLine) return;
        setError('');
        const f = new FormData(e.currentTarget);
        try {
          const availabilityWindows = f.getAll('dayparts').map(String);
          if (!availabilityWindows.length) throw new Error('Choose at least one daypart.');
          const values = {
            priceMinor: minor(f.get('price'), true),
            kitchenStation: f.get('kitchenStation'),
            availabilityWindows,
            featured: f.get('featured') === 'on',
            sortOrder: Number(f.get('sortOrder')),
          };
          const body = binding
            ? UpdateOutletMenuItemSchema.parse({
                ...values,
                isAvailable: f.get('available') === 'on',
              })
            : BindOutletMenuItemSchema.parse({
                ...values,
                outletId,
                menuItemId: f.get('menuItemId'),
                currency: currentProperty.baseCurrency,
              });
          mutate.mutate({
            path: `/api/v1/admin/outlet-menu${binding ? '/' + binding.id : ''}`,
            method: binding ? 'PUT' : 'POST',
            body,
          });
        } catch (e) {
          setError(explain(e));
        }
      }}
    >
      <p>
        {binding ? nameOf(binding) : 'Choose an eligible library product.'} ·{' '}
        {binding?.currency ?? currentProperty.baseCurrency}. Outlet prices are saved in minor units.
      </p>
      {!binding && (
        <label>
          Dish
          <select name="menuItemId" required>
            {unbound.map((p) => (
              <option key={p.id} value={p.id}>
                {p.baseNameI18n.en ?? Object.values(p.baseNameI18n)[0]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Price ({binding?.currency ?? currentProperty.baseCurrency})
        <input
          name="price"
          type="number"
          min="0"
          max="20000000"
          step="0.01"
          defaultValue={binding ? (binding.priceMinor / 100).toFixed(2) : ''}
          required
        />
      </label>
      <label>
        Kitchen station
        <select name="kitchenStation" defaultValue={binding?.kitchenStation ?? 'general'}>
          {stations.map((s) => (
            <option key={s} value={s}>
              {human(s)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Menu position
        <input
          name="sortOrder"
          type="number"
          min="-10000"
          max="10000"
          step="1"
          defaultValue={binding?.sortOrder ?? 0}
          required
        />
      </label>
      {binding && (
        <label className="check-label">
          <input type="checkbox" name="available" defaultChecked={binding.isAvailable} />
          Available to guests
        </label>
      )}
      <label className="check-label">
        <input type="checkbox" name="featured" defaultChecked={binding?.featured ?? false} />
        Featured
      </label>
      <fieldset className="span-2">
        <legend>Daypart availability</legend>
        <div className="ops-check-grid">
          {dayparts.map((d) => (
            <label key={d}>
              <input
                type="checkbox"
                name="dayparts"
                value={d}
                defaultChecked={(binding?.availabilityWindows ?? ['all_day']).includes(d)}
              />
              {human(d)}
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p className="ops-feedback is-error" role="alert">
          {error}
        </p>
      )}
      <button disabled={mutate.isPending || !online}>
        {binding ? 'Save menu item' : 'Add to outlet'}
      </button>
    </form>
  );
}
function Merchandising({
  binding,
  records,
}: {
  binding: OutletMenuItem;
  records: OutletMenuItem[];
}) {
  const { mutate, currentProperty } = useWorkspace(),
    online = useOnline(),
    [view, setView] = useState('promotions');
  return (
    <>
      <div
        className="ops-actions ops-destination-switch"
        role="group"
        aria-label="Merchandising view"
      >
        <button
          className="ops-button"
          aria-pressed={view === 'promotions'}
          onClick={() => setView('promotions')}
        >
          Promotions
        </button>
        <button
          className="ops-button"
          aria-pressed={view === 'recommendations'}
          onClick={() => setView('recommendations')}
        >
          Recommendations
        </button>
      </div>
      <p>
        Promotion daily windows use {currentProperty.timeZone}. Optional start/end timestamps are
        entered in this device’s timezone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).
      </p>
      {view === 'promotions' ? (
        <>
          <Drawer
            title="New promotion"
            modern
            disabled={!online || mutate.isPending || binding.priceMinor <= 0}
          >
            <PromotionForm binding={binding} />
          </Drawer>
          <h3>Saved promotions</h3>
          <ul className="ops-records">
            {binding.promotions.map((p) => (
              <li key={p.id}>
                <div>
                  <strong>
                    {p.nameI18n.en ?? Object.values(p.nameI18n)[0]} ·{' '}
                    {money(p.priceMinor, binding.currency)}
                  </strong>
                  <small>
                    {p.dailyStart ? `${p.dailyStart}–${p.dailyEnd}` : 'All day'} ·{' '}
                    {p.daysOfWeek.length
                      ? p.daysOfWeek
                          .map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d])
                          .join(', ')
                      : 'Every day'}{' '}
                    · {p.isActive ? 'Enabled' : 'Paused'}
                  </small>
                  <small>
                    {p.startsAt ? new Date(p.startsAt).toLocaleString() : 'No start limit'} –{' '}
                    {p.endsAt ? new Date(p.endsAt).toLocaleString() : 'No end limit'}
                  </small>
                </div>
                <ConfirmButton
                  modern
                  disabled={!online || mutate.isPending}
                  title="Delete promotion?"
                  label="Delete"
                  description="This promotion will no longer apply to new orders."
                  action={() =>
                    mutate.mutate({ path: `/api/v1/admin/promotions/${p.id}`, method: 'DELETE' })
                  }
                />
              </li>
            ))}
          </ul>
          {!binding.promotions.length && (
            <Empty title="No promotions configured">
              Add a lower promotional price with optional date and daily windows.
            </Empty>
          )}
        </>
      ) : (
        <>
          <Drawer
            title="New recommendation"
            modern
            disabled={
              !online ||
              mutate.isPending ||
              records.filter(
                (c) =>
                  c.id !== binding.id &&
                  c.isAvailable &&
                  c.menuItem.isActive !== false &&
                  !binding.recommendationsFrom.some((r) => r.target.id === c.id),
              ).length === 0
            }
          >
            <RecommendationForm binding={binding} records={records} />
          </Drawer>
          <h3>Saved recommendations</h3>
          <ul className="ops-records">
            {binding.recommendationsFrom.map((r) => (
              <li key={r.id}>
                <div>
                  <strong>{r.target.menuItem.baseNameI18n.en ?? 'Recommended product'}</strong>
                  <small>{r.type === 'upsell' ? 'Upgrade' : 'Pairs well'}</small>
                </div>
                <ConfirmButton
                  modern
                  disabled={!online || mutate.isPending}
                  title="Remove recommendation?"
                  description="This pairing will no longer be suggested for new orders."
                  action={() =>
                    mutate.mutate({
                      path: `/api/v1/admin/recommendations/${r.id}`,
                      method: 'DELETE',
                    })
                  }
                />
              </li>
            ))}
          </ul>
          {!binding.recommendationsFrom.length && (
            <Empty title="No recommendations yet">
              Pair this item with another eligible product in the same outlet.
            </Empty>
          )}
        </>
      )}
    </>
  );
}
function PromotionForm({ binding }: { binding: OutletMenuItem }) {
  const { mutate } = useWorkspace(),
    online = useOnline(),
    [error, setError] = useState('');
  return (
    <form
      className="catalog-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (mutate.isPending || !navigator.onLine) return;
        setError('');
        const f = new FormData(e.currentTarget),
          s = String(f.get('startsAt') ?? ''),
          end = String(f.get('endsAt') ?? '');
        try {
          const priceMinor = minor(f.get('price'), true);
          if (priceMinor >= binding.priceMinor)
            throw new Error('Promotion price must be below the current menu price.');
          const body = CreatePromotionSchema.parse({
            nameI18n: { en: String(f.get('name')).trim() },
            priceMinor,
            dailyStart: f.get('dailyStart') || null,
            dailyEnd: f.get('dailyEnd') || null,
            startsAt: s ? new Date(s).toISOString() : null,
            endsAt: end ? new Date(end).toISOString() : null,
            daysOfWeek: f.getAll('days').map(Number),
            priority: Number(f.get('priority')),
            isActive: true,
          });
          mutate.mutate({ path: `/api/v1/admin/outlet-menu/${binding.id}/promotions`, body });
        } catch (e) {
          setError(explain(e));
        }
      }}
    >
      <h3 className="span-2">Add promotion</h3>
      <label>
        Promotion name
        <input name="name" required maxLength={200} />
      </label>
      <label>
        Promo price ({binding.currency})
        <input
          name="price"
          type="number"
          min="0"
          step="0.01"
          max={Math.max(0, binding.priceMinor / 100 - 0.01)}
          required
        />
      </label>
      <label>
        Daily start
        <input name="dailyStart" type="time" />
      </label>
      <label>
        Daily end
        <input name="dailyEnd" type="time" />
      </label>
      <label>
        Starts (device time)
        <input name="startsAt" type="datetime-local" />
      </label>
      <label>
        Ends (device time)
        <input name="endsAt" type="datetime-local" />
      </label>
      <label>
        Priority
        <input
          name="priority"
          type="number"
          min="-1000"
          max="1000"
          step="1"
          defaultValue={0}
          required
        />
      </label>
      <fieldset className="span-2">
        <legend>Recurring days · none means every day</legend>
        <div className="ops-check-grid">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => (
            <label key={d}>
              <input type="checkbox" name="days" value={i} />
              {d}
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p className="ops-feedback is-error" role="alert">
          {error}
        </p>
      )}
      <button disabled={!online || mutate.isPending || binding.priceMinor <= 0}>
        Add promotion
      </button>
      {binding.priceMinor <= 0 && <p>A free item cannot have a lower promotional price.</p>}
    </form>
  );
}
function RecommendationForm({
  binding,
  records,
}: {
  binding: OutletMenuItem;
  records: OutletMenuItem[];
}) {
  const { mutate } = useWorkspace(),
    online = useOnline(),
    [error, setError] = useState(''),
    candidates = records.filter(
      (b) =>
        b.id !== binding.id &&
        b.isAvailable &&
        b.menuItem.isActive !== false &&
        !binding.recommendationsFrom.some((r) => r.target.id === b.id),
    );
  return (
    <form
      className="catalog-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!navigator.onLine || mutate.isPending) return;
        setError('');
        const f = new FormData(e.currentTarget);
        try {
          const body = CreateMenuRecommendationSchema.parse({
            targetOutletMenuItemId: f.get('targetId'),
            type: f.get('type'),
            sortOrder: binding.recommendationsFrom.length,
          });
          mutate.mutate({ path: `/api/v1/admin/outlet-menu/${binding.id}/recommendations`, body });
        } catch (e) {
          setError(explain(e));
        }
      }}
    >
      <label>
        Recommended item
        <select name="targetId" required>
          <option value="">Choose a product</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {nameOf(c)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Recommendation type
        <select name="type">
          <option value="cross_sell">Pairs well</option>
          <option value="upsell">Upgrade</option>
        </select>
      </label>
      {error && (
        <p className="ops-feedback is-error" role="alert">
          {error}
        </p>
      )}
      <button disabled={!online || mutate.isPending || !candidates.length}>
        Add recommendation
      </button>
      {!candidates.length && (
        <p>
          No additional available products can be recommended. Existing pairings are listed below.
        </p>
      )}
    </form>
  );
}
