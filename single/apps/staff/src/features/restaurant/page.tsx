import { ReasonField } from '@hotelqr/report-ui';
import { task } from '../../lib/portal-policy.js';
import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useHotelBrand } from '@hotelqr/auth-ui/brand';
import {
  CreateMenuCategorySchema,
  UpdateMenuCategorySchema,
  CreateTableSchema,
  UpdateTableSchema,
  MergeTablesSchema,
  SplitTablesSchema,
} from '@hotelqr/contracts';
import { FolderTree, Layers, Plus, RefreshCw, Table2, Users } from 'lucide-react';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { useWorkspaceScope } from '../../lib/workspace-scope.js';
import {
  Badge,
  Dialog,
  Empty,
  Panel,
  QueryNotice,
  SearchField,
  Summary,
  TabPanel,
  Tabs,
  useList,
  useOnline,
} from '../operations/ui.js';
type Property = { id: string; name: string };
type Outlet = { id: string; propertyId: string; nameI18n: Record<string, string> };
type Category = {
  id: string;
  parentId?: string | null;
  code: string;
  nameI18n: Record<string, string>;
  descriptionI18n?: Record<string, string> | null;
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
  mapUrl?: string | null;
};
type Merge = {
  id: string;
  label: string;
  status: string;
  createdAt?: string;
  members: Array<{ tableId: string; leftAt?: string | null; table: Table }>;
};
type Edit =
  | { kind: 'category'; item?: Category }
  | { kind: 'table'; item?: Table }
  | { kind: 'merge' }
  | { kind: 'split'; item: Merge }
  | { kind: 'toggle'; item: Category };
