import { ProductCatalogue } from './catalogue.js';
import type { CatalogueGroup } from './catalogue-groups.js';
import { useState } from 'react';
import { LanguageTagSchema } from '@hotelqr/contracts';
import { useWorkspace } from './context.js';
import { Panel, Drawer, ConfirmButton, Search, Empty, defaultDayparts } from './ui.js';
import type { Outlet, Room, Table, MenuItem } from './types.js';

const outletTypes = ['in_room_dining', 'restaurant', 'lobby_bar', 'pool_bar', 'spa'];
const label = (text: string) => text.replaceAll('_', ' ');
function useRecords<T>(records: T[], match: (record: T) => string) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const filtered = records.filter((record) =>
    match(record).toLowerCase().includes(search.toLowerCase()),
  );
  const last = Math.max(0, Math.ceil(filtered.length / 20) - 1),
    current = Math.min(page, last);
  return {
    search,
    setSearch: (value: string) => {
      setSearch(value);
      setPage(0);
    },
    rows: filtered.slice(current * 20, current * 20 + 20),
    total: filtered.length,
    pager: (
      <div className="management-pagination">
        <span>
          {filtered.length} {filtered.length === 1 ? 'result' : 'results'} · Page {current + 1} of{' '}
          {last + 1}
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
    ),
  };
}
export function OutletsPage() {
  const { outlets } = useWorkspace();
  const list = useRecords(
    outlets.data ?? [],
    (outlet) => Object.values(outlet.nameI18n).join(' ') + ' ' + outlet.type,
  );
  return (
    <Panel title="Hotel outlets" subtitle={`${outlets.data?.length ?? 0} configured`}>
      <div className="management-toolbar">
        <Search value={list.search} onChange={list.setSearch} label="Search outlets" />
        <Drawer title="Add outlet">
          <OutletForm />
        </Drawer>
      </div>
      <ul className="record-list management-records">
        {list.rows.map((outlet) => (
          <li key={outlet.id}>
            <div>
              <strong>{outlet.nameI18n.en ?? Object.values(outlet.nameI18n)[0]}</strong>
              <span>
                {label(outlet.type)} · {outlet._count.outletMenuItems}{' '}
                {outlet._count.outletMenuItems === 1 ? 'dish' : 'dishes'} · {outlet.leadTimeMinutes}{' '}
                min lead time
              </span>
              <small>{outlet.status === 'inactive' ? 'Inactive' : 'Active'}</small>
            </div>
            <Drawer title={`Edit ${outlet.nameI18n.en ?? 'outlet'}`} trigger="Edit outlet">
              <OutletForm outlet={outlet} />
            </Drawer>
          </li>
        ))}
      </ul>
      {!list.rows.length && (
        <Empty>
          {list.search
            ? 'No outlets match your search.'
            : 'Add your first outlet to configure menus and destinations.'}
        </Empty>
      )}
      {list.pager}
    </Panel>
  );
}
function OutletForm({ outlet }: { outlet?: Outlet }) {
  const { propertyId, currentProperty, mutate, submit } = useWorkspace();
  return (
    <form
      className="catalog-form"
      onSubmit={submit((form) =>
        mutate.mutate({
          path: outlet ? `/api/v1/admin/outlets/${outlet.id}` : '/api/v1/admin/outlets',
          method: outlet ? 'PUT' : 'POST',
          body: {
            ...(outlet ? {} : { propertyId, daypartConfig: defaultDayparts }),
            nameI18n: { ...outlet?.nameI18n, en: String(form.get('name')).trim() },
            type: form.get('type'),
            leadTimeMinutes: Number(form.get('leadTime')),
            minOrderAmount: form.get('minOrder')
              ? Math.round(Number(form.get('minOrder')) * 100)
              : null,
            maxOrderAmount: form.get('maxOrder')
              ? Math.round(Number(form.get('maxOrder')) * 100)
              : null,
          },
        }),
      )}
    >
      <label>
        Name
        <input name="name" defaultValue={outlet?.nameI18n.en ?? ''} required maxLength={200} />
      </label>
      <label>
        Type
        <select name="type" defaultValue={outlet?.type ?? 'restaurant'}>
          {outletTypes.map((type) => (
            <option key={type} value={type}>
              {label(type)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Lead time (minutes)
        <input
          name="leadTime"
          type="number"
          min="0"
          max="480"
          defaultValue={outlet?.leadTimeMinutes ?? 20}
          required
        />
      </label>
      <label>
        Minimum order ({currentProperty.baseCurrency})
        <input
          name="minOrder"
          type="number"
          min="0"
          step="0.01"
          defaultValue={outlet?.minOrderAmount == null ? '' : outlet.minOrderAmount / 100}
        />
      </label>
      <label>
        Maximum order ({currentProperty.baseCurrency})
        <input
          name="maxOrder"
          type="number"
          min="0.01"
          step="0.01"
          defaultValue={outlet?.maxOrderAmount == null ? '' : outlet.maxOrderAmount / 100}
        />
      </label>
      <button disabled={mutate.isPending}>Save outlet</button>
    </form>
  );
}
export function DestinationsPage() {
  const { currentOutlet, rooms, tables, mutate } = useWorkspace();
  const [kind, setKind] = useState<'room' | 'table'>(
    currentOutlet?.type === 'in_room_dining' ? 'room' : 'table',
  );
  const data: Array<Room | Table> = kind === 'room' ? (rooms.data ?? []) : (tables.data ?? []);
  const name = (item: Room | Table) => ('number' in item ? item.number : item.label);
  const list = useRecords(
    data,
    (item) => name(item) + ' ' + (item.section ?? '') + ' ' + (item.directions ?? ''),
  );
  return (
    <Panel
      title="Rooms & tables"
      subtitle={
        kind === 'room'
          ? 'Rooms are shared across the property.'
          : 'Tables belong to the selected outlet.'
      }
    >
      <div className="management-tabs" role="group" aria-label="Destination type">
        <button
          className={kind === 'room' ? '' : 'secondary'}
          aria-pressed={kind === 'room'}
          onClick={() => setKind('room')}
        >
          Rooms
        </button>
        <button
          className={kind === 'table' ? '' : 'secondary'}
          aria-pressed={kind === 'table'}
          onClick={() => setKind('table')}
        >
          Tables
        </button>
      </div>
      <div className="management-toolbar">
        <Search value={list.search} onChange={list.setSearch} label="Search destinations" />
        <Drawer key={kind} title={`Add ${kind}`}>
          <DestinationForm kind={kind} />
        </Drawer>
      </div>
      <ul className="record-list management-records">
        {list.rows.map((item) => (
          <li key={kind + item.id}>
            <div>
              <strong>{name(item)}</strong>
              <span>
                {item.section || 'No section'}
                {'floor' in item && item.floor ? ` · Floor ${item.floor}` : ''}
                {'seats' in item && item.seats ? ` · ${item.seats} seats` : ''}
              </span>
              <small>{item.directions || 'No delivery instructions'}</small>
            </div>
            <div className="management-row-actions">
              <Drawer title={`Edit ${kind} ${name(item)}`} trigger="Edit">
                <DestinationForm kind={kind} item={item} />
              </Drawer>
              <ConfirmButton
                title={`Remove ${kind} ${name(item)}?`}
                description="This destination will be removed. Destinations with guest-session history cannot be deleted."
                action={() =>
                  mutate.mutate({
                    path: `/api/v1/admin/${kind === 'room' ? 'rooms' : 'tables'}/${item.id}`,
                    method: 'DELETE',
                  })
                }
              />
            </div>
          </li>
        ))}
      </ul>
      {!list.rows.length && (
        <Empty>
          {list.search
            ? 'No destinations match your search.'
            : `Add a ${kind} before generating its QR card.`}
        </Empty>
      )}
      {list.pager}
    </Panel>
  );
}
function DestinationForm({ kind, item }: { kind: 'room' | 'table'; item?: Room | Table }) {
  const { propertyId, outletId, mutate, submit } = useWorkspace();
  const room = item && 'number' in item ? item : undefined,
    table = item && 'label' in item ? item : undefined;
  return (
    <form
      className="catalog-form"
      onSubmit={submit((form) =>
        mutate.mutate({
          path: `/api/v1/admin/${kind === 'room' ? 'rooms' : 'tables'}${item ? '/' + item.id : ''}`,
          method: item ? 'PUT' : 'POST',
          body: {
            ...(item ? {} : kind === 'room' ? { propertyId } : { outletId }),
            ...(kind === 'room'
              ? {
                  number: String(form.get('name')).trim(),
                  floor: form.get('floor'),
                  wing: form.get('wing'),
                }
              : {
                  label: String(form.get('name')).trim(),
                  seats: form.get('seats') ? Number(form.get('seats')) : undefined,
                }),
            section: form.get('section'),
            directions: form.get('directions'),
            mapUrl: form.get('mapUrl') || undefined,
          },
        }),
      )}
    >
      <label>
        {kind === 'room' ? 'Room number' : 'Table label'}
        <input
          name="name"
          defaultValue={room?.number ?? table?.label ?? ''}
          required
          maxLength={kind === 'room' ? 32 : 48}
        />
      </label>
      {kind === 'room' ? (
        <>
          <label>
            Floor
            <input name="floor" defaultValue={room?.floor ?? ''} maxLength={64} />
          </label>
          <label>
            Wing
            <input name="wing" defaultValue={room?.wing ?? ''} maxLength={80} />
          </label>
        </>
      ) : (
        <label>
          Seats
          <input name="seats" type="number" min="1" max="100" defaultValue={table?.seats ?? ''} />
        </label>
      )}
      <label>
        Section
        <input name="section" defaultValue={item?.section ?? ''} maxLength={80} />
      </label>
      <label className="span-2">
        Delivery instructions
        <textarea
          name="directions"
          defaultValue={item?.directions ?? ''}
          maxLength={1000}
          rows={3}
        />
      </label>
      <label className="span-2">
        Map URL
        <input
          name="mapUrl"
          type="url"
          required={Boolean(item?.mapUrl)}
          defaultValue={item?.mapUrl ?? ''}
        />
      </label>
      <button disabled={mutate.isPending}>Save {kind}</button>
    </form>
  );
}
export function DishesPage({ group = 'all' }: { group?: CatalogueGroup }) {
  return (
    <ProductCatalogue
      key={group}
      group={group}
      renderTranslation={(item) => <TranslationForm item={item} />}
    />
  );
}
function TranslationForm({ item }: { item: MenuItem }) {
  const { mutate, submit } = useWorkspace();
  return (
    <>
      <p>
        Save a reviewed translation for this dish. Existing versions remain in the translation
        history.
      </p>
      <form
        className="catalog-form"
        onSubmit={submit((form) =>
          mutate.mutate({
            path: `/api/v1/admin/menu-items/${item.id}/translations`,
            body: {
              language: form.get('language'),
              name: form.get('name'),
              description: form.get('description') || undefined,
              allergenDisclosure: form.get('allergenDisclosure') || undefined,
              status: 'approved',
            },
          }),
        )}
      >
        <label>
          Language
          <select name="language">
            {LanguageTagSchema.options.map((language) => (
              <option key={language} value={language}>
                {language}
              </option>
            ))}
          </select>
        </label>
        <label>
          Translated name
          <input name="name" required />
        </label>
        <label className="span-2">
          Translated description
          <textarea name="description" rows={3} />
        </label>
        <label className="span-2">
          Reviewed allergen wording
          <textarea name="allergenDisclosure" rows={2} />
        </label>
        <button disabled={mutate.isPending}>Save translation</button>
      </form>
    </>
  );
}
