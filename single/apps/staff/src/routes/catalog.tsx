import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AllergenTagSchema,
  DietaryTagSchema,
  DEFAULT_RETENTION_POLICY,
  EU14_ALLERGENS,
  LanguageTagSchema,
  US9_ALLERGENS,
} from '@hotelqr/contracts';
import type {
  AllergenStandard,
  AllergenTag,
  GenerateQrBatchResponse,
  RetentionPolicy,
  PropertyIntegrationConfig,
  FirsProviderConfigInput,
} from '@hotelqr/contracts';
import { api, ApiError, download } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { MenuPhotoEditor } from '../components/menu-photo-editor.js';
import { GuestExperienceForm } from '../components/guest-experience-form.js';

export const Route = createFileRoute('/catalog')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: CatalogPage,
});

interface Property {
  id: string;
  updatedAt: string;
  mobileCode: string | null;
  reservationUrl: string | null;
  name: string;
  baseCurrency: string;
  timeZone: string;
  locale: string;
  branding: {
    logoUrl?: string | null;
    heroImageUrl?: string | null;
    primaryColor?: string;
    primaryForegroundColor?: string;
    accentColor?: string;
    surfaceColor?: string;
  } | null;
  currencyDisplay: {
    rates?: Record<string, string>;
    updatedAt?: string;
  } | null;
  allergenStandard: AllergenStandard;
  allergenTags: AllergenTag[];
  retentionPolicy: RetentionPolicy | null;
}
interface FinancialArchive {
  id: string;
  calendarYear: number;
  sha256: string;
  sizeBytes: number;
  recordCount: number;
  retainedUntil: string;
}
interface Outlet {
  id: string;
  propertyId: string;
  nameI18n: Record<string, string>;
  type: string;
  _count: { outletMenuItems: number; tables: number };
}
interface MenuItem {
  id: string;
  imageUrl?: string | null;
  propertyId: string;
  sku: string;
  baseNameI18n: Record<string, string>;
  allergenTags: string[];
  dietaryTags: string[];
  categoryId?: string | null;
  category?: { id: string; nameI18n: Record<string, string> } | null;
  translations: Array<{ language: string; version: number; status: string }>;
}
interface MenuCategory {
  id: string;
  nameI18n: Record<string, string>;
  isActive: boolean;
}
interface OutletMenuItem {
  id: string;
  menuItemId: string;
  priceMinor: number;
  currency: string;
  isAvailable: boolean;
  kitchenStation: 'general' | 'hot' | 'cold' | 'bar' | 'pastry';
  menuItem: MenuItem;
  promotions: Array<{
    id: string;
    nameI18n: Record<string, string>;
    priceMinor: number;
    daysOfWeek: number[];
    dailyStart: string | null;
    dailyEnd: string | null;
    startsAt: string | null;
    endsAt: string | null;
    isActive: boolean;
  }>;
  recommendationsFrom: Array<{
    id: string;
    type: 'upsell' | 'cross_sell';
    target: { id: string; menuItem: MenuItem };
  }>;
}
interface Room {
  id: string;
  number: string;
  floor?: string;
  wing?: string;
  section?: string;
  directions?: string;
  mapUrl?: string;
}
interface Table {
  id: string;
  label: string;
  seats?: number;
  section?: string;
  directions?: string;
  mapUrl?: string;
}
const displayCurrencies = ['NGN', 'USD', 'EUR', 'GBP', 'GHS', 'KES', 'ZAR'] as const;