type Write = { path: string; method?: string; body: unknown };
const label = (v: Record<string, string>) => v.en ?? Object.values(v)[0] ?? 'Untitled';
export function RestaurantPage() {
  const client = useQueryClient(),
    online = useOnline(),
    brand = useHotelBrand(),
    roles = currentUser()?.roles ?? [],
    admin = roles.some((r) => ['group_admin', 'property_admin'].includes(r.role));
  const [selectedProperty, setProperty] = useState(''),
    [selectedOutlet, setOutlet] = useState(''),
    [tab, setTab] = useState('categories'),
    [edit, setEdit] = useState<Edit | null>(null),
    [notice, setNotice] = useState(''),
    [selected, setSelected] = useState<{ scope: string; ids: string[] }>({ scope: '', ids: [] });
  const accessible = useQuery({
    queryKey: ['staff-outlets'],
    queryFn: () => api<Outlet[]>('/api/v1/staff/outlets'),
  });
  const propertyQuery = useQuery({
    queryKey: ['properties'],
    enabled: admin,
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  const assigned = (accessible.data ?? []).filter(
    (o) =>
      task(currentUser(), o.propertyId, o.id, 'restaurant.read') ||
      roles.some(
        (r) =>
          r.role === 'group_admin' ||
          (r.propertyId === o.propertyId &&
            ['manager', 'property_admin'].includes(r.role) &&
            (!r.outletId || r.outletId === o.id)),
      ),
  );
  const derived = [...new Set(assigned.map((o) => o.propertyId))].map((id, i) => ({
      id,
      name:
        currentUser()?.grantProperties?.find((p) => p.id === id)?.name ??
        brand?.hotelName ??
        (i ? `Assigned property ${i + 1}` : 'Assigned property'),
    })),
    properties = admin ? (propertyQuery.data ?? []) : derived;
  const propertyId = properties.some((p) => p.id === selectedProperty)
      ? selectedProperty
      : (properties[0]?.id ?? ''),
    property = properties.find((p) => p.id === propertyId),
    outlets = assigned.filter((o) => o.propertyId === propertyId),
    outletId = outlets.some((o) => o.id === selectedOutlet)
      ? selectedOutlet
      : (outlets[0]?.id ?? ''),
    outlet = outlets.find((o) => o.id === outletId),
    scope = propertyId + ':' + outletId;
  const canCategories = roles.some(
      (r) =>
        (r.role === 'group_admin' && !r.outletId) ||
        (r.role === 'property_admin' && r.propertyId === propertyId && !r.outletId),
    ),
    canTables = roles.some(
      (r) =>
        (r.role === 'group_admin' && !r.outletId) ||
        (r.role === 'property_admin' &&
          r.propertyId === propertyId &&
          (!r.outletId || r.outletId === outletId)),
    );
  useWorkspaceScope({
    propertyId,
    propertyName: property?.name,
    outletId: outletId || undefined,
    outletName: outlet ? label(outlet.nameI18n) : undefined,
  });
  const categories = useQuery({
    queryKey: ['menu-categories', propertyId],
    enabled: !!propertyId,
    queryFn: () => api<Category[]>(`/api/v1/admin/menu-categories?propertyId=${propertyId}`),
    refetchOnWindowFocus: true,
  });
  const tables = useQuery({
    queryKey: ['tables', outletId],
    enabled: !!outletId,
    queryFn: () => api<Table[]>(`/api/v1/admin/tables?outletId=${outletId}`),
    refetchOnWindowFocus: true,
  });
  const merges = useQuery({
    queryKey: ['table-merges', outletId],
    enabled: !!outletId,
    queryFn: () => api<Merge[]>(`/api/v1/admin/table-merges?outletId=${outletId}`),
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
  });
  const grouped = new Set(
      (merges.data ?? [])
        .filter((m) => m.status === 'active')
        .flatMap((m) => m.members.filter((t) => !t.leftAt).map((t) => t.tableId)),
    ),
    selection = (selected.scope === scope ? selected.ids : []).filter(
      (id) => tables.data?.some((t) => t.id === id) && !grouped.has(id),
    );
  const mutate = useMutation({
    networkMode: 'always',
    retry: 0,
    mutationFn: (w: Write) => {
      if (!navigator.onLine) throw new Error('Reconnect before saving.');
      return api(w.path, { method: w.method ?? 'POST', body: JSON.stringify(w.body) });
    },
    onMutate: () => setNotice(''),
    onSuccess: async (_, w) => {
      await Promise.all(
        ['menu-categories', 'menu-items', 'tables', 'table-merges'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      setEdit(null);
      if (w.path.endsWith('/table-merges')) setSelected({ scope, ids: [] });
      setNotice('Changes saved. Review the refreshed restaurant records.');
    },
  });
  const open = (next: Edit) => {
    mutate.reset();
    setEdit(next);
  };
  const [categoryStatus, setCategoryStatus] = useState('all'),
    [tableSection, setTableSection] = useState('all'),
    [tableStatus, setTableStatus] = useState('all'),
    [groupStatus, setGroupStatus] = useState('all');
  const catList = useList(
    categories.data ?? [],
    (c) => label(c.nameI18n) + ' ' + c.code,
    (c) => categoryStatus === 'all' || c.isActive === (categoryStatus === 'active'),
  );
  const tableList = useList(
    tables.data ?? [],
    (t) => [t.label, t.section, t.directions].join(' '),
    (t) =>
      (tableSection === 'all' || (t.section ?? '') === tableSection) &&
      (tableStatus === 'all' || grouped.has(t.id) === (tableStatus === 'grouped')),
    (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }),
  );
  const pickerList = useList(
    tables.data ?? [],
    (t) => [t.label, t.section, t.directions].join(' '),
    () => true,
    (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }),
  );
  const groupList = useList(
    merges.data ?? [],
    (m) => m.label + ' ' + m.members.map((t) => t.table.label).join(' '),
    (m) => groupStatus === 'all' || m.status === groupStatus,
  );
  const sections = [
    ...new Set((tables.data ?? []).map((t) => t.section ?? '').filter(Boolean)),
  ].sort();
  const categoryBlocked =
      !online || categories.isError || categories.isPending || (admin && propertyQuery.isError),
    tableBlocked =
      !online ||
      tables.isError ||
      tables.isPending ||
      merges.isError ||
      merges.isPending ||
      accessible.isError;
  const activeEdit =
    edit?.kind === 'split'
      ? { ...edit, item: merges.data?.find((m) => m.id === edit.item.id) ?? edit.item }
      : edit;
  const blocked =
    edit?.kind === 'category' || edit?.kind === 'toggle' ? categoryBlocked : tableBlocked;
  function toggleTable(id: string) {
    setSelected({
      scope,
      ids: selection.includes(id) ? selection.filter((v) => v !== id) : [...selection, id],
    });
  }
  return (
    <main className="staff-page ops-workspace restaurant-workspace">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Service configuration</span>
          <h1>Restaurant Setup</h1>
          <p>
            Organize menu categories, maintain the table directory and combine tables for service.
          </p>
        </div>
        <button
          className="ops-button"
          disabled={!online || mutate.isPending || !propertyId}
          onClick={() => {
            void accessible.refetch();
            void categories.refetch();
            if (outletId) {
              void tables.refetch();
              void merges.refetch();
            }
            if (admin) void propertyQuery.refetch();
          }}
        >
          <RefreshCw aria-hidden="true" />
          Refresh
        </button>
      </header>
      <QueryNotice query={accessible} label="Assigned outlets" />
      {admin && <QueryNotice query={propertyQuery} label="Properties" />}
      {property ? (
        <>
          <div className="ops-scope">
            <label>
              Property
              <select
                value={propertyId}
                disabled={!!edit || mutate.isPending}
                onChange={(e) => {
                  setProperty(e.target.value);
                  setOutlet('');
                  setNotice('');
                }}
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Outlet
              <select
                value={outletId}
                disabled={!!edit || mutate.isPending || !outlets.length}
                onChange={(e) => {
                  setOutlet(e.target.value);
                  setNotice('');
                }}
              >
                {!outlets.length && <option value="">No assigned outlets</option>}
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {label(o.nameI18n)}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Categories belong to the property. Tables and groups belong to the selected outlet.{' '}
              {canTables
                ? 'Changes use the existing server validation and audit controls.'
                : 'Your role can view this setup; an administrator manages changes.'}
            </p>
          </div>
          {!online && (
            <p className="ops-feedback is-warning" role="status">
              Offline. Existing snapshots may be shown; changes are paused.
            </p>
          )}
          {notice && (
            <p className="ops-feedback is-success" role="status">
              {notice}
            </p>
          )}
          <Summary
            items={[
              {
                label: 'Active categories',
                value:
                  categories.isError || categories.isPending
                    ? '—'
                    : (categories.data?.filter((c) => c.isActive).length ?? 0),
                detail: 'Property-wide menu navigation',
                icon: <FolderTree />,
              },
              {
                label: 'Outlet tables',
                value:
                  !outletId || tables.isError || tables.isPending
                    ? '—'
                    : (tables.data?.length ?? 0),
                detail: outlet ? label(outlet.nameI18n) : 'Select an outlet',
                icon: <Table2 />,
              },
              {
                label: 'Configured seats',
                value:
                  !outletId || tables.isError || tables.isPending
                    ? '—'
                    : (tables.data?.reduce((s, t) => s + (t.seats ?? 0), 0) ?? 0),
                detail: 'Total recorded seats; unset counts excluded',
                icon: <Users />,
              },
              {
                label: 'Active groups',
                value:
                  !outletId || merges.isError || merges.isPending
                    ? '—'
                    : (merges.data?.filter((m) => m.status === 'active').length ?? 0),
                detail: 'In the loaded group history',
                icon: <Layers />,
              },
            ]}
          />
          <Tabs
            label="Restaurant setup views"
            active={tab}
            onChange={setTab}
            items={[
              { id: 'categories', label: 'Menu categories' },
              { id: 'tables', label: 'Table directory' },
              { id: 'groups', label: 'Table groups' },
            ]}
          />
          <TabPanel id="categories" active={tab}>
            <Panel
              title="Menu categories"
              description="Maintain category names, hierarchy, ordering and availability across the property."
              actions={
                canCategories && (
                  <button
                    className="ops-button is-primary"
                    disabled={categoryBlocked}
                    onClick={() => open({ kind: 'category' })}
                  >
                    <Plus aria-hidden="true" />
                    Add category
                  </button>
                )
              }
            >
              <QueryNotice query={categories} label="Menu categories" />
              <div className="ops-toolbar">
                <SearchField
                  label="Search categories"
                  value={catList.search}
                  onChange={catList.setSearch}
                />
                <label>
                  Category status
                  <select
                    value={categoryStatus}
                    onChange={(e) => {
                      setCategoryStatus(e.target.value);
                      catList.reset();
                    }}
                  >
                    <option value="all">All categories</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </label>
              </div>
              <ul className="ops-card-grid">
                {catList.rows.map((c) => (
                  <li className="ops-card" key={c.id}>
                    <header>
                      <span className="ops-badge">{c.code}</span>
                      <Badge value={c.isActive ? 'active' : 'inactive'} />
                    </header>
                    <h3>{label(c.nameI18n)}</h3>
                    <dl>
                      <div>
                        <dt>Parent</dt>
                        <dd>
                          {c.parentId
                            ? label(
                                categories.data?.find((p) => p.id === c.parentId)?.nameI18n ?? {
                                  en: 'Unavailable parent',
                                },
                              )
                            : 'Top level'}
                        </dd>
                      </div>
                      <div>
                        <dt>Menu position</dt>
                        <dd>{c.sortOrder}</dd>
                      </div>
                      <div>
                        <dt>Products</dt>
                        <dd>{c._count.items}</dd>
                      </div>
                      <div>
                        <dt>Child categories</dt>
                        <dd>{c._count.children}</dd>
                      </div>
                    </dl>
                    {c.descriptionI18n?.en && <p className="ops-note">{c.descriptionI18n.en}</p>}
                    {canCategories && (
                      <footer>
                        <button
                          className="ops-button"
                          disabled={categoryBlocked}
                          onClick={() => open({ kind: 'category', item: c })}
                        >
                          Edit category
                        </button>
                        <button
                          className="ops-button"
                          disabled={categoryBlocked}
                          onClick={() => open({ kind: 'toggle', item: c })}
                        >
                          {c.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </footer>
                    )}
                  </li>
                ))}
              </ul>
              {!catList.rows.length && !categories.isPending && !categories.isError && (
                <Empty title="No matching categories">
                  Add a category or adjust your search and status filter.
                </Empty>
              )}
              {catList.pager}
            </Panel>
          </TabPanel>
          <TabPanel id="tables" active={tab}>
            <Panel
              title="Table directory"
              description="Maintain table labels, seating, sections and delivery directions."
              actions={
                canTables && (
                  <>
                    <button
                      className="ops-button is-primary"
                      disabled={tableBlocked || !outletId}
                      onClick={() => open({ kind: 'table' })}
                    >
                      Add table
                    </button>
                    <Link className="ops-button" to="/management/destinations">
                      Manage destinations
                    </Link>
                  </>
                )
              }
            >
              {!outletId ? (
                <Empty title="No outlet selected">
                  An outlet is required to manage table destinations.
                </Empty>
              ) : (
                <>
                  <QueryNotice query={tables} label="Tables" />
                  <QueryNotice query={merges} label="Table groups" />
                  <div className="ops-toolbar">
                    <SearchField
                      label="Search restaurant tables"
                      value={tableList.search}
                      onChange={tableList.setSearch}
                    />
                    <label>
                      Table section
                      <select
                        value={tableSection}
                        onChange={(e) => {
                          setTableSection(e.target.value);
                          tableList.reset();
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
                      Grouping filter
                      <select
                        value={tableStatus}
                        onChange={(e) => {
                          setTableStatus(e.target.value);
                          tableList.reset();
                        }}
                      >
                        <option value="all">All tables</option>
                        <option value="individual">Ungrouped</option>
                        <option value="grouped">Grouped</option>
                      </select>
                    </label>
                  </div>
                  <ul className="ops-card-grid">
                    {tableList.rows.map((t) => (
                      <li className="ops-card" key={t.id}>
                        <header>
                          <h3>{t.label}</h3>
                          <span className="ops-badge">
                            {merges.isError
                              ? 'Group status unavailable'
                              : grouped.has(t.id)
                                ? 'Grouped'
                                : 'Individual'}
                          </span>
                        </header>
                        <dl>
                          <div>
                            <dt>Section</dt>
                            <dd>{t.section || 'Not set'}</dd>
                          </div>
                          <div>
                            <dt>Seats</dt>
                            <dd>{t.seats ?? 'Not set'}</dd>
                          </div>
                        </dl>
                        <p className="ops-note">
                          {t.directions || 'No delivery instructions configured.'}
                        </p>
                        {canTables && (
                          <footer>
                            <button
                              className="ops-button"
                              disabled={tableBlocked}
                              onClick={() => open({ kind: 'table', item: t })}
                            >
                              Edit table
                            </button>
                          </footer>
                        )}
                      </li>
                    ))}
                  </ul>
                  {!tableList.rows.length && !tables.isError && !tables.isPending && (
                    <Empty title="No matching tables">
                      Add a table or change your search and section filters.
                    </Empty>
                  )}
                  {tableList.pager}
                </>
              )}
            </Panel>
          </TabPanel>
          <TabPanel id="groups" active={tab}>
            <Panel
              title="Combine tables for service"
              description="Choose 2–20 ungrouped tables from this outlet. Ungrouped does not mean vacant: check service before combining."
              actions={
                canTables && (
                  <button
                    className="ops-button is-primary"
                    disabled={tableBlocked || selection.length < 2 || selection.length > 20}
                    onClick={() => open({ kind: 'merge' })}
                  >
                    Review {selection.length} selected tables
                  </button>
                )
              }
            >
              {!outletId ? (
                <Empty title="Choose an outlet">
                  Table grouping is available after an outlet has tables.
                </Empty>
              ) : (
                <>
                  <QueryNotice query={tables} label="Tables" />
                  <QueryNotice query={merges} label="Table groups" />
                  {merges.data && merges.data.length >= 200 && (
                    <p className="ops-feedback is-warning">
                      The latest 200 groups are shown. Older active memberships may not appear here;
                      the server checks every selected table before combining.
                    </p>
                  )}
                  <div className="ops-toolbar">
                    <SearchField
                      label="Search tables to combine"
                      value={pickerList.search}
                      onChange={pickerList.setSearch}
                    />
                    <strong>{selection.length} selected</strong>
                    {canTables && (
                      <button
                        className="ops-button"
                        disabled={!selection.length || mutate.isPending}
                        onClick={() => setSelected({ scope, ids: [] })}
                      >
                        Clear selection
                      </button>
                    )}
                  </div>
                  <div className="restaurant-table-picker">
                    {pickerList.rows.map((t) => (
                      <label
                        key={t.id}
                        className={`restaurant-table-choice ${grouped.has(t.id) ? 'is-grouped' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={selection.includes(t.id)}
                          disabled={
                            !canTables ||
                            tableBlocked ||
                            grouped.has(t.id) ||
                            (selection.length >= 20 && !selection.includes(t.id))
                          }
                          onChange={() => toggleTable(t.id)}
                        />
                        <span>
                          <strong>{t.label}</strong>
                          <small>
                            {t.section || 'No section'} · {t.seats ?? '—'} seats ·{' '}
                            {grouped.has(t.id) ? 'Already grouped' : 'Available for grouping'}
                          </small>
                        </span>
                      </label>
                    ))}
                  </div>
                  {pickerList.pager}
                  <p className="ops-help">
                    Selection is retained across search and pages, and applies only to this outlet.
                    Recently grouped or removed tables are excluded automatically.
                  </p>
                </>
              )}
            </Panel>
            <Panel
              title="Group history"
              description="Active and dissolved groups from the latest 200 records."
            >
              <div className="ops-toolbar">
                <SearchField
                  label="Search table groups"
                  value={groupList.search}
                  onChange={groupList.setSearch}
                />
                <label>
                  Group status
                  <select
                    value={groupStatus}
                    onChange={(e) => {
                      setGroupStatus(e.target.value);
                      groupList.reset();
                    }}
                  >
                    <option value="all">All groups</option>
                    <option value="active">Active</option>
                    <option value="dissolved">Dissolved</option>
                  </select>
                </label>
              </div>
              <ul className="ops-records">
                {groupList.rows.map((m) => (
                  <li key={m.id}>
                    <div>
                      <strong>{m.label}</strong>
                      <small>
                        {m.members
                          .filter((t) => m.status !== 'active' || !t.leftAt)
                          .map((t) => t.table.label)
                          .join(' + ')}
                      </small>
                      <Badge value={m.status} />
                      {m.createdAt && <small>{new Date(m.createdAt).toLocaleString()}</small>}
                    </div>
                    {canTables && m.status === 'active' && (
                      <button
                        className="ops-button"
                        disabled={tableBlocked}
                        onClick={() => open({ kind: 'split', item: m })}
                      >
                        Split group
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {!groupList.rows.length && !merges.isError && !merges.isPending && (
                <Empty title="No matching groups">
                  Groups appear after tables are combined for service.
                </Empty>
              )}
              {groupList.pager}
            </Panel>
          </TabPanel>
          {activeEdit && (
            <Dialog
              key={
                scope + activeEdit.kind + ('item' in activeEdit ? (activeEdit.item?.id ?? '') : '')
              }
              title={
                activeEdit.kind === 'category'
                  ? activeEdit.item
                    ? 'Edit menu category'
                    : 'Add menu category'
                  : activeEdit.kind === 'table'
                    ? activeEdit.item
                      ? 'Edit table'
                      : 'Add table'
                    : activeEdit.kind === 'merge'
                      ? 'Review table group'
                      : activeEdit.kind === 'split'
                        ? 'Split table group'
                        : 'Change category availability'
              }
              busy={mutate.isPending}
              close={() => setEdit(null)}
            >
              <RestaurantForm
                edit={activeEdit}
                propertyId={propertyId}
                outletId={outletId}
                categories={categories.data ?? []}
                tables={tables.data ?? []}
                selected={selection}
                busy={mutate.isPending}
                blocked={blocked}
                error={mutate.error?.message ?? ''}
                save={(w) => mutate.mutate(w)}
              />
            </Dialog>
          )}
        </>
      ) : (
        !accessible.isPending &&
        !accessible.isError &&
        (!admin || !propertyQuery.isPending) && (
          <Empty title="No restaurant scope available">
            Your account needs an assigned property or outlet to view restaurant setup.
          </Empty>
        )
      )}
    </main>
  );
}
function RestaurantForm({
  edit,
  propertyId,
  outletId,
  categories,
  tables,
  selected,
  busy,
  blocked,
  error,
  save,
}: {
  edit: Edit;
  propertyId: string;
  outletId: string;
  categories: Category[];
  tables: Table[];
  selected: string[];
  busy: boolean;
  blocked: boolean;
  error: string;
  save: (w: Write) => void;
}) {
  const [validation, setValidation] = useState(''),
    [review, setReview] = useState(''),
    [reason, setReason] = useState(''),
    [groupLabel, setGroupLabel] = useState('');
  const token = JSON.stringify([edit, selected, reason, groupLabel]),
    needsReview = ['merge', 'split', 'toggle'].includes(edit.kind),
    changed =
      (edit.kind === 'split' && edit.item.status !== 'active') ||
      (edit.kind === 'merge' && (selected.length < 2 || selected.length > 20));
  const ancestors = (id: string): boolean => {
    if (edit.kind !== 'category' || !edit.item) return false;
    let cursor: string | null | undefined = id;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      if (cursor === edit.item.id) return true;
      seen.add(cursor);
      cursor = categories.find((c) => c.id === cursor)?.parentId;
    }
    return false;
  };
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || blocked || changed) return;
    setValidation('');
    const f = new FormData(e.currentTarget),
      val = (k: string) => String(f.get(k) ?? '').trim();
    try {
      if (needsReview && review !== token) throw new Error('Review and confirm this action.');
      let w: Write;
      switch (edit.kind) {
        case 'category': {
          const nameI18n = { ...edit.item?.nameI18n, en: val('name') },
            parentId = val('parentId') || null,
            values = {
              code: val('code'),
              nameI18n,
              sortOrder: Number(val('sortOrder')),
              descriptionI18n: { ...edit.item?.descriptionI18n, en: val('description') },
              ...(edit.item && parentId === edit.item.parentId ? {} : { parentId }),
            };
          w = {
            path: `/api/v1/admin/menu-categories${edit.item ? '/' + edit.item.id : ''}`,
            method: edit.item ? 'PUT' : 'POST',
            body: edit.item
              ? UpdateMenuCategorySchema.parse(values)
              : CreateMenuCategorySchema.parse({ propertyId, ...values }),
          };
          break;
        }
        case 'table': {
          const values = {
            label: val('label'),
            section: val('section'),
            directions: val('directions'),
            ...(val('seats') ? { seats: Number(val('seats')) } : {}),
            ...(val('mapUrl') ? { mapUrl: val('mapUrl') } : {}),
          };
          if (values.mapUrl && !/^https?:\/\//i.test(values.mapUrl))
            throw new Error('Map URL must use HTTP or HTTPS.');
          w = {
            path: `/api/v1/admin/tables${edit.item ? '/' + edit.item.id : ''}`,
            method: edit.item ? 'PUT' : 'POST',
            body: edit.item
              ? UpdateTableSchema.parse(values)
              : CreateTableSchema.parse({ outletId, ...values }),
          };
          break;
        }
        case 'merge':
          w = {
            path: '/api/v1/admin/table-merges',
            body: MergeTablesSchema.parse({ outletId, label: groupLabel, tableIds: selected }),
          };
          break;
        case 'split':
          w = {
            path: `/api/v1/admin/table-merges/${edit.item.id}/split`,
            body: SplitTablesSchema.parse({ reason }),
          };
          break;
        case 'toggle':
          w = {
            path: `/api/v1/admin/menu-categories/${edit.item.id}`,
            method: 'PUT',
            body: { isActive: !edit.item.isActive },
          };
          break;
      }
      save(w);
    } catch (e) {
      setValidation(
        e instanceof Error && 'issues' in e
          ? (e as Error & { issues: Array<{ message: string }> }).issues
              .map((i) => i.message)
              .join(' ')
          : e instanceof Error
            ? e.message
            : 'Check the entered values.',
      );
    }
  }
  return (
    <form
      className="ops-form"
      onSubmit={submit}
      onChange={(e) => {
        if (!(e.target instanceof HTMLInputElement && e.target.type === 'checkbox')) setReview('');
      }}
    >
      {edit.kind === 'category' && (
        <>
          <label>
            Category name
            <input
              name="name"
              required
              maxLength={120}
              defaultValue={edit.item?.nameI18n.en ?? ''}
            />
          </label>
          <label>
            Category code
            <input
              name="code"
              required
              maxLength={60}
              pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
              defaultValue={edit.item?.code ?? ''}
            />
          </label>
          <label>
            Parent category
            <select name="parentId" defaultValue={edit.item?.parentId ?? ''}>
              <option value="">Top level</option>
              {categories
                .filter((c) => (c.isActive || c.id === edit.item?.parentId) && !ancestors(c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {label(c.nameI18n)}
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
              defaultValue={edit.item?.sortOrder ?? 0}
              required
            />
          </label>
          <label className="span-2">
            Category description
            <textarea
              name="description"
              maxLength={500}
              defaultValue={edit.item?.descriptionI18n?.en ?? ''}
            />
          </label>
          <p>
            Existing translations are preserved. Parent choices exclude this category and its
            descendants.
          </p>
        </>
      )}
      {edit.kind === 'table' && (
        <>
          <label>
            Table label
            <input name="label" required maxLength={48} defaultValue={edit.item?.label ?? ''} />
          </label>
          <label>
            Section
            <input name="section" maxLength={80} defaultValue={edit.item?.section ?? ''} />
          </label>
          <label>
            Seats
            <input
              name="seats"
              type="number"
              min="1"
              max="100"
              step="1"
              required={edit.item?.seats != null}
              defaultValue={edit.item?.seats ?? ''}
            />
          </label>
          <label className="span-2">
            Delivery instructions
            <textarea
              name="directions"
              maxLength={1000}
              defaultValue={edit.item?.directions ?? ''}
            />
          </label>
          <label className="span-2">
            Map URL
            <input
              name="mapUrl"
              type="url"
              required={!!edit.item?.mapUrl}
              defaultValue={edit.item?.mapUrl ?? ''}
            />
          </label>
          <p>
            Clear section or instructions by leaving them blank. Existing seat counts and map URLs
            can be replaced with valid values.
          </p>
        </>
      )}
      {edit.kind === 'merge' && (
        <>
          <label className="span-2">
            Combined table label
            <input
              value={groupLabel}
              onChange={(e) => setGroupLabel(e.target.value)}
              maxLength={80}
              required
              placeholder="Terrace party table"
            />
          </label>
          <div className="span-2">
            <h3>{selected.length} selected tables</h3>
            <ul className="ops-records">
              {selected.map((id) => (
                <li key={id}>
                  <strong>{tables.find((t) => t.id === id)?.label ?? 'Unavailable table'}</strong>
                </li>
              ))}
            </ul>
          </div>
          <p>
            The server checks outlet membership and every active group before combining. Check the
            service floor before confirming.
          </p>
        </>
      )}
      {edit.kind === 'split' && (
        <>
          <p>
            Return {edit.item.label} to individual service:{' '}
            {edit.item.members
              .filter((m) => !m.leftAt)
              .map((m) => m.table.label)
              .join(' + ')}
            .
          </p>
          <label className="span-2">
            Reason for splitting
            <ReasonField
              category="split"
              value={reason}
              onValueChange={(reasonText) => setReason(reasonText)}
              minLength={3}
              maxLength={500}
              required
            />
          </label>
        </>
      )}
      {edit.kind === 'toggle' && (
        <p>
          {edit.item.isActive ? 'Deactivate' : 'Activate'} “{label(edit.item.nameI18n)}”. Category
          history is retained. Active child categories must be moved or deactivated before their
          parent can be deactivated.
        </p>
      )}
      {needsReview && (
        <label className="ops-review">
          <input
            type="checkbox"
            checked={review === token}
            onChange={(e) => setReview(e.target.checked ? token : '')}
          />
          I have reviewed the details and confirm this action.
        </label>
      )}
      {(validation || error || changed) && (
        <p className="ops-feedback is-error" role="alert">
          {validation ||
            error ||
            (edit.kind === 'split'
              ? 'This group is no longer active. Close the panel and review the latest history.'
              : 'The available table selection changed. Review 2–20 tables before continuing.')}
        </p>
      )}
      {blocked && (
        <p className="ops-feedback is-warning">
          Changes are paused while offline or while required records are unavailable. Your entries
          are retained.
        </p>
      )}
      <div className="ops-actions">
        <button
          className={`ops-button ${edit.kind === 'split' || edit.kind === 'toggle' ? 'is-danger' : 'is-primary'}`}
          disabled={busy || blocked || changed || (needsReview && review !== token)}
        >
          {busy
            ? 'Saving…'
            : edit.kind === 'category'
              ? 'Save category'
              : edit.kind === 'table'
                ? 'Save table'
                : edit.kind === 'merge'
                  ? 'Confirm table group'
                  : edit.kind === 'split'
                    ? 'Split group'
                    : 'Confirm availability change'}
        </button>
      </div>
    </form>
  );
}
