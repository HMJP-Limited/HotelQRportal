import { useWorkspace } from './context.js';
import { Panel, Drawer, ConfirmButton, Empty, Search, formatMoney } from './ui.js';
import { useState } from 'react';

export function OutletMenuPage() {
  const { outletId, currentProperty, menuItems, outletMenu, mutate, submit } = useWorkspace();
  const [search, setSearch] = useState('');
  const unbound = (menuItems.data ?? []).filter(
    (item) =>
      item.isActive !== false &&
      !(outletMenu.data ?? []).some((binding) => binding.menuItemId === item.id),
  );
  return (
    <Panel title="Outlet menu" subtitle={`${outletMenu.data?.length ?? 0} dishes on this menu`}>
      <div className="management-toolbar">
        <Search value={search} onChange={setSearch} label="Search menu" />
        <Drawer title="Add dish to outlet" trigger="Add dish" disabled={!unbound.length}>
          {' '}
          <form
            className="compact-form"
            onSubmit={submit((form) =>
              mutate.mutate({
                path: '/api/v1/admin/outlet-menu',
                body: {
                  outletId,
                  menuItemId: form.get('menuItemId'),
                  priceMinor: Math.round(Number(form.get('price')) * 100),
                  currency: currentProperty?.baseCurrency ?? 'NGN',
                  availabilityWindows: [form.get('daypart')],
                  sortOrder: 0,
                  featured: form.get('featured') === 'on',
                  kitchenStation: form.get('kitchenStation'),
                },
              }),
            )}
          >
            <label>
              Dish
              <select name="menuItemId" required>
                {unbound.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.baseNameI18n.en}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Menu price ({currentProperty?.baseCurrency ?? 'NGN'} · base currency)
              <input name="price" type="number" min="0" step="0.01" required />
            </label>
            <label>
              Daypart
              <select name="daypart">
                <option value="all_day">All day</option>
                <option value="breakfast">Breakfast</option>
                <option value="lunch">Lunch</option>
                <option value="dinner">Dinner</option>
                <option value="late_night">Late night</option>
              </select>
            </label>
            <label className="check-label">
              <input type="checkbox" name="featured" /> Featured
            </label>
            <label>
              Kitchen station
              <select name="kitchenStation" defaultValue="general">
                <option value="general">General</option>
                <option value="hot">Hot kitchen</option>
                <option value="cold">Cold kitchen</option>
                <option value="bar">Bar</option>
                <option value="pastry">Pastry</option>
              </select>
            </label>
            <button disabled={!outletId || unbound.length === 0 || mutate.isPending}>
              Add to outlet
            </button>
          </form>
        </Drawer>
      </div>
      {!outletMenu.data?.length && (
        <Empty>Add a dish from the library and set its price to publish an outlet menu.</Empty>
      )}
      {outletMenu.data?.length &&
      !outletMenu.data.some((binding) =>
        (binding.menuItem.baseNameI18n.en ?? '').toLowerCase().includes(search.toLowerCase()),
      ) ? (
        <Empty>No dishes match your search.</Empty>
      ) : null}
      <ul className="record-list">
        {(outletMenu.data ?? [])
          .filter((binding) =>
            (binding.menuItem.baseNameI18n.en ?? '').toLowerCase().includes(search.toLowerCase()),
          )
          .map((binding) => (
            <li key={binding.id}>
              <div className="bound-item merchandising-item">
                <div>
                  <strong>{binding.menuItem.baseNameI18n.en}</strong>
                  <span>{formatMoney(binding.priceMinor, binding.currency)}</span>
                </div>
                <div className="management-row-actions">
                  <Drawer
                    title={`Edit ${binding.menuItem.baseNameI18n.en}`}
                    trigger="Edit price & availability"
                  >
                    <form
                      className="catalog-form"
                      onSubmit={submit((form) =>
                        mutate.mutate({
                          path: `/api/v1/admin/outlet-menu/${binding.id}`,
                          method: 'PUT',
                          body: {
                            priceMinor: Math.round(Number(form.get('price')) * 100),
                            kitchenStation: form.get('kitchenStation'),
                            isAvailable: form.get('available') === 'on',
                            featured: form.get('featured') === 'on',
                            availabilityWindows: form.getAll('dayparts'),
                          },
                        }),
                      )}
                    >
                      <label>
                        Price ({binding.currency})
                        <input
                          name="price"
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={binding.priceMinor / 100}
                          required
                        />
                      </label>
                      <label>
                        Kitchen station
                        <select name="kitchenStation" defaultValue={binding.kitchenStation}>
                          {['general', 'hot', 'cold', 'bar', 'pastry'].map((station) => (
                            <option key={station} value={station}>
                              {station}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="check-label">
                        <input
                          name="available"
                          type="checkbox"
                          defaultChecked={binding.isAvailable}
                        />
                        Available to guests
                      </label>
                      <label className="check-label">
                        <input name="featured" type="checkbox" defaultChecked={binding.featured} />
                        Featured
                      </label>
                      <fieldset className="span-2">
                        <legend>Availability</legend>
                        <div className="check-row">
                          {['all_day', 'breakfast', 'lunch', 'dinner', 'late_night'].map(
                            (daypart) => (
                              <label key={daypart}>
                                <input
                                  name="dayparts"
                                  type="checkbox"
                                  value={daypart}
                                  defaultChecked={binding.availabilityWindows?.includes(daypart)}
                                />
                                {daypart.replaceAll('_', ' ')}
                              </label>
                            ),
                          )}
                        </div>
                      </fieldset>
                      <button disabled={mutate.isPending}>Save menu item</button>
                    </form>
                  </Drawer>
                  <ConfirmButton
                    title={`Remove ${binding.menuItem.baseNameI18n.en} from this outlet?`}
                    description="The dish will remain in the shared library. Existing orders are preserved."
                    action={() =>
                      mutate.mutate({
                        path: `/api/v1/admin/outlet-menu/${binding.id}`,
                        method: 'DELETE',
                      })
                    }
                  />
                </div>
              </div>
              <Drawer
                title={`Promotions & recommendations: ${binding.menuItem.baseNameI18n.en}`}
                trigger="Promotions & recommendations"
                closeOnSave={false}
              >
                <form
                  className="compact-form"
                  onSubmit={submit((form) => {
                    const startsAt = String(form.get('startsAt') ?? '');
                    const endsAt = String(form.get('endsAt') ?? '');
                    mutate.mutate({
                      path: `/api/v1/admin/outlet-menu/${binding.id}/promotions`,
                      body: {
                        nameI18n: { en: form.get('name') },
                        priceMinor: Math.round(Number(form.get('price')) * 100),
                        startsAt: startsAt ? new Date(startsAt).toISOString() : null,
                        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
                        daysOfWeek: form.getAll('days').map(Number),
                        dailyStart: form.get('dailyStart') || null,
                        dailyEnd: form.get('dailyEnd') || null,
                        priority: 0,
                        isActive: true,
                      },
                    });
                  })}
                >
                  <strong>Add promotion</strong>
                  <label>
                    Name
                    <input name="name" placeholder="Happy hour" required />
                  </label>
                  <label>
                    Promo price ({binding.currency})
                    <input
                      name="price"
                      type="number"
                      min="0"
                      max={Math.max(0, binding.priceMinor / 100 - 0.01)}
                      step="0.01"
                      required
                    />
                  </label>
                  <div className="inline-form">
                    <label>
                      Daily start
                      <input name="dailyStart" type="time" />
                    </label>
                    <label>
                      Daily end
                      <input name="dailyEnd" type="time" />
                    </label>
                  </div>
                  <fieldset>
                    <legend>Recurring days (none means every day)</legend>
                    <div className="check-row">
                      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, index) => (
                        <label key={day}>
                          <input type="checkbox" name="days" value={index} /> {day}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="inline-form">
                    <label>
                      Starts (optional)
                      <input name="startsAt" type="datetime-local" />
                    </label>
                    <label>
                      Ends (optional)
                      <input name="endsAt" type="datetime-local" />
                    </label>
                  </div>
                  <button disabled={mutate.isPending}>Add promotion</button>
                </form>
                <ul className="record-list compact-records">
                  {binding.promotions.map((promotion) => (
                    <li key={promotion.id}>
                      <div>
                        <strong>{promotion.nameI18n.en ?? 'Promotion'}</strong>
                        <span>
                          {formatMoney(promotion.priceMinor, binding.currency)}
                          {promotion.dailyStart
                            ? ` · ${promotion.dailyStart}–${promotion.dailyEnd}`
                            : ' · all day'}
                        </span>
                      </div>
                      <ConfirmButton
                        title="Delete promotion?"
                        label="Delete"
                        description="This promotion will no longer apply to new orders."
                        action={() =>
                          mutate.mutate({
                            path: `/api/v1/admin/promotions/${promotion.id}`,
                            method: 'DELETE',
                          })
                        }
                      />
                    </li>
                  ))}
                </ul>
                <form
                  className="inline-form"
                  onSubmit={submit((form) =>
                    mutate.mutate({
                      path: `/api/v1/admin/outlet-menu/${binding.id}/recommendations`,
                      body: {
                        targetOutletMenuItemId: form.get('targetId'),
                        type: form.get('type'),
                        sortOrder: binding.recommendationsFrom.length,
                      },
                    }),
                  )}
                >
                  <select name="targetId" aria-label="Recommended item" required>
                    <option value="">Recommend item…</option>
                    {(outletMenu.data ?? [])
                      .filter((candidate) => candidate.id !== binding.id)
                      .map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.menuItem.baseNameI18n.en}
                        </option>
                      ))}
                  </select>
                  <select name="type" aria-label="Recommendation type">
                    <option value="cross_sell">Pairs well</option>
                    <option value="upsell">Upgrade</option>
                  </select>
                  <button disabled={(outletMenu.data?.length ?? 0) < 2}>Add</button>
                </form>
                <div className="token-cloud recommendation-tokens">
                  {binding.recommendationsFrom.map((recommendation) => (
                    <button
                      key={recommendation.id}
                      onClick={() =>
                        mutate.mutate({
                          path: `/api/v1/admin/recommendations/${recommendation.id}`,
                          method: 'DELETE',
                        })
                      }
                      title="Remove recommendation"
                    >
                      {recommendation.type === 'upsell' ? 'Upgrade' : 'Pairs'}:{' '}
                      {recommendation.target.menuItem.baseNameI18n.en} ×
                    </button>
                  ))}
                </div>
              </Drawer>
            </li>
          ))}
      </ul>
    </Panel>
  );
}