function CatalogPage() {
  const queryClient = useQueryClient();
  const [propertyId, setPropertyId] = useState('');
  const [outletId, setOutletId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [qrBatch, setQrBatch] = useState<GenerateQrBatchResponse | null>(null);

  const properties = useQuery({
    queryKey: ['properties'],
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  useEffect(() => {
    if (!propertyId && properties.data?.[0]) setPropertyId(properties.data[0].id);
  }, [properties.data, propertyId]);
  const outlets = useQuery({
    queryKey: ['outlets', propertyId],
    enabled: Boolean(propertyId),
    queryFn: () => api<Outlet[]>(`/api/v1/admin/outlets?propertyId=${propertyId}`),
  });
  useEffect(() => {
    if (!outletId || !outlets.data?.some((outlet) => outlet.id === outletId))
      setOutletId(outlets.data?.[0]?.id ?? '');
  }, [outlets.data, outletId]);
  const menuItems = useQuery({
    queryKey: ['menu-items', propertyId],
    enabled: Boolean(propertyId),
    queryFn: () => api<MenuItem[]>(`/api/v1/admin/menu-items?propertyId=${propertyId}`),
  });
  const menuCategories = useQuery({
    queryKey: ['menu-categories', propertyId],
    enabled: Boolean(propertyId),
    queryFn: () => api<MenuCategory[]>(`/api/v1/admin/menu-categories?propertyId=${propertyId}`),
  });
  const outletMenu = useQuery({
    queryKey: ['outlet-menu', outletId],
    enabled: Boolean(outletId),
    queryFn: () => api<OutletMenuItem[]>(`/api/v1/admin/outlet-menu?outletId=${outletId}`),
  });
  const rooms = useQuery({
    queryKey: ['rooms', propertyId],
    enabled: Boolean(propertyId),
    queryFn: () => api<Room[]>(`/api/v1/admin/rooms?propertyId=${propertyId}`),
  });
  const tables = useQuery({
    queryKey: ['tables', outletId],
    enabled: Boolean(outletId),
    queryFn: () => api<Table[]>(`/api/v1/admin/tables?outletId=${outletId}`),
  });
  const financialArchives = useQuery({
    queryKey: ['financial-archives', propertyId],
    enabled: Boolean(propertyId),
    queryFn: () =>
      api<FinancialArchive[]>(`/api/v1/admin/properties/${propertyId}/financial-archives`),
  });
  const integrationConfig = useQuery({
    queryKey: ['integration-config', propertyId],
    enabled: Boolean(propertyId),
    queryFn: () =>
      api<PropertyIntegrationConfig>(`/api/v1/admin/properties/${propertyId}/integrations`),
  });
  const firsConfig = useQuery({
    queryKey: ['firs-config', propertyId],
    enabled: Boolean(propertyId),
    queryFn: () =>
      api<FirsProviderConfigInput>(`/api/v1/admin/properties/${propertyId}/integrations/firs`),
  });
  const mayManageGuestDesign = currentUser()?.roles.some(
    (assignment) =>
      !assignment.outletId &&
      (assignment.role === 'group_admin' ||
        (assignment.role === 'property_admin' && assignment.propertyId === propertyId)),
  );
  const currentOutlet = outlets.data?.find((outlet) => outlet.id === outletId);
  const currentProperty = properties.data?.find((property) => property.id === propertyId);
  const unbound = useMemo(
    () =>
      (menuItems.data ?? []).filter(
        (item) => !(outletMenu.data ?? []).some((binding) => binding.menuItemId === item.id),
      ),
    [menuItems.data, outletMenu.data],
  );

  const mutate = useMutation({
    mutationFn: ({
      path,
      body,
      method = 'POST',
    }: {
      path: string;
      body?: unknown;
      method?: string;
    }) => api(path, { method, body: body ? JSON.stringify(body) : undefined }),
    onSuccess: async (_, variables) => {
      setError('');
      setNotice('Saved.');
      if (variables.path.includes('/outlets'))
        await queryClient.invalidateQueries({ queryKey: ['outlets'] });
      if (variables.path.includes('/menu-items'))
        await queryClient.invalidateQueries({ queryKey: ['menu-items'] });
      if (
        variables.path.includes('/outlet-menu') ||
        variables.path.includes('/promotions') ||
        variables.path.includes('/recommendations')
      )
        await queryClient.invalidateQueries({ queryKey: ['outlet-menu'] });
      if (variables.path.includes('/rooms'))
        await queryClient.invalidateQueries({ queryKey: ['rooms'] });
      if (variables.path.includes('/tables'))
        await queryClient.invalidateQueries({ queryKey: ['tables'] });
      if (variables.path.includes('/properties'))
        await queryClient.invalidateQueries({ queryKey: ['properties'] });
      if (variables.path.includes('/financial-archives'))
        await queryClient.invalidateQueries({ queryKey: ['financial-archives'] });
      if (variables.path.includes('/integrations')) {
        await queryClient.invalidateQueries({ queryKey: ['integration-config'] });
        await queryClient.invalidateQueries({ queryKey: ['firs-config'] });
      }
    },
    onError: (reason) => {
      setNotice('');
      setError(reason instanceof ApiError ? reason.message : 'Save failed');
    },
  });

  const submit = (handler: (form: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice('');
    setError('');
    handler(new FormData(event.currentTarget));
    event.currentTarget.reset();
  };

  return (
    <main className="staff-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Sprint M-1</span>
          <h1>Catalog & QR</h1>
          <p>Manage the full path from property to a guest-ready card.</p>
        </div>
      </header>
      <div className="scope-bar">
        <label>
          Property
          <select value={propertyId} onChange={(event) => setPropertyId(event.target.value)}>
            {(properties.data ?? []).map((property) => (
              <option key={property.id} value={property.id}>
                {property.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Outlet
          <select value={outletId} onChange={(event) => setOutletId(event.target.value)}>
            <option value="">Select outlet</option>
            {(outlets.data ?? []).map((outlet) => (
              <option key={outlet.id} value={outlet.id}>
                {outlet.nameI18n.en ?? outlet.nameI18n['en-NG']}
              </option>
            ))}
          </select>
        </label>
      </div>
      {notice ? (
        <p className="form-success" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="admin-grid">
        <Panel title="Property experience" subtitle="Guest branding and display currencies" wide>
          {currentProperty ? (
            <div className="property-experience-grid">
              {mayManageGuestDesign ? (
                <GuestExperienceForm
                  key={currentProperty.id}
                  request={api}
                  property={currentProperty}
                  outlets={outlets.data ?? []}
                  items={menuItems.data ?? []}
                  onSaved={() => queryClient.invalidateQueries({ queryKey: ['properties'] })}
                />
              ) : (
                <p className="form-guidance">
                  A hotel or group administrator can change the customer ordering design.
                </p>
              )}
              <form
                key={`branding-${currentProperty.id}`}
                className="catalog-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  mutate.mutate({
                    path: `/api/v1/admin/properties/${currentProperty.id}`,
                    method: 'PUT',
                    body: {
                      name: form.get('name'),
                      locale: form.get('locale'),
                      mobileCode: form.get('mobileCode') || undefined,
                      reservationUrl: form.get('reservationUrl') || null,
                      branding: {
                        logoUrl: form.get('logoUrl') || null,
                        heroImageUrl: form.get('heroImageUrl') || null,
                        primaryColor: form.get('primaryColor'),
                        primaryForegroundColor: form.get('primaryForegroundColor'),
                        accentColor: form.get('accentColor'),
                        surfaceColor: form.get('surfaceColor'),
                      },
                    },
                  });
                }}
              >
                <label>
                  Property name
                  <input name="name" defaultValue={currentProperty.name} required />
                </label>
                <label>
                  Guest locale
                  <select name="locale" defaultValue={currentProperty.locale}>
                    {LanguageTagSchema.options.map((language) => (
                      <option key={language} value={language}>
                        {language}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Mobile hotel code
                  <input
                    name="mobileCode"
                    defaultValue={currentProperty.mobileCode ?? ''}
                    minLength={3}
                    maxLength={24}
                    pattern="[A-Za-z0-9-]+"
                    placeholder="EKO-HOTEL"
                  />
                </label>
                <label>
                  PMS reservation URL
                  <input
                    name="reservationUrl"
                    type="url"
                    inputMode="url"
                    defaultValue={currentProperty.reservationUrl ?? ''}
                    pattern="https://.*"
                    placeholder="https://book.hotel.example"
                  />
                </label>
                <label>
                  Logo URL
                  <input
                    name="logoUrl"
                    type="url"
                    defaultValue={currentProperty.branding?.logoUrl ?? ''}
                  />
                </label>
                <label>
                  Hero image URL
                  <input
                    name="heroImageUrl"
                    type="url"
                    defaultValue={currentProperty.branding?.heroImageUrl ?? ''}
                  />
                </label>
                {(
                  [
                    ['primaryColor', 'Primary', '#155e45'],
                    ['primaryForegroundColor', 'Primary text', '#ffffff'],
                    ['accentColor', 'Accent', '#b8832f'],
                    ['surfaceColor', 'Page surface', '#f3f1e9'],
                  ] as const
                ).map(([name, label, fallback]) => (
                  <label key={name}>
                    {label}
                    <input
                      name={name}
                      type="color"
                      defaultValue={currentProperty.branding?.[name] ?? fallback}
                    />
                  </label>
                ))}
                <button disabled={mutate.isPending}>Save guest branding</button>
              </form>
              <form
                className="compact-form currency-rate-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const rates = Object.fromEntries(
                    displayCurrencies
                      .filter((currency) => currency !== currentProperty.baseCurrency)
                      .map((currency) => [currency, String(form.get(currency) ?? '').trim()])
                      .filter(([, rate]) => rate),
                  );
                  mutate.mutate({
                    path: `/api/v1/admin/properties/${currentProperty.id}/currency-display`,
                    method: 'PUT',
                    body: { rates },
                  });
                }}
              >
                <p className="span-2 form-guidance">
                  Optional display rates: 1 {currentProperty.baseCurrency} equals the entered
                  amount. Checkout and receipts are still charged in {currentProperty.baseCurrency}.
                </p>
                {displayCurrencies
                  .filter((currency) => currency !== currentProperty.baseCurrency)
                  .map((currency) => (
                    <label key={currency}>
                      {currency}
                      <input
                        name={currency}
                        type="number"
                        min="0.00000001"
                        step="0.00000001"
                        defaultValue={currentProperty.currencyDisplay?.rates?.[currency] ?? ''}
                        placeholder="Disabled"
                      />
                    </label>
                  ))}
                <button disabled={mutate.isPending}>Save display rates</button>
              </form>
              <AllergenPolicyForm
                key={`${currentProperty.id}-${currentProperty.allergenStandard}-${currentProperty.allergenTags.join(',')}`}
                property={currentProperty}
                pending={mutate.isPending}
                save={(standard, tags) =>
                  mutate.mutate({
                    path: `/api/v1/admin/properties/${currentProperty.id}/allergen-policy`,
                    method: 'PUT',
                    body: { standard, tags },
                  })
                }
              />
              <RetentionPolicyForm
                key={`${currentProperty.id}-${JSON.stringify(currentProperty.retentionPolicy)}`}
                policy={currentProperty.retentionPolicy ?? DEFAULT_RETENTION_POLICY}
                pending={mutate.isPending}
                archives={financialArchives.data ?? []}
                save={(body) =>
                  mutate.mutate({
                    path: `/api/v1/admin/properties/${currentProperty.id}/retention-policy`,
                    method: 'PUT',
                    body,
                  })
                }
                archivePriorYear={() =>
                  mutate.mutate({
                    path: `/api/v1/admin/properties/${currentProperty.id}/financial-archives/${new Date().getUTCFullYear() - 1}`,
                  })
                }
              />
              {integrationConfig.data && firsConfig.data ? (
                <IntegrationConfigForm
                  key={`${currentProperty.id}-${JSON.stringify(integrationConfig.data)}-${JSON.stringify(firsConfig.data)}`}
                  integration={integrationConfig.data}
                  firs={firsConfig.data}
                  pending={mutate.isPending}
                  saveIntegration={(body) =>
                    mutate.mutate({
                      path: `/api/v1/admin/properties/${currentProperty.id}/integrations`,
                      method: 'PUT',
                      body,
                    })
                  }
                  saveFirs={(body) =>
                    mutate.mutate({
                      path: `/api/v1/admin/properties/${currentProperty.id}/integrations/firs`,
                      method: 'PUT',
                      body,
                    })
                  }
                />
              ) : null}
            </div>
          ) : (
            <p className="panel-empty">Select a property to edit its guest experience.</p>
          )}
        </Panel>

        <Panel title="1. Outlets" subtitle={`${outlets.data?.length ?? 0} configured`}>
          <form
            className="compact-form"
            onSubmit={submit((form) =>
              mutate.mutate({
                path: '/api/v1/admin/outlets',
                body: {
                  propertyId,
                  nameI18n: { en: form.get('name') },
                  type: form.get('type'),
                  daypartConfig: defaultDayparts,
                  leadTimeMinutes: Number(form.get('leadTime')),
                },
              }),
            )}
          >
            <label>
              Name
              <input name="name" required />
            </label>
            <label>
              Type
              <select name="type">
                <option value="in_room_dining">In-room dining</option>
                <option value="restaurant">Restaurant</option>
                <option value="lobby_bar">Lobby bar</option>
                <option value="pool_bar">Pool bar</option>
                <option value="spa">Spa</option>
              </select>
            </label>
            <label>
              Lead time
              <input name="leadTime" type="number" min="0" defaultValue="20" required />
            </label>
            <button disabled={!propertyId || mutate.isPending}>Add outlet</button>
          </form>
          <ul className="record-list">
            {(outlets.data ?? []).map((outlet) => (
              <li key={outlet.id}>
                <button
                  className={outlet.id === outletId ? 'record-select is-active' : 'record-select'}
                  onClick={() => setOutletId(outlet.id)}
                >
                  <strong>{outlet.nameI18n.en ?? 'Outlet'}</strong>
                  <span>
                    {outlet.type.replaceAll('_', ' ')} · {outlet._count.outletMenuItems} dishes
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel
          title="2. Destinations"
          subtitle={
            currentOutlet?.type === 'in_room_dining'
              ? `${rooms.data?.length ?? 0} rooms`
              : `${tables.data?.length ?? 0} tables`
          }
        >
          {currentOutlet?.type === 'in_room_dining' ? (
            <>
              <form
                className="inline-form"
                onSubmit={submit((form) =>
                  mutate.mutate({
                    path: '/api/v1/admin/rooms',
                    body: {
                      propertyId,
                      number: form.get('number'),
                      floor: form.get('floor') || undefined,
                      wing: form.get('wing') || undefined,
                      section: form.get('section') || undefined,
                      directions: form.get('directions') || undefined,
                      mapUrl: form.get('mapUrl') || undefined,
                    },
                  }),
                )}
              >
                <input name="number" placeholder="Room 412" aria-label="Room number" required />
                <input name="floor" placeholder="Floor" aria-label="Floor" />
                <input name="wing" placeholder="Wing" aria-label="Wing" />
                <input name="section" placeholder="Section" aria-label="Room section" />
                <input name="directions" placeholder="Directions" aria-label="Room directions" />
                <input name="mapUrl" type="url" placeholder="Map URL" aria-label="Room map URL" />
                <button>Add</button>
              </form>
              <div className="token-cloud">
                {(rooms.data ?? []).map((room) => (
                  <span key={room.id} title={room.directions}>
                    {room.number}
                    {room.floor ? ` · floor ${room.floor}` : ''}
                    {room.wing ? ` · ${room.wing}` : ''}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <>
              <form
                className="inline-form"
                onSubmit={submit((form) =>
                  mutate.mutate({
                    path: '/api/v1/admin/tables',
                    body: {
                      outletId,
                      label: form.get('label'),
                      seats: Number(form.get('seats')) || undefined,
                      section: form.get('section') || undefined,
                      directions: form.get('directions') || undefined,
                      mapUrl: form.get('mapUrl') || undefined,
                    },
                  }),
                )}
              >
                <input name="label" placeholder="Table 8" aria-label="Table label" required />
                <input name="seats" type="number" min="1" placeholder="Seats" aria-label="Seats" />
                <input name="section" placeholder="Section" aria-label="Table section" />
                <input name="directions" placeholder="Directions" aria-label="Table directions" />
                <input name="mapUrl" type="url" placeholder="Map URL" aria-label="Table map URL" />
                <button disabled={!outletId}>Add</button>
              </form>
              <div className="token-cloud">
                {(tables.data ?? []).map((table) => (
                  <span key={table.id}>{table.label}</span>
                ))}
              </div>
            </>
          )}
        </Panel>

        <Panel title="3. Dish library" subtitle={`${menuItems.data?.length ?? 0} dishes`} wide>
          <form
            className="catalog-form"
            onSubmit={submit((form) =>
              mutate.mutate({
                path: '/api/v1/admin/menu-items',
                body: {
                  propertyId,
                  sku: form.get('sku'),
                  baseNameI18n: { en: form.get('name') },
                  baseDescI18n: { en: form.get('description') || '' },
                  categoryId: form.get('categoryId') || null,
                  allergenTags: form.getAll('allergens'),
                  dietaryTags: form.getAll('dietary'),
                  imageUrl: form.get('imageUrl') || null,
                },
              }),
            )}
          >
            <label>
              SKU
              <input name="sku" required />
            </label>
            <label>
              Dish name
              <input name="name" required />
            </label>
            <label>
              Category
              <select name="categoryId">
                <option value="">Uncategorised</option>
                {(menuCategories.data ?? [])
                  .filter((category) => category.isActive)
                  .map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.nameI18n.en ?? Object.values(category.nameI18n)[0]}
                    </option>
                  ))}
              </select>
            </label>
            <label className="span-2">
              Description
              <textarea name="description" rows={2} />
            </label>
            <label className="span-2">
              Dish photo URL
              <input
                name="imageUrl"
                type="url"
                placeholder="https://your-image-host.example/dish.jpg"
              />
              <small>Use a photo of this exact dish. HTTPS is recommended.</small>
            </label>
            <fieldset className="span-2">
              <legend>Dietary tags</legend>
              <div className="check-row">
                {DietaryTagSchema.options.map((tag) => (
                  <label key={tag}>
                    <input type="checkbox" name="dietary" value={tag} />
                    {tag.replaceAll('_', ' ')}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="span-2">
              <legend>Structured allergens</legend>
              <div className="check-row">
                {(currentProperty?.allergenTags ?? AllergenTagSchema.options).map((tag) => (
                  <label key={tag}>
                    <input type="checkbox" name="allergens" value={tag} />
                    {tag.replaceAll('_', ' ')}
                  </label>
                ))}
              </div>
            </fieldset>
            <button disabled={!propertyId || mutate.isPending}>Create dish</button>
          </form>
          <div className="table-wrap" tabIndex={0} aria-label="Menu items">
            <table>
              <thead>
                <tr>
                  <th>Dish</th>
                  <th>Photo</th>
                  <th>Tags</th>
                  <th>Category</th>
                  <th>Translation</th>
                </tr>
              </thead>
              <tbody>
                {(menuItems.data ?? []).map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.baseNameI18n.en ?? item.sku}</strong>
                      <span>{item.sku}</span>
                    </td>
                    <td>
                      <MenuPhotoEditor
                        key={`${item.id}-${item.imageUrl ?? ''}`}
                        item={{
                          id: item.id,
                          name: item.baseNameI18n.en ?? item.sku,
                          imageUrl: item.imageUrl,
                        }}
                        request={api}
                        disabled={!mayManageGuestDesign}
                        onSaved={() =>
                          queryClient.invalidateQueries({ queryKey: ['menu-items', propertyId] })
                        }
                      />
                    </td>
                    <td>{[...item.dietaryTags, ...item.allergenTags].join(', ') || '—'}</td>
                    <td>
                      <select
                        aria-label={`Category for ${item.baseNameI18n.en ?? item.sku}`}
                        value={item.categoryId ?? ''}
                        onChange={(event) =>
                          mutate.mutate({
                            path: `/api/v1/admin/menu-items/${item.id}`,
                            method: 'PUT',
                            body: { categoryId: event.target.value || null },
                          })
                        }
                      >
                        <option value="">Uncategorised</option>
                        {(menuCategories.data ?? [])
                          .filter((category) => category.isActive)
                          .map((category) => (
                            <option key={category.id} value={category.id}>
                              {category.nameI18n.en ?? Object.values(category.nameI18n)[0]}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td>
                      <TranslationForm
                        pending={mutate.isPending}
                        save={(body) =>
                          mutate.mutate({
                            path: `/api/v1/admin/menu-items/${item.id}/translations`,
                            body,
                          })
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="4. Outlet menu" subtitle={`${outletMenu.data?.length ?? 0} live bindings`}>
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
              Price ({currentProperty?.baseCurrency ?? 'NGN'})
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
            <button disabled={!outletId || unbound.length === 0}>Add to outlet</button>
          </form>
          <ul className="record-list">
            {(outletMenu.data ?? []).map((binding) => (
              <li key={binding.id}>
                <div className="bound-item merchandising-item">
                  <div>
                    <strong>{binding.menuItem.baseNameI18n.en}</strong>
                    <span>{formatMoney(binding.priceMinor, binding.currency)}</span>
                    <label>
                      Station
                      <select
                        value={binding.kitchenStation}
                        onChange={(event) =>
                          mutate.mutate({
                            path: `/api/v1/admin/outlet-menu/${binding.id}`,
                            method: 'PUT',
                            body: { kitchenStation: event.target.value },
                          })
                        }
                      >
                        <option value="general">General</option>
                        <option value="hot">Hot</option>
                        <option value="cold">Cold</option>
                        <option value="bar">Bar</option>
                        <option value="pastry">Pastry</option>
                      </select>
                    </label>
                  </div>
                  <button
                    className="danger-link"
                    onClick={() =>
                      mutate.mutate({
                        path: `/api/v1/admin/outlet-menu/${binding.id}`,
                        method: 'DELETE',
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
                <details className="merchandising-editor">
                  <summary>Promotions & recommendations</summary>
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
                        <button
                          className="danger-link"
                          onClick={() =>
                            mutate.mutate({
                              path: `/api/v1/admin/promotions/${promotion.id}`,
                              method: 'DELETE',
                            })
                          }
                        >
                          Delete
                        </button>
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
                </details>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="5. Print QR cards" subtitle="Stable across rotations">
          <form
            className="compact-form"
            onSubmit={submit(async (form) => {
              try {
                const batch = await api<GenerateQrBatchResponse>('/api/v1/admin/qr/generate', {
                  method: 'POST',
                  body: JSON.stringify({
                    outletId,
                    type: form.get('type'),
                    placement: form.get('placement'),
                  }),
                });
                setQrBatch(batch);
                setError('');
              } catch (reason) {
                setError(reason instanceof Error ? reason.message : 'QR generation failed');
              }
            })}
          >
            <label>
              Destination type
              <select
                name="type"
                defaultValue={currentOutlet?.type === 'in_room_dining' ? 'room' : 'table'}
              >
                <option value="room">Every room</option>
                <option value="table">Every table</option>
                <option value="outlet">Generic outlet</option>
              </select>
            </label>
            <label>
              Print placement
              <select name="placement">
                <option value="nightstand">Nightstand</option>
                <option value="desk">Desk</option>
                <option value="bathroom">Bathroom</option>
                <option value="table_tent">Table tent</option>
              </select>
            </label>
            <button disabled={!outletId}>Generate batch</button>
          </form>
          {qrBatch ? (
            <div className="qr-result">
              <strong>{qrBatch.generated} cards ready</strong>
              <p>Each printed URL remains valid after server-side rotation.</p>
              <button onClick={() => download(qrBatch.pdfPath)}>Download print-ready PDF</button>
            </div>
          ) : (
            <p className="panel-empty">Generate a batch after destinations are configured.</p>
          )}
        </Panel>
      </div>
    </main>
  );
}

function Panel({
  title,
  subtitle,
  wide = false,
  children,
}: {
  title: string;
  subtitle: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className={wide ? 'staff-panel admin-panel span-2' : 'staff-panel admin-panel'}>
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function AllergenPolicyForm({
  property,
  pending,
  save,
}: {
  property: Property;
  pending: boolean;
  save: (standard: AllergenStandard, tags: AllergenTag[]) => void;
}) {
  const [standard, setStandard] = useState(property.allergenStandard);
  const [tags, setTags] = useState<AllergenTag[]>(property.allergenTags);
  const selectStandard = (next: AllergenStandard) => {
    setStandard(next);
    if (next === 'eu14') setTags([...EU14_ALLERGENS]);
    if (next === 'us9') setTags([...US9_ALLERGENS]);
  };
  return (
    <form
      className="catalog-form allergen-policy-form"
      onSubmit={(event) => {
        event.preventDefault();
        save(standard, tags);
      }}
    >
      <label>
        Jurisdictional allergen standard
        <select
          value={standard}
          onChange={(event) => selectStandard(event.currentTarget.value as AllergenStandard)}
        >
          <option value="eu14">EU-14</option>
          <option value="us9">US-9</option>
          <option value="custom">Other / custom</option>
        </select>
      </label>
      <fieldset className="span-2">
        <legend>Required structured allergens</legend>
        <div className="check-row">
          {AllergenTagSchema.options.map((tag) => (
            <label key={tag}>
              <input
                type="checkbox"
                checked={tags.includes(tag)}
                disabled={standard !== 'custom'}
                onChange={(event) =>
                  setTags((current) =>
                    event.currentTarget.checked
                      ? [...current, tag]
                      : current.filter((entry) => entry !== tag),
                  )
                }
              />
              {tag.replaceAll('_', ' ')}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="span-2 form-guidance">
        Presets are complete and locked. Choose Other / custom only when the property's legal
        jurisdiction requires a reviewed subset.
      </p>
      <button disabled={pending || tags.length === 0}>Save allergen policy</button>
    </form>
  );
}

const retentionFields = [
  ['guestContactDays', 'Guest SMS contact', 1, 365],
  ['deliveryProofDays', 'Delivery proof photos', 1, 365],
  ['abandonedCartDays', 'Abandoned carts', 1, 365],
  ['pushSubscriptionDays', 'Push subscriptions', 1, 730],
  ['financialRecordDays', 'Financial records', 365, 7_300],
  ['auditLogDays', 'Audit logs', 365, 7_300],
] as const;

function RetentionPolicyForm({
  policy,
  pending,
  archives,
  save,
  archivePriorYear,
}: {
  policy: RetentionPolicy;
  pending: boolean;
  archives: FinancialArchive[];
  save: (policy: RetentionPolicy) => void;
  archivePriorYear: () => void;
}) {
  return (
    <form
      className="catalog-form retention-policy-form"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        save(
          Object.fromEntries(
            retentionFields.map(([field]) => [field, Number(form.get(field))]),
          ) as unknown as RetentionPolicy,
        );
      }}
    >
      <div className="span-2 section-heading">
        <strong>Data retention by record class</strong>
        <span>Days retained; financial archives use immutable object-storage retention.</span>
      </div>
      {retentionFields.map(([field, label, min, max]) => (
        <label key={field}>
          {label}
          <input
            name={field}
            type="number"
            min={min}
            max={max}
            defaultValue={policy[field]}
            required
          />
        </label>
      ))}
      <button disabled={pending}>Save retention policy</button>
      <button type="button" className="secondary" disabled={pending} onClick={archivePriorYear}>
        Archive prior financial year
      </button>
      <div className="span-2 form-guidance">
        {archives.length
          ? archives.map((archive) => (
              <div key={archive.id}>
                {archive.calendarYear}: {archive.recordCount} orders · {archive.sizeBytes} bytes ·
                retained until {new Date(archive.retainedUntil).toLocaleDateString()} · SHA-256{' '}
                {archive.sha256.slice(0, 12)}…
              </div>
            ))
          : 'No annual financial archives have been generated yet.'}
      </div>
    </form>
  );
}

function IntegrationConfigForm({
  integration,
  firs,
  pending,
  saveIntegration,
  saveFirs,
}: {
  integration: PropertyIntegrationConfig;
  firs: FirsProviderConfigInput;
  pending: boolean;
  saveIntegration: (config: PropertyIntegrationConfig) => void;
  saveFirs: (config: FirsProviderConfigInput) => void;
}) {
  const [firsMode, setFirsMode] = useState(firs.mode);
  const [firsProvider, setFirsProvider] = useState(firs.provider);
  return (
    <>
      <form
        className="catalog-form integration-config-form"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const printerProvider = form.get(
            'printerProvider',
          ) as PropertyIntegrationConfig['printerProvider'];
          saveIntegration({
            pmsProvider: form.get('pmsProvider') as PropertyIntegrationConfig['pmsProvider'],
            pmsCredentialsRef: textOrNull(form.get('pmsCredentialsRef')),
            pspProvider: form.get('pspProvider') as PropertyIntegrationConfig['pspProvider'],
            pspCredentialsRef: textOrNull(form.get('pspCredentialsRef')),
            printerProvider,
            printerEndpoint:
              printerProvider === 'none' ? null : textOrNull(form.get('printerEndpoint')),
            printerCredentialsRef: textOrNull(form.get('printerCredentialsRef')),
          });
        }}
      >
        <div className="span-2 section-heading">
          <strong>Property integrations</strong>
          <span>Credential values are vault references only; secrets are never stored here.</span>
        </div>
        <label>
          PMS provider
          <select name="pmsProvider" defaultValue={integration.pmsProvider}>
            <option value="none">Disabled</option>
            <option value="local_ledger">Local ledger</option>
            <option value="opera">Oracle OPERA</option>
            <option value="protel">protel</option>
          </select>
        </label>
        <VaultReferenceInput
          name="pmsCredentialsRef"
          label="PMS credential reference"
          value={integration.pmsCredentialsRef}
        />
        <label>
          PSP provider
          <select name="pspProvider" defaultValue={integration.pspProvider}>
            <option value="paystack">Paystack</option>
            <option value="flutterwave">Flutterwave</option>
            <option value="stripe">Stripe (deferred capture)</option>
          </select>
        </label>
        <VaultReferenceInput
          name="pspCredentialsRef"
          label="PSP credential reference"
          value={integration.pspCredentialsRef}
        />
        <label>
          Kitchen printer
          <select name="printerProvider" defaultValue={integration.printerProvider}>
            <option value="none">Disabled</option>
            <option value="epson_escpos">Epson ESC/POS</option>
            <option value="star_escpos">Star ESC/POS</option>
          </select>
        </label>
        <label>
          Printer HTTPS endpoint
          <input
            name="printerEndpoint"
            type="url"
            defaultValue={integration.printerEndpoint ?? ''}
            placeholder="https://printer-gateway.hotel.example/tickets"
          />
        </label>
        <VaultReferenceInput
          name="printerCredentialsRef"
          label="Printer credential reference"
          value={integration.printerCredentialsRef}
        />
        <button disabled={pending}>Save integrations</button>
      </form>

      <form
        className="catalog-form firs-config-form"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          saveFirs({
            mode: firsMode,
            provider: firsMode === 'disabled' ? 'none' : firsProvider,
            merchantTin: firsMode === 'disabled' ? null : textOrNull(form.get('merchantTin')),
            credentialsRef: firsMode === 'disabled' ? null : textOrNull(form.get('credentialsRef')),
            transmissionSchedule: form.get(
              'transmissionSchedule',
            ) as FirsProviderConfigInput['transmissionSchedule'],
          });
        }}
      >
        <div className="span-2 section-heading">
          <strong>FIRS e-invoicing</strong>
          <span>
            {firsMode === 'disabled'
              ? 'Disabled — receipts omit FIRS fields and no transmissions are queued.'
              : `${firsMode === 'sandbox' ? 'Sandbox/test' : 'Live'} mode is active.`}
          </span>
        </div>
        <label>
          Mode
          <select
            value={firsMode}
            onChange={(event) => {
              const mode = event.currentTarget.value as FirsProviderConfigInput['mode'];
              setFirsMode(mode);
              if (mode === 'disabled') setFirsProvider('none');
              if (mode === 'live') setFirsProvider('nibss_ninvoicex');
              if (mode === 'sandbox' && firsProvider === 'none') setFirsProvider('local_sandbox');
            }}
          >
            <option value="disabled">Disabled</option>
            <option value="sandbox">Sandbox / test</option>
            <option value="live">Live</option>
          </select>
        </label>
        <label>
          Provider
          <select
            value={firsProvider}
            disabled={firsMode === 'disabled' || firsMode === 'live'}
            onChange={(event) =>
              setFirsProvider(event.currentTarget.value as FirsProviderConfigInput['provider'])
            }
          >
            <option value="none">None</option>
            <option value="local_sandbox">Local sandbox</option>
            <option value="nibss_ninvoicex">NIBSS NInvoiceX</option>
          </select>
        </label>
        <label>
          Hotel TIN
          <input
            name="merchantTin"
            defaultValue={firs.merchantTin ?? ''}
            disabled={firsMode === 'disabled'}
          />
        </label>
        <VaultReferenceInput
          name="credentialsRef"
          label="FIRS credential reference"
          value={firs.credentialsRef}
          disabled={firsMode === 'disabled' || firsProvider === 'local_sandbox'}
        />
        <label>
          Transmission schedule
          <select name="transmissionSchedule" defaultValue={firs.transmissionSchedule}>
            <option value="immediate">Immediate</option>
            <option value="24h">Within 24 hours</option>
          </select>
        </label>
        <button disabled={pending}>Save FIRS configuration</button>
      </form>
    </>
  );
}

function VaultReferenceInput({
  name,
  label,
  value,
  disabled = false,
}: {
  name: string;
  label: string;
  value: string | null;
  disabled?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        defaultValue={value ?? ''}
        disabled={disabled}
        placeholder="vault://hotel/property/integration"
        autoComplete="off"
      />
    </label>
  );
}

function textOrNull(value: FormDataEntryValue | null) {
  const text = String(value ?? '').trim();
  return text || null;
}

function TranslationForm({ save, pending }: { save: (body: unknown) => void; pending: boolean }) {
  return (
    <form
      className="translation-form"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        save({
          language: form.get('language'),
          name: form.get('name'),
          description: form.get('description') || undefined,
          allergenDisclosure: form.get('allergenDisclosure') || undefined,
          status: 'approved',
        });
      }}
    >
      <select name="language" aria-label="Language">
        <option value="pcm">Pidgin</option>
        <option value="en">English revision</option>
      </select>
      <input name="name" placeholder="Translated name" aria-label="Translated name" required />
      <input
        name="allergenDisclosure"
        placeholder="Reviewed allergen wording"
        aria-label="Reviewed allergen disclosure"
      />
      <button disabled={pending}>Save</button>
    </form>
  );
}

const defaultDayparts = [
  { daypart: 'breakfast', start: '06:00', end: '11:00' },
  { daypart: 'lunch', start: '11:00', end: '15:00' },
  { daypart: 'dinner', start: '15:00', end: '22:00' },
  { daypart: 'late_night', start: '22:00', end: '06:00' },
];

function formatMoney(minor: number, currency: string) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(minor / 100);
}
