import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api.js';
import { hasAnyRole, isAuthenticated } from '../lib/auth.js';

export const Route = createFileRoute('/restaurant')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (!hasAnyRole(['manager', 'property_admin', 'group_admin'])) throw redirect({ to: '/' });
  },
  component: RestaurantPage,
});

type Property = { id: string; name: string };
type Outlet = { id: string; nameI18n: Record<string, string> };
type Category = {
  id: string;
  parentId?: string | null;
  code: string;
  nameI18n: Record<string, string>;
  sortOrder: number;
  isActive: boolean;
  _count: { items: number; children: number };
};
type Table = {
  id: string;
  label: string;
  seats?: number | null;
  section?: string | null;
  directions?: string | null;
};
type Merge = {
  id: string;
  label: string;
  status: string;
  members: Array<{ tableId: string; leftAt?: string | null; table: Table }>;
};
const label = (value: Record<string, string>) => value.en ?? Object.values(value)[0] ?? 'Untitled';

function RestaurantPage() {
  const client = useQueryClient();
  const [propertyId, setPropertyId] = useState('');
  const [outletId, setOutletId] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const isAdmin = hasAnyRole(['property_admin', 'group_admin']);
  const properties = useQuery({
    queryKey: ['properties'],
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  useEffect(() => {
    if (!propertyId && properties.data?.[0]) setPropertyId(properties.data[0].id);
  }, [propertyId, properties.data]);
  const outlets = useQuery({
    queryKey: ['outlets', propertyId],
    enabled: !!propertyId,
    queryFn: () => api<Outlet[]>(`/api/v1/admin/outlets?propertyId=${propertyId}`),
  });
  useEffect(() => {
    if (!outletId || !outlets.data?.some((item) => item.id === outletId)) {
      setOutletId(outlets.data?.[0]?.id ?? '');
      setSelected([]);
    }
  }, [outletId, outlets.data]);
  const categories = useQuery({
    queryKey: ['menu-categories', propertyId],
    enabled: !!propertyId,
    queryFn: () => api<Category[]>(`/api/v1/admin/menu-categories?propertyId=${propertyId}`),
  });
  const tables = useQuery({
    queryKey: ['tables', outletId],
    enabled: !!outletId,
    queryFn: () => api<Table[]>(`/api/v1/admin/tables?outletId=${outletId}`),
  });
  const merges = useQuery({
    queryKey: ['table-merges', outletId],
    enabled: !!outletId,
    queryFn: () => api<Merge[]>(`/api/v1/admin/table-merges?outletId=${outletId}`),
  });
  const activeTableIds = new Set(
    merges.data
      ?.filter((item) => item.status === 'active')
      .flatMap((item) =>
        item.members.filter((member) => !member.leftAt).map((member) => member.tableId),
      ) ?? [],
  );
  const mutation = useMutation({
    mutationFn: ({
      path,
      method = 'POST',
      body,
    }: {
      path: string;
      method?: string;
      body: unknown;
    }) => api(path, { method, body: JSON.stringify(body) }),
    onSuccess: async () => {
      setError('');
      setNotice('Saved and audit logged.');
      setSelected([]);
      await client.invalidateQueries();
    },
    onError: (reason) => {
      setNotice('');
      setError(reason instanceof ApiError ? reason.message : 'Unable to save.');
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>, next: (form: FormData) => void) => {
    event.preventDefault();
    next(new FormData(event.currentTarget));
    event.currentTarget.reset();
  };
  return (
    <main className="staff-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">SERVICE CONFIGURATION</span>
          <h1>Menu structure & floor plan</h1>
          <p>
            Category navigation, editable table metadata, merge/split operations and occupancy-safe
            workflows.
          </p>
        </div>
      </header>
      <section className="staff-panel">
        <div className="staff-form-grid">
          <label>
            Property
            <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
              {properties.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Outlet
            <select value={outletId} onChange={(e) => setOutletId(e.target.value)}>
              {outlets.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {label(item.nameI18n)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {notice ? <p className="staff-notice">{notice}</p> : null}
        {error ? (
          <p className="staff-error" role="alert">
            {error}
          </p>
        ) : null}
      </section>
      <section className="staff-grid staff-grid--two">
        <article className="staff-panel">
          <h2>Menu categories</h2>
          {isAdmin ? (
            <form
              onSubmit={(e) =>
                submit(e, (f) =>
                  mutation.mutate({
                    path: '/api/v1/admin/menu-categories',
                    body: {
                      propertyId,
                      parentId: String(f.get('parentId')) || null,
                      code: String(f.get('code')),
                      nameI18n: { en: String(f.get('name')) },
                      sortOrder: Number(f.get('sortOrder')),
                    },
                  }),
                )
              }
            >
              <div className="staff-form-grid">
                <label>
                  Name
                  <input name="name" required />
                </label>
                <label>
                  Code
                  <input name="code" required pattern="[A-Za-z0-9][A-Za-z0-9_-]*" />
                </label>
                <label>
                  Parent
                  <select name="parentId">
                    <option value="">Top level</option>
                    {categories.data
                      ?.filter((item) => item.isActive)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {label(item.nameI18n)}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Order
                  <input name="sortOrder" type="number" defaultValue="0" />
                </label>
              </div>
              <button>Add category</button>
            </form>
          ) : null}
          <div className="staff-list">
            {categories.data?.map((item) => (
              <div className="staff-list__row" key={item.id}>
                <div>
                  <strong>{label(item.nameI18n)}</strong>
                  <small>
                    {item.code} · {item._count.items} items ·{' '}
                    {item.isActive ? 'active' : 'inactive'}
                  </small>
                </div>
                {isAdmin ? (
                  <>
                    <button
                      onClick={() => {
                        const name = window.prompt('Category name', label(item.nameI18n));
                        if (name)
                          mutation.mutate({
                            path: `/api/v1/admin/menu-categories/${item.id}`,
                            method: 'PUT',
                            body: { nameI18n: { en: name } },
                          });
                      }}
                    >
                      Rename
                    </button>
                    <button
                      onClick={() =>
                        mutation.mutate({
                          path: `/api/v1/admin/menu-categories/${item.id}`,
                          method: 'PUT',
                          body: { isActive: !item.isActive },
                        })
                      }
                    >
                      {item.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </>
                ) : null}
              </div>
            ))}
          </div>
        </article>
        <article className="staff-panel">
          <h2>Merge tables</h2>
          <p>
            Select two or more free tables. Active merges prevent a table from joining another
            group.
          </p>
          <div className="staff-card-grid">
            {tables.data?.map((table) => (
              <label
                key={table.id}
                className={`staff-choice ${activeTableIds.has(table.id) ? 'is-disabled' : ''}`}
              >
                <input
                  type="checkbox"
                  disabled={!isAdmin || activeTableIds.has(table.id)}
                  checked={selected.includes(table.id)}
                  onChange={() =>
                    setSelected((current) =>
                      current.includes(table.id)
                        ? current.filter((id) => id !== table.id)
                        : [...current, table.id],
                    )
                  }
                />
                <strong>{table.label}</strong>
                <small>
                  {table.section ?? 'No section'} · {table.seats ?? '—'} seats
                </small>
              </label>
            ))}
          </div>
          {isAdmin ? (
            <form
              onSubmit={(e) =>
                submit(e, (f) =>
                  mutation.mutate({
                    path: '/api/v1/admin/table-merges',
                    body: { outletId, label: String(f.get('label')), tableIds: selected },
                  }),
                )
              }
            >
              <label>
                Combined label
                <input name="label" required placeholder="Terrace party table" />
              </label>
              <button disabled={selected.length < 2}>Merge {selected.length} tables</button>
            </form>
          ) : null}
          <h3>Merge history</h3>
          {merges.data?.map((merge) => (
            <div className="staff-list__row" key={merge.id}>
              <div>
                <strong>{merge.label}</strong>
                <small>
                  {merge.members.map((member) => member.table.label).join(' + ')} · {merge.status}
                </small>
              </div>
              {isAdmin && merge.status === 'active' ? (
                <button
                  onClick={() =>
                    mutation.mutate({
                      path: `/api/v1/admin/table-merges/${merge.id}/split`,
                      body: { reason: 'Tables returned to individual service' },
                    })
                  }
                >
                  Split
                </button>
              ) : null}
            </div>
          ))}
        </article>
      </section>
      <section className="staff-panel">
        <h2>Table directory</h2>
        <div className="staff-table-wrap" tabIndex={0} aria-label="Restaurant tables">
          <table>
            <thead>
              <tr>
                <th>Label</th>
                <th>Section</th>
                <th>Seats</th>
                <th>Directions</th>
                <th>Merge</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {tables.data?.map((table) => (
                <tr key={table.id}>
                  <td>{table.label}</td>
                  <td>{table.section ?? '—'}</td>
                  <td>{table.seats ?? '—'}</td>
                  <td>{table.directions ?? '—'}</td>
                  <td>{activeTableIds.has(table.id) ? 'Combined' : 'Individual'}</td>
                  <td>
                    {isAdmin ? (
                      <button
                        onClick={() => {
                          const nextLabel = window.prompt('Table label', table.label)?.trim();
                          if (!nextLabel) return;
                          const nextSection = window.prompt(
                            'Section (blank to clear)',
                            table.section ?? '',
                          );
                          if (nextSection === null) return;
                          const nextSeats = window.prompt(
                            'Number of seats (blank to clear)',
                            table.seats?.toString() ?? '',
                          );
                          if (nextSeats === null) return;
                          const parsedSeats = nextSeats.trim() ? Number(nextSeats) : null;
                          if (
                            parsedSeats !== null &&
                            (!Number.isInteger(parsedSeats) || parsedSeats < 1 || parsedSeats > 100)
                          ) {
                            setError('Seats must be a whole number from 1 to 100.');
                            return;
                          }
                          const nextDirections = window.prompt(
                            'Guest directions (blank to clear)',
                            table.directions ?? '',
                          );
                          if (nextDirections === null) return;
                          mutation.mutate({
                            path: `/api/v1/admin/tables/${table.id}`,
                            method: 'PUT',
                            body: {
                              label: nextLabel,
                              section: nextSection.trim() || null,
                              seats: parsedSeats,
                              directions: nextDirections.trim() || null,
                            },
                          });
                        }}
                      >
                        Edit
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {isAdmin ? (
          <form
            onSubmit={(e) =>
              submit(e, (f) =>
                mutation.mutate({
                  path: '/api/v1/admin/tables',
                  body: {
                    outletId,
                    label: String(f.get('label')),
                    section: String(f.get('section')) || null,
                    seats: Number(f.get('seats')) || null,
                    directions: String(f.get('directions')) || null,
                  },
                }),
              )
            }
          >
            <div className="staff-form-grid">
              <label>
                Table label
                <input name="label" required />
              </label>
              <label>
                Section
                <input name="section" />
              </label>
              <label>
                Seats
                <input name="seats" type="number" min="1" max="100" />
              </label>
              <label>
                Guest directions
                <input name="directions" maxLength={500} />
              </label>
            </div>
            <button>Add table</button>
          </form>
        ) : null}
      </section>
    </main>
  );
}
