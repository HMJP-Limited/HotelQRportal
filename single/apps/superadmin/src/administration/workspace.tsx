import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PropertyIntegrationConfig, FirsProviderConfigInput } from '@hotelqr/contracts';
import { ownerApi as api } from '../api.js';
import { WorkspaceContext, type MutationInput } from './context.js';
import type { OwnerSection } from './navigation-data.js';
import './general-settings.css';
import { SettingsPage } from './settings.js';
import { integrationValues } from './integration-values.js';
import type { Property, FinancialArchive } from './types.js';
export const managementPages = {
  information: [
    'Settings',
    'Hotel Information',
    'Manage the details guests see and the business identity used for invoices.',
  ],
  general: [
    'Settings',
    'General Settings',
    'Manage hotel identity, regional preferences and reservation links.',
  ],
  currencies: [
    'Settings',
    'Currency Settings',
    'Activate supported display currencies and maintain rates.',
  ],
  allergens: ['Settings', 'Allergen Policy', 'Maintain the allergen standard used by every dish.'],
  retention: ['Settings', 'Data Retention', 'Manage retention periods and financial archives.'],
  printers: ['Settings', 'Kitchen Printing', 'Configure the kitchen printer connection.'],
  providers: ['Payment Settings', 'Payment Providers', 'Manage the hotel payment provider.'],
  firs: [
    'Payment Settings',
    'FIRS eInvoicing',
    'Configure invoicing, merchant details and transmission.',
  ],
  pms: [
    'Payment Settings',
    'Room Charges & PMS',
    'Configure room-charge and property-management connections.',
  ],
} as const;
export type ManagementPage = keyof typeof managementPages;
export function AdminSettingsWorkspace({
  page,
  propertyId,
  navigate,
}: {
  page: ManagementPage;
  propertyId: string;
  navigate?: (section: OwnerSection) => void;
}) {
  const client = useQueryClient();
  const ownsDraft = [
    'information',
    'general',
    'currencies',
    'allergens',
    'retention',
    'printers',
    'providers',
    'pms',
    'firs',
  ].includes(page);
  const [savedVersion, setSavedVersion] = useState(0),
    [dirty, setDirty] = useState(false),
    [notice, setNotice] = useState('');
  const property = useQuery({
    queryKey: ['admin-property', propertyId],
    queryFn: () => api<Property>(`/api/v1/admin/properties/${propertyId}`),
    enabled: !!propertyId,
  });
  const needsIntegration = ['providers', 'pms', 'printers'].includes(page);
  const integrationConfig = useQuery({
    queryKey: ['admin-integration', propertyId],
    queryFn: () =>
      api<PropertyIntegrationConfig>(`/api/v1/admin/properties/${propertyId}/integrations`),
    enabled: !!propertyId && needsIntegration,
  });
  const firsConfig = useQuery({
    queryKey: ['admin-firs-config', propertyId],
    queryFn: () =>
      api<FirsProviderConfigInput>(`/api/v1/admin/properties/${propertyId}/integrations/firs`),
    enabled: !!propertyId && page === 'firs',
  });
  const financialArchives = useQuery({
    queryKey: ['admin-financial-archives', propertyId],
    queryFn: () =>
      api<FinancialArchive[]>(`/api/v1/admin/properties/${propertyId}/financial-archives`),
    enabled: !!propertyId && page === 'retention',
  });
  const mutate = useMutation<unknown, Error, MutationInput>({
    mutationFn: async ({ path, body, method = 'POST', mergeIntegration }) =>
      api(path, {
        method,
        body: JSON.stringify(
          mergeIntegration
            ? {
                ...integrationValues(await api<PropertyIntegrationConfig>(path)),
                ...(body as object),
              }
            : body,
        ),
      }),
    onSuccess: async () => {
      setDirty(false);
      setNotice('Changes saved.');
      setSavedVersion((v) => v + 1);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin-property', propertyId] }),
        client.invalidateQueries({ queryKey: ['admin-integration', propertyId] }),
        client.invalidateQueries({ queryKey: ['admin-firs-config', propertyId] }),
        client.invalidateQueries({ queryKey: ['owner-overview'] }),
        client.invalidateQueries({ queryKey: ['hotel-information', propertyId] }),
        ...(page === 'information'
          ? [
              client.invalidateQueries({ queryKey: ['brand-settings', propertyId] }),
              client.invalidateQueries({ queryKey: ['receipt-printing', propertyId] }),
              client.invalidateQueries({ queryKey: ['receipt-print-preview', propertyId] }),
            ]
          : []),
        ...(page === 'general' || page === 'information'
          ? [client.invalidateQueries({ queryKey: ['public-hotel-brand'] })]
          : []),
      ]);
    },
  });
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty || (ownsDraft && mutate.isPending)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    const navigation = (e: Event) => {
      if (e.defaultPrevented) return;
      if (ownsDraft && mutate.isPending) {
        e.preventDefault();
        return;
      }
      if (dirty && !window.confirm('Discard unsaved settings?')) e.preventDefault();
    };
    window.addEventListener('hotelqr:before-admin-navigation', navigation);
    return () => {
      window.removeEventListener('beforeunload', handler);
      window.removeEventListener('hotelqr:before-admin-navigation', navigation);
    };
  }, [dirty, ownsDraft, mutate.isPending]);
  const queries = [
      property,
      ...(needsIntegration ? [integrationConfig] : []),
      ...(page === 'firs' ? [firsConfig] : []),
    ],
    failed = queries.find((q) => q.isError),
    loading = queries.some((q) => q.isFetching && q.data === undefined),
    metadata = managementPages[page],
    payments = ['providers', 'pms', 'firs'].includes(page);
  return (
    <div
      className={
        payments
          ? 'owner-page admin-workspace policy-settings-page payment-surface'
          : `owner-page admin-workspace${page === 'general' || page === 'information' ? ' general-settings-page' : page === 'currencies' ? ' currency-settings-page' : ownsDraft ? ' policy-settings-page' : ''}`
      }
    >
      {!payments && (
        <header className="staff-page__header">
          <span className="staff-eyebrow">{metadata[0]}</span>
          <h1>{metadata[1]}</h1>
          <p>{metadata[2]}</p>
        </header>
      )}
      {notice && !ownsDraft && (
        <p className="form-success" role="status">
          {notice}
        </p>
      )}
      {mutate.error && !ownsDraft && (
        <p className="form-error" role="alert">
          {mutate.error.message}
        </p>
      )}
      {failed &&
      (!ownsDraft ||
        !property.data ||
        (needsIntegration && !integrationConfig.data) ||
        (page === 'firs' && !firsConfig.data)) ? (
        <section className="general-availability" role="alert">
          <p>{failed.error?.message ?? 'Unable to load settings'}</p>
          <button onClick={() => void failed.refetch()}>Retry loading</button>
        </section>
      ) : loading ? (
        <LoadingSkeleton label="Loading settings…" />
      ) : property.data ? (
        <WorkspaceContext.Provider
          value={{
            propertyId,
            currentProperty: property.data,
            integrationConfig,
            firsConfig,
            financialArchives,
            mutate,
            savedVersion,
            setDirty,
            submit: (handler) => (event) => {
              event.preventDefault();
              if (!mutate.isPending) handler(new FormData(event.currentTarget));
            },
          }}
        >
          <div
            onChangeCapture={(e) => {
              if (!ownsDraft && (e.target as HTMLElement).closest('form')) setDirty(true);
            }}
          >
            <fieldset className="management-editor-fields" disabled={mutate.isPending}>
              {ownsDraft && failed && (
                <p className="general-refresh-warning" role="alert">
                  Saved settings could not refresh. Your form is still available; retry the page
                  refresh when you are ready.
                </p>
              )}
              <SettingsPage key={`${page}-${propertyId}`} page={page} navigate={navigate} />
            </fieldset>
          </div>
        </WorkspaceContext.Provider>
      ) : (
        <p>No property is available.</p>
      )}
    </div>
  );
}
