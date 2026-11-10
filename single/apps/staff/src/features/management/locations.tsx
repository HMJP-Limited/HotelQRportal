import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { BedDouble, Clock3, MapPin, QrCode, Store, Utensils, Users } from 'lucide-react';
import { useWorkspace } from './context.js';
import { Drawer, ConfirmButton, defaultDayparts } from './ui.js';
import type { Outlet, Room, Table } from './types.js';
import { currentUser } from '../../lib/auth.js';
import {
  Badge,
  Empty,
  Panel,
  QueryNotice,
  SearchField,
  Summary,
  human,
  minor,
  money,
  useList,
  useOnline,
} from '../operations/ui.js';
const types = ['in_room_dining', 'restaurant', 'lobby_bar', 'pool_bar', 'spa'];
const nameOf = (o: Outlet) => o.nameI18n.en ?? Object.values(o.nameI18n)[0] ?? 'Outlet';
function rememberOutlet(propertyId: string, outletId: string) {
  try {
    const key = `hotelqr.management.${currentUser()?.id ?? 'staff'}`;
    sessionStorage.setItem(key + '.property', propertyId);
    sessionStorage.setItem(key + '.outlet', outletId);
  } catch {
    /* Scope preferences are optional. */
  }
}
export function OutletsPage() {
  const { outlets, currentProperty, propertyId } = useWorkspace(),
    online = useOnline();
  const [status, setStatus] = useState('all'),
    [type, setType] = useState('all'),
    [sort, setSort] = useState('name');
  const records = outlets.data ?? [],
    list = useList(
      records,
      (o) => Object.values(o.nameI18n).join(' ') + ' ' + human(o.type),
      (o) => (status === 'all' || o.status === status) && (type === 'all' || o.type === type),
      (a, b) =>
        sort === 'lead'
          ? a.leadTimeMinutes - b.leadTimeMinutes
          : nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }),
    );
  return (
    <>
      <Summary
        items={[
          {
            label: 'Configured outlets',
            value: records.length,
            detail: currentProperty.name,
            icon: <Store />,
          },
          {
            label: 'Active outlets',
            value: records.filter((o) => o.status === 'active').length,
            detail: 'Active configuration status',
            icon: <Utensils />,
          },
          {
            label: 'Menu assignments',
            value: records.reduce((s, o) => s + o._count.outletMenuItems, 0),
            detail: 'Assigned products across outlets',
            icon: <QrCode />,
          },
          {
            label: 'Configured tables',
            value: records.reduce((s, o) => s + o._count.tables, 0),
            detail: 'Across all property outlets',
            icon: <Users />,
          },
        ]}
      />
      <Panel
        title="Outlet directory"
        description="Configure each service location, its ordering limits and lead time. Live order availability is managed in the Manager workspace."
        actions={
          <Drawer title="Add outlet" modern disabled={!online}>
            <OutletForm />
          </Drawer>
        }
      >
        <div className="ops-toolbar">
          <SearchField label="Search outlets" value={list.search} onChange={list.setSearch} />
          <label>
            Outlet status
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                list.reset();
              }}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <label>
            Outlet type
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                list.reset();
              }}
            >
              <option value="all">All types</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {human(t)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Sort outlets
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="name">Name · A–Z</option>
              <option value="lead">Lead time · shortest</option>
            </select>
          </label>
        </div>
        <ul className="ops-card-grid">
          {list.rows.map((o) => (
            <li key={o.id} className="ops-card">
              <header>
                <span className="ops-card-icon">
                  <Store aria-hidden="true" />
                </span>
                <Badge value={o.status} />
              </header>
              <div>
                <h3>{nameOf(o)}</h3>
                <small>{human(o.type)}</small>
              </div>
              <dl>
                <div>
                  <dt>Lead time</dt>
                  <dd>{o.leadTimeMinutes} minutes</dd>
                </div>
                <div>
                  <dt>Menu products</dt>
                  <dd>{o._count.outletMenuItems}</dd>
                </div>
                <div>
                  <dt>Tables</dt>
                  <dd>{o._count.tables}</dd>
                </div>
                <div>
                  <dt>Order range</dt>
                  <dd>
                    {o.minOrderAmount == null
                      ? 'No minimum'
                      : money(o.minOrderAmount, currentProperty.baseCurrency)}
                    <br />
                    {o.maxOrderAmount == null
                      ? 'No maximum'
                      : money(o.maxOrderAmount, currentProperty.baseCurrency)}
                  </dd>
                </div>
              </dl>
              <p className="ops-note">
                {o.status === 'inactive'
                  ? 'Inactive outlet. Its saved configuration and history are retained.'
                  : o.isAcceptingOrders === false
                    ? 'Ordering is paused. Review live availability in Manager.'
                    : 'Manage the menu and destinations for this service location.'}
              </p>
              <footer>
                <Drawer title={`Edit ${nameOf(o)}`} trigger="Edit outlet" modern disabled={!online}>
                  <OutletForm outlet={o} />
                </Drawer>
                <Link
                  className="ops-button"
                  to="/management/outlet-menu"
                  onClick={() => rememberOutlet(propertyId, o.id)}
                >
                  Manage menu
                </Link>
                <Link
                  className="ops-button"
                  to="/management/destinations"
                  onClick={() => rememberOutlet(propertyId, o.id)}
                >
                  Destinations
                </Link>
              </footer>
            </li>
          ))}
        </ul>
        {!list.rows.length && (
          <Empty title={records.length ? 'No matching outlets' : 'No outlets configured'}>
            {records.length
              ? 'Change your search or filters to find an outlet.'
              : 'Add an outlet to configure its menu, destinations and guest ordering.'}
          </Empty>
        )}
        {list.pager}
      </Panel>
      <Panel
        title="Continue setting up service"
        description="Menus, destinations and QR cards are separate workflows so each outlet remains easy to maintain."
      >
        <div className="ops-actions">
          <Link className="ops-button" to="/management/outlet-menu">
            Outlet menus
          </Link>
          <Link className="ops-button" to="/management/qr-cards">
            Print QR cards
          </Link>
          <Link className="ops-button" to="/manager">
            Live management
          </Link>
        </div>
      </Panel>
    </>
  );
}
function OutletForm({ outlet }: { outlet?: Outlet }) {
  const { propertyId, currentProperty, mutate } = useWorkspace(),
    online = useOnline();
  const [error, setError] = useState(''),
    [windows, setWindows] = useState(outlet ? !!outlet.daypartConfig?.length : true),
    [enabledDays, setEnabledDays] = useState(
      () =>
        new Set(
          outlet
            ? (outlet.daypartConfig ?? []).map((d) => d.daypart)
            : defaultDayparts.map((d) => d.daypart),
        ),
    );
  return (
    <form
      className="catalog-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (mutate.isPending || !navigator.onLine) return;
        const f = new FormData(e.currentTarget);
        setError('');
        try {
          const min = String(f.get('minOrder')).trim() ? minor(f.get('minOrder'), true) : null,
            max = String(f.get('maxOrder')).trim() ? minor(f.get('maxOrder')) : null;
          if (min != null && max != null && min > max)
            throw new Error('Maximum order must not be below minimum order.');
          const name = String(f.get('name')).trim();
          if (!name) throw new Error('Enter an outlet name.');
          if (windows && !enabledDays.size)
            throw new Error(
              'Select at least one daypart window, or turn off daypart configuration.',
            );
          mutate.mutate({
            path: outlet ? `/api/v1/admin/outlets/${outlet.id}` : '/api/v1/admin/outlets',
            method: outlet ? 'PUT' : 'POST',
            body: {
              ...(outlet ? {} : { propertyId }),
              nameI18n: { ...outlet?.nameI18n, en: name },
              type: f.get('type'),
              leadTimeMinutes: Number(f.get('leadTime')),
              minOrderAmount: min,
              maxOrderAmount: max,
              daypartConfig: windows
                ? defaultDayparts
                    .map((d, i) => ({
                      daypart: d.daypart,
                      start: f.get(`start-${i}`),
                      end: f.get(`end-${i}`),
                    }))
                    .filter((d) => enabledDays.has(d.daypart))
                : [],
            },
          });
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Check the order limits.');
        }
      }}
    >
      <p>
        {currentProperty.name} · Order amounts use {currentProperty.baseCurrency}. Live ordering
        status is managed separately.
      </p>
      <label>
        Outlet name
        <input name="name" defaultValue={outlet?.nameI18n.en ?? ''} maxLength={200} required />
      </label>
      <label>
        Outlet type
        <select name="type" defaultValue={outlet?.type ?? 'restaurant'}>
          {types.map((t) => (
            <option key={t} value={t}>
              {human(t)}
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
          step="1"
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
          max="20000000"
          step="0.01"
          defaultValue={
            outlet?.minOrderAmount == null ? '' : (outlet.minOrderAmount / 100).toFixed(2)
          }
        />
      </label>
      <label>
        Maximum order ({currentProperty.baseCurrency})
        <input
          name="maxOrder"
          type="number"
          min="0.01"
          max="20000000"
          step="0.01"
          defaultValue={
            outlet?.maxOrderAmount == null ? '' : (outlet.maxOrderAmount / 100).toFixed(2)
          }
        />
      </label>
      <p>Leave an order limit blank for no limit. Existing translated outlet names are retained.</p>
      <label className="span-2">
        <span>
          <input type="checkbox" checked={windows} onChange={(e) => setWindows(e.target.checked)} />{' '}
          Configure daypart windows
        </span>
      </label>
      {windows &&
        defaultDayparts.map((d, i) => {
          const saved = outlet?.daypartConfig?.find((w) => w.daypart === d.daypart);
          return (
            <fieldset className="span-2" key={d.daypart}>
              <legend>{human(d.daypart)}</legend>
              <label className="span-2">
                <span>
                  <input
                    type="checkbox"
                    checked={enabledDays.has(d.daypart)}
                    onChange={(e) =>
                      setEnabledDays((previous) => {
                        const next = new Set(previous);
                        if (e.target.checked) next.add(d.daypart);
                        else next.delete(d.daypart);
                        return next;
                      })
                    }
                  />{' '}
                  Enable {human(d.daypart)}
                </span>
              </label>
              <label>
                Start · {human(d.daypart)}
                <input
                  name={`start-${i}`}
                  type="time"
                  defaultValue={saved?.start ?? d.start}
                  required={enabledDays.has(d.daypart)}
                  disabled={!enabledDays.has(d.daypart)}
                />
              </label>
              <label>
                End · {human(d.daypart)}
                <input
                  name={`end-${i}`}
                  type="time"
                  defaultValue={saved?.end ?? d.end}
                  required={enabledDays.has(d.daypart)}
                  disabled={!enabledDays.has(d.daypart)}
                />
              </label>
            </fieldset>
          );
        })}
      <p>
        Daypart windows use {currentProperty.timeZone}. An end time before the start time crosses
        midnight.
      </p>
      {error && (
        <p className="ops-feedback is-error" role="alert">
          {error}
        </p>
      )}
      <button disabled={mutate.isPending || !online}>Save outlet</button>
    </form>
  );
}
export function DestinationsPage() {
  const { currentOutlet, currentProperty, outletId, rooms, tables } = useWorkspace(),
    online = useOnline();
  const [kind, setKind] = useState<'room' | 'table'>(
      currentOutlet?.type === 'in_room_dining' || !outletId ? 'room' : 'table',
    ),
    [section, setSection] = useState('all'),
    [instructions, setInstructions] = useState('all'),
    [sort, setSort] = useState('name');
  const query = kind === 'room' ? rooms : tables,
    records: Array<Room | Table> = kind === 'room' ? (rooms.data ?? []) : (tables.data ?? []),
    name = (r: Room | Table) => ('number' in r ? r.number : r.label);
  const sections = [...new Set(records.map((r) => r.section ?? '').filter(Boolean))].sort(),
    list = useList(
      records,
      (r) =>
        [
          name(r),
          r.section,
          r.directions,
          'wing' in r ? r.wing : '',
          'floor' in r ? r.floor : '',
        ].join(' '),
      (r) =>
        (section === 'all' || r.section === section) &&
        (instructions === 'all' ||
          (instructions === 'missing' ? !r.directions?.trim() : !!r.directions?.trim())),
      (a, b) =>
        sort === 'section'
          ? (a.section ?? '').localeCompare(b.section ?? '') ||
            name(a).localeCompare(name(b), undefined, { numeric: true })
          : name(a).localeCompare(name(b), undefined, { numeric: true }),
    );
  const changeKind = (next: 'room' | 'table') => {
    setKind(next);
    setSection('all');
    setInstructions('all');
    list.setSearch('');
  };
  return (
    <>
      <Summary
        items={[
          {
            label: 'Property rooms',
            value: rooms.isError || rooms.isPending ? '—' : (rooms.data?.length ?? 0),
            detail: 'Shared across all property outlets',
            icon: <BedDouble />,
          },
          {
            label: 'Outlet tables',
            value:
              !outletId || tables.isError || tables.isPending ? '—' : (tables.data?.length ?? 0),
            detail: currentOutlet ? nameOf(currentOutlet) : 'Select an outlet for tables',
            icon: <Utensils />,
          },
          {
            label: kind === 'room' ? 'Room sections' : 'Table sections',
            value: query.isError || query.isPending ? '—' : sections.length,
            detail: 'Sections in the current destination type',
            icon: <MapPin />,
          },
          {
            label: 'Delivery instructions',
            value:
              query.isError || query.isPending
                ? '—'
                : records.filter((r) => r.directions?.trim()).length,
            detail: 'Destinations with delivery guidance',
            icon: <Clock3 />,
          },
        ]}
      />
      <Panel
        title="Destination directory"
        description={
          kind === 'room'
            ? `Rooms belong to ${currentProperty.name} and are available across its outlets.`
            : `Tables belong to ${currentOutlet ? nameOf(currentOutlet) : 'the selected outlet'}. Seat counts and directions help staff deliver accurately.`
        }
        actions={
          <Drawer
            key={kind}
            title={`Add ${kind}`}
            modern
            disabled={
              !online || query.isError || query.isPending || (kind === 'table' && !outletId)
            }
          >
            <DestinationForm kind={kind} />
          </Drawer>
        }
      >
        <div
          className="ops-actions ops-destination-switch"
          role="group"
          aria-label="Destination type"
        >
          <button
            className={`ops-button ${kind === 'room' ? 'is-primary' : ''}`}
            aria-pressed={kind === 'room'}
            onClick={() => changeKind('room')}
          >
            <BedDouble aria-hidden="true" />
            Rooms
          </button>
          <button
            className={`ops-button ${kind === 'table' ? 'is-primary' : ''}`}
            aria-pressed={kind === 'table'}
            onClick={() => changeKind('table')}
          >
            <Utensils aria-hidden="true" />
            Tables
          </button>
        </div>
        {kind === 'table' && !outletId ? (
          <Empty title="Select an outlet for tables">
            Rooms can be maintained now. Create an outlet to add its table destinations.
          </Empty>
        ) : (
          <>
            <QueryNotice query={query} label={kind === 'room' ? 'Rooms' : 'Tables'} />
            {!query.isPending && (
              <>
                <div className="ops-toolbar">
                  <SearchField
                    label="Search destinations"
                    value={list.search}
                    onChange={list.setSearch}
                  />
                  <label>
                    Section
                    <select
                      value={section}
                      onChange={(e) => {
                        setSection(e.target.value);
                        list.reset();
                      }}
                    >
                      <option value="all">All sections</option>
                      {sections.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Delivery guidance
                    <select
                      value={instructions}
                      onChange={(e) => {
                        setInstructions(e.target.value);
                        list.reset();
                      }}
                    >
                      <option value="all">All destinations</option>
                      <option value="provided">With instructions</option>
                      <option value="missing">Missing instructions</option>
                    </select>
                  </label>
                  <label>
                    Sort destinations
                    <select value={sort} onChange={(e) => setSort(e.target.value)}>
                      <option value="name">Number / label</option>
                      <option value="section">Section</option>
                    </select>
                  </label>
                </div>
                <ul className="ops-card-grid">
                  {list.rows.map((item) => (
                    <li className="ops-card" key={kind + item.id}>
                      <header>
                        <span className="ops-card-icon">
                          {kind === 'room' ? (
                            <BedDouble aria-hidden="true" />
                          ) : (
                            <Utensils aria-hidden="true" />
                          )}
                        </span>
                        <span className="ops-badge">
                          {kind === 'room' ? 'Property room' : 'Outlet table'}
                        </span>
                      </header>
                      <div>
                        <h3>
                          {kind === 'room' ? 'Room' : 'Table'} {name(item)}
                        </h3>
                        <small>{item.section || 'No section assigned'}</small>
                      </div>
                      <dl>
                        {'number' in item ? (
                          <>
                            <div>
                              <dt>Floor</dt>
                              <dd>{item.floor || 'Not set'}</dd>
                            </div>
                            <div>
                              <dt>Wing</dt>
                              <dd>{item.wing || 'Not set'}</dd>
                            </div>
                          </>
                        ) : (
                          <>
                            <div>
                              <dt>Seats</dt>
                              <dd>{item.seats ?? 'Not set'}</dd>
                            </div>
                            <div>
                              <dt>Outlet</dt>
                              <dd>{currentOutlet ? nameOf(currentOutlet) : 'Not selected'}</dd>
                            </div>
                          </>
                        )}
                      </dl>
                      <p className="ops-note">
                        {item.directions ||
                          'Add delivery instructions to help staff find this destination.'}
                      </p>
                      {item.mapUrl && /^https?:\/\//i.test(item.mapUrl) && (
                        <a
                          className="ops-link"
                          href={item.mapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open location map ↗
                        </a>
                      )}
                      <footer>
                        <Drawer
                          title={`Edit ${kind} ${name(item)}`}
                          trigger="Edit destination"
                          modern
                          disabled={!online || query.isError}
                        >
                          <DestinationForm kind={kind} item={item} />
                        </Drawer>
                        <RemoveDestination
                          kind={kind}
                          item={item}
                          disabled={!online || query.isError}
                        />
                      </footer>
                    </li>
                  ))}
                </ul>
                {!list.rows.length && !query.isError && (
                  <Empty
                    title={
                      records.length
                        ? 'No matching destinations'
                        : `No ${kind === 'room' ? 'rooms' : 'tables'} configured`
                    }
                  >
                    {records.length
                      ? 'Change your search, section or guidance filter.'
                      : `Add a ${kind} with clear delivery details before printing its QR card.`}
                  </Empty>
                )}
                {list.pager}
              </>
            )}
          </>
        )}
      </Panel>
      <Panel
        title="Ready for guest ordering"
        description="After checking destination names and delivery directions, print QR cards for the selected outlet."
      >
        <div className="ops-actions">
          <Link className="ops-button" to="/management/qr-cards">
            <QrCode aria-hidden="true" />
            Print QR cards
          </Link>
          <Link className="ops-button" to="/management/outlets">
            Manage outlets
          </Link>
        </div>
      </Panel>
    </>
  );
}
function RemoveDestination({
  kind,
  item,
  disabled,
}: {
  kind: 'room' | 'table';
  item: Room | Table;
  disabled: boolean;
}) {
  const { mutate } = useWorkspace();
  return (
    <ConfirmButton
      modern
      disabled={disabled}
      title={`Remove ${kind} ${'number' in item ? item.number : item.label}?`}
      description="This destination will be removed. Destinations with guest-session history cannot be deleted; the server checks this before removal."
      action={() =>
        mutate.mutate({
          path: `/api/v1/admin/${kind === 'room' ? 'rooms' : 'tables'}/${item.id}`,
          method: 'DELETE',
        })
      }
    />
  );
}
function DestinationForm({ kind, item }: { kind: 'room' | 'table'; item?: Room | Table }) {
  const { propertyId, outletId, currentProperty, currentOutlet, mutate } = useWorkspace(),
    online = useOnline();
  const [error, setError] = useState('');
  const room = item && 'number' in item ? item : undefined,
    table = item && 'label' in item ? item : undefined;
  return (
    <form
      className="catalog-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (mutate.isPending || !navigator.onLine) return;
        setError('');
        const f = new FormData(e.currentTarget),
          value = (k: string) => String(f.get(k) ?? '').trim(),
          name = value('name');
        if (!name) {
          setError('Enter a destination name.');
          return;
        }
        const map = value('mapUrl');
        if (map && !/^https?:\/\//i.test(map)) {
          setError('Map URL must start with HTTP or HTTPS.');
          return;
        }
        mutate.mutate({
          path: `/api/v1/admin/${kind === 'room' ? 'rooms' : 'tables'}${item ? '/' + item.id : ''}`,
          method: item ? 'PUT' : 'POST',
          body: {
            ...(item ? {} : kind === 'room' ? { propertyId } : { outletId }),
            ...(kind === 'room'
              ? { number: name, floor: value('floor'), wing: value('wing') }
              : { label: name, seats: value('seats') ? Number(value('seats')) : undefined }),
            section: value('section'),
            directions: value('directions'),
            mapUrl: map || undefined,
          },
        });
      }}
    >
      <p>
        {kind === 'room'
          ? `${currentProperty.name} · Shared property room`
          : `${currentOutlet ? nameOf(currentOutlet) : 'Outlet'} · Outlet-specific table`}
      </p>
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
          <input
            name="seats"
            type="number"
            min="1"
            max="100"
            step="1"
            defaultValue={table?.seats ?? ''}
          />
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
          rows={4}
        />
      </label>
      <label className="span-2">
        Map URL
        <input
          name="mapUrl"
          type="url"
          required={!!item?.mapUrl}
          defaultValue={item?.mapUrl ?? ''}
        />
      </label>
      {item?.mapUrl && <p>A saved map URL can be replaced with another valid URL.</p>}
      {error && (
        <p className="ops-feedback is-error" role="alert">
          {error}
        </p>
      )}
      <button disabled={mutate.isPending || !online}>Save {kind}</button>
    </form>
  );
}
