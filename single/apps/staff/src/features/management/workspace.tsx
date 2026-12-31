import { canSee, accessPages, task } from '../../lib/portal-policy.js';
import { Link, useRouterState } from '@tanstack/react-router';
import { DelegatedDirectory } from './delegated-directory.js';
import { GuestCardPrint } from '@hotelqr/guest-card-ui';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useWorkspaceScope } from '../../lib/workspace-scope.js';
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { QueryNotice, useOnline } from '../operations/ui.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import type { PropertyIntegrationConfig, FirsProviderConfigInput } from '@hotelqr/contracts';
import { api, fetchStaffBlob } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { WorkspaceContext, type MutationInput } from './context.js';
import type {
  Property,
  Outlet,
  MenuItem,
  MenuCategory,
  OutletMenuItem,
  Room,
  Table,
  FinancialArchive,
} from './types.js';

import { OutletsPage, DestinationsPage, DishesPage } from './records.js';
import { OutletMenuPage } from './outlet-menu.js';
import { integrationValues } from './integration-values.js';
import { QrCardsPage } from './qr-cards.js';
import { catalogueGroups, type CatalogueGroup } from './catalogue-groups.js';

export const managementPages = {
  general: [
    'Settings',
    'General Settings',
    'Hotel identity, guest branding and reservation links.',
  ],
  currencies: [
    'Settings',
    'Currency Settings',
    'Choose the currencies available to guests and maintain display rates.',
  ],
  allergens: ['Settings', 'Allergen Policy', 'Maintain the allergen standard used by every dish.'],
  retention: ['Settings', 'Data Retention', 'Manage retention periods and financial archives.'],
  printers: ['Settings', 'Kitchen Printing', 'Configure the hotel’s kitchen printer connection.'],
  outlets: [
    'Management',
    'Outlet Management',
    'Manage restaurants, bars and in-room dining outlets.',
  ],
  destinations: [
    'Management',
    'Destinations',
    'Maintain room and table details for accurate delivery.',
  ],
  dishes: [
    'Management',
    'Product Catalogue',
    'Manage dishes, allergens, dietary tags and translations.',
  ],
  menu: [
    'Management',
    'Outlet Menus',
    'Set outlet prices, stations, promotions and recommendations.',
  ],
  information: [
    'Management',
    'Guest information cards',
    'Print the hotel directory and house notices.',
  ],
  qr: [
    'Management',
    'Print QR Cards',
    'Generate printable QR cards for rooms, tables or an outlet.',
  ],
  providers: [
    'Payment Settings',
    'Payment Providers',
    'Configure the payment provider for this hotel.',
  ],
  firs: [
    'Payment Settings',
    'FIRS eInvoicing',
    'Configure invoicing mode, merchant details and transmission.',
  ],
  pms: [
    'Payment Settings',
    'Room Charges & PMS',
    'Configure the property management connection for room charges.',
  ],
} as const;
export type ManagementPage = keyof typeof managementPages;
function readScope(key: string) {
  try {
    return sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function ManagementWorkspace({
  page,
  catalogueGroup = 'all',
}: {
  page: ManagementPage;
  catalogueGroup?: CatalogueGroup;
}) {
  const client = useQueryClient();
  const modern = ['outlets', 'destinations', 'menu', 'qr', 'information', 'dishes'].includes(page);
  const online = useOnline();
  const scopeKey = `hotelqr.management.${currentUser()?.id ?? 'staff'}`;
  const [selectedProperty, setSelectedProperty] = useState(() => readScope(scopeKey + '.property'));
  const [selectedOutlet, setSelectedOutlet] = useState(() => readScope(scopeKey + '.outlet'));
  const [savedVersion, setSavedVersion] = useState(0);
  const [notice, setNotice] = useState('');
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [scopeProtection, setScopeProtection] = useState({ dirty: false, busy: false });
  const needsOutlet = ['destinations', 'menu', 'qr'].includes(page);
  const needsOutlets = needsOutlet || page === 'outlets' || page === 'dishes';
  const needsDishes = page === 'dishes' || page === 'menu';
  const needsLocations = page === 'destinations' || page === 'qr';
  const needsIntegration = ['providers', 'pms', 'printers'].includes(page);
  const user = currentUser();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const administrative =
    user?.roles.filter(
      (r) => !r.outletId && ['property_admin', 'group_admin', 'director'].includes(r.role),
    ) ?? [];
  const properties = useQuery({
    queryKey: ['properties', 'workspace', user?.id, path, user?.grants],
    queryFn: async () => {
      const records = administrative.length
        ? await api<Property[]>('/api/v1/admin/properties')
        : [];
      for (const p of user?.grantProperties ?? []) {
        if (!records.some((r) => r.id === p.id))
          records.push({
            ...p,
            mobileCode: null,
            reservationUrl: null,
            branding: null,
            currencyDisplay: null,
            retentionPolicy: null,
          });
      }
      return records.filter((p) => user && canSee(user, path, p.id));
    },
  });
  const propertyId = properties.data?.some((p) => p.id === selectedProperty)
    ? selectedProperty
    : (properties.data?.[0]?.id ?? '');
  const currentProperty = properties.data?.find((p) => p.id === propertyId);
  const direct = administrative.some((r) => r.propertyId === propertyId);
  const outlets = useQuery({
    queryKey: ['outlets', propertyId],
    enabled: !!propertyId && needsOutlets,
    queryFn: () => api<Outlet[]>(`/api/v1/admin/outlets?propertyId=${propertyId}`),
  });
  const outletId = outlets.data?.some((o) => o.id === selectedOutlet)
    ? selectedOutlet
    : (outlets.data?.find((o) => o.status !== 'inactive')?.id ?? outlets.data?.[0]?.id ?? '');
  const currentOutlet = outlets.data?.find((o) => o.id === outletId);
  useWorkspaceScope({
    propertyId,
    propertyName: currentProperty?.name,
    outletId: needsOutlet ? outletId : undefined,
    outletName: needsOutlet ? currentOutlet?.nameI18n.en : undefined,
  });
  const menuItems = useQuery({
    queryKey: ['menu-items', propertyId],
    enabled: !!propertyId && needsDishes,
    queryFn: () => api<MenuItem[]>(`/api/v1/admin/menu-items?propertyId=${propertyId}`),
  });
  const menuCategories = useQuery({
    queryKey: ['menu-categories', propertyId],
    enabled: !!propertyId && page === 'dishes',
    queryFn: () => api<MenuCategory[]>(`/api/v1/admin/menu-categories?propertyId=${propertyId}`),
  });
  const outletMenu = useQuery({
    queryKey: ['outlet-menu', outletId],
    enabled: !!outletId && page === 'menu',
    queryFn: () => api<OutletMenuItem[]>(`/api/v1/admin/outlet-menu?outletId=${outletId}`),
  });
  const rooms = useQuery({
    queryKey: ['rooms', propertyId],
    enabled: !!propertyId && needsLocations,
    queryFn: () => api<Room[]>(`/api/v1/admin/rooms?propertyId=${propertyId}`),
  });
  const tables = useQuery({
    queryKey: ['tables', outletId],
    enabled: !!outletId && needsLocations,
    queryFn: () => api<Table[]>(`/api/v1/admin/tables?outletId=${outletId}`),
  });
  const financialArchives = useQuery({
    queryKey: ['financial-archives', propertyId],
    enabled: !!propertyId && page === 'retention',
    queryFn: () =>
      api<FinancialArchive[]>(`/api/v1/admin/properties/${propertyId}/financial-archives`),
  });
  const integrationConfig = useQuery({
    queryKey: ['integration-config', propertyId],
    enabled: !!propertyId && needsIntegration,
    queryFn: () =>
      api<PropertyIntegrationConfig>(`/api/v1/admin/properties/${propertyId}/integrations`),
  });
  const firsConfig = useQuery({
    queryKey: ['firs-config', propertyId],
    enabled: !!propertyId && page === 'firs',
    queryFn: () =>
      api<FirsProviderConfigInput>(`/api/v1/admin/properties/${propertyId}/integrations/firs`),
  });
  const mutate = useMutation<unknown, Error, MutationInput>({
    networkMode: modern ? 'always' : 'online',
    retry: 0,
    mutationFn: async ({ path, body, method = 'POST', mergeIntegration }) => {
      if (modern && !navigator.onLine) throw new Error('You are offline. Reconnect before saving.');
      const payload = mergeIntegration
        ? {
            ...integrationValues(await api<PropertyIntegrationConfig>(path)),
            ...(body as Partial<PropertyIntegrationConfig>),
          }
        : body;
      return api(path, {
        method,
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
    },
    onMutate: () => setNotice(''),
    onSuccess: async (_, variables) => {
      const keys = variables.path.includes('/brand')
        ? ['brand-settings', 'brand-preview', 'properties']
        : variables.path.includes('/integrations')
          ? ['integration-config', 'firs-config']
          : variables.path.includes('/properties')
            ? ['properties', 'financial-archives']
            : variables.path.includes('/outlets')
              ? ['outlets']
              : variables.path.includes('/menu-items')
                ? ['menu-items', 'outlet-menu', 'product-stock']
                : variables.path.includes('/rooms')
                  ? ['rooms']
                  : variables.path.includes('/tables')
                    ? ['tables']
                    : ['outlet-menu'];
      await Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] })));
      setSettingsDirty(false);
      setNotice('Changes saved.');
      setSavedVersion((version) => version + 1);
    },
  });
  useBlocker({
    shouldBlockFn: () =>
      mutate.isPending || (settingsDirty && !window.confirm('Discard unsaved settings?')),
    enableBeforeUnload: settingsDirty || mutate.isPending,
  });
  const queries = [
    properties,
    ...(needsOutlets && !['destinations', 'dishes'].includes(page) ? [outlets] : []),
    ...(needsDishes && page !== 'dishes' ? [menuItems] : []),
    ...(page === 'menu' && outletId ? [outletMenu] : []),
    ...(needsLocations && !['destinations', 'qr'].includes(page)
      ? [rooms, ...(outletId ? [tables] : [])]
      : []),
    ...(page === 'retention' ? [financialArchives] : []),
    ...(needsIntegration ? [integrationConfig] : []),
    ...(page === 'firs' ? [firsConfig] : []),
  ];
  const failed = queries.find((query) => query.isError);
  const loading = queries.some((query) => query.isFetching && query.data === undefined);
  const metadata =
    page === 'dishes'
      ? [
          'Product Catalogue',
          catalogueGroups[catalogueGroup].title,
          catalogueGroups[catalogueGroup].description,
        ]
      : managementPages[page];
  function changeScope(kind: 'property' | 'outlet', value: string) {
    if (mutate.isPending || scopeProtection.busy) return;
    if (scopeProtection.dirty && !window.confirm('Discard unsaved product workspace changes?'))
      return;
    if (settingsDirty && !window.confirm('Discard unsaved settings?')) return;
    setSettingsDirty(false);
    setScopeProtection({ dirty: false, busy: false });
    try {
      sessionStorage.setItem(scopeKey + '.' + kind, value);
    } catch {
      /* Session preferences are optional. */
    }
    if (kind === 'property') setSelectedProperty(value);
    else setSelectedOutlet(value);
    setNotice('');
    mutate.reset();
  }
  return (
    <main className={`staff-page management-page${modern ? ' ops-workspace' : ''}`}>
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">{metadata[0]}</span>
          <h1>{metadata[1]}</h1>
          <p>{metadata[2]}</p>
        </div>
        {modern && (
          <button
            className="ops-button"
            disabled={!online || mutate.isPending}
            onClick={() => {
              void properties.refetch();
              if (!propertyId) return;
              if (needsOutlets) void outlets.refetch();
              if (needsDishes) void menuItems.refetch();
              if (page === 'dishes') void menuCategories.refetch();
              if (page === 'menu' && outletId) void outletMenu.refetch();
              if (page === 'qr')
                for (const key of ['qr-approved-design', 'qr-approved-preview'])
                  void client.invalidateQueries({ queryKey: [key, propertyId] });
              if (page === 'information')
                for (const key of ['guest-card-published', 'guest-card-proof'])
                  void client.invalidateQueries({ queryKey: [key, propertyId] });
              if (needsLocations) {
                void rooms.refetch();
                if (outletId) void tables.refetch();
              }
            }}
          >
            <RefreshCw aria-hidden="true" />
            Refresh
          </button>
        )}
      </header>
      {modern && !online && (
        <p className="ops-feedback is-warning" role="status">
          Offline. Changes are paused until you reconnect.
        </p>
      )}
      {user && (
        <nav aria-label="Related management pages" className="portal-links">
          {(
            [
              'outlets',
              'destinations',
              'dishes',
              'outlet-menu',
              'qr-cards',
              'guest-information',
            ] as const
          ).map((part) => {
            const to = `/management/${part}` as const;
            if (!canSee(user, to, propertyId || undefined)) return null;
            return (
              <Link
                key={part}
                to={to}
                aria-current={
                  path === to || (part === 'dishes' && page === 'dishes') ? 'page' : undefined
                }
              >
                {accessPages[to]}
              </Link>
            );
          })}
        </nav>
      )}
      <div className="scope-bar">
        <label>
          Property
          <select
            aria-label="Property"
            value={propertyId}
            disabled={mutate.isPending || scopeProtection.busy || properties.isLoading}
            onChange={(event) => changeScope('property', event.target.value)}
          >
            {properties.data?.map((property) => (
              <option key={property.id} value={property.id}>
                {property.name}
              </option>
            ))}
          </select>
        </label>
        {needsOutlet && (
          <label>
            Outlet
            <select
              aria-label="Outlet"
              value={outletId}
              disabled={mutate.isPending || scopeProtection.busy || outlets.isLoading}
              onChange={(event) => changeScope('outlet', event.target.value)}
            >
              <option value="">Select outlet</option>
              {outlets.data?.map((outlet) => (
                <option key={outlet.id} value={outlet.id}>
                  {outlet.nameI18n.en ?? Object.values(outlet.nameI18n)[0]}
                  {outlet.status === 'inactive' ? ' (inactive)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {page === 'destinations' && <QueryNotice query={outlets} label="Outlets" />}
      {notice && (
        <p className="form-success" role="status">
          {notice}
        </p>
      )}
      {mutate.error && (
        <p className="form-error" role="alert">
          {mutate.error.message}
        </p>
      )}
      {failed ? (
        <div className="form-error" role="alert">
          <p>{failed.error?.message ?? 'Unable to load this page.'}</p>
          <button
            onClick={() => {
              void failed.refetch();
            }}
          >
            Retry loading
          </button>
        </div>
      ) : loading ? (
        <LoadingSkeleton label={`Loading ${metadata[1].toLowerCase()}…`} />
      ) : !currentProperty ? (
        <p className="panel-empty">No properties are available for your account.</p>
      ) : needsOutlet && page !== 'destinations' && !outletId ? (
        <p className="panel-empty">Create an outlet in Outlet Management to use this page.</p>
      ) : (
        <WorkspaceContext.Provider
          value={{
            propertyId,
            outletId,
            currentProperty,
            currentOutlet,
            outlets,
            menuItems,
            menuCategories,
            outletMenu,
            rooms,
            tables,
            financialArchives,
            integrationConfig,
            firsConfig,
            mutate,
            savedVersion,
            setScopeProtection,
            submit: (handler) => (event) => {
              event.preventDefault();
              if (!mutate.isPending) handler(new FormData(event.currentTarget));
            },
          }}
        >
          <div
            key={`${page}-${propertyId}-${needsOutlet ? outletId : ''}`}
            className="management-content"
            onChangeCapture={(event) => {
              if (!needsOutlets && (event.target as HTMLElement).closest('form'))
                setSettingsDirty(true);
            }}
            aria-busy={mutate.isPending}
          >
            <fieldset className="management-editor-fields" disabled={mutate.isPending}>
              {!direct && ['outlets', 'destinations', 'dishes', 'menu'].includes(page) ? (
                <DelegatedDirectory
                  page={page}
                  group={catalogueGroup}
                  edit={task(user, propertyId, undefined, 'catalogue.edit')}
                />
              ) : page === 'outlets' ? (
                <OutletsPage />
              ) : page === 'destinations' ? (
                <DestinationsPage />
              ) : page === 'dishes' ? (
                <DishesPage group={catalogueGroup} />
              ) : page === 'menu' ? (
                <OutletMenuPage />
              ) : page === 'information' ? (
                <GuestCardPrint
                  key={propertyId}
                  propertyId={propertyId}
                  request={api}
                  fetchBlob={fetchStaffBlob}
                />
              ) : page === 'qr' ? (
                <QrCardsPage />
              ) : null}
            </fieldset>
          </div>
        </WorkspaceContext.Provider>
      )}
    </main>
  );
}
