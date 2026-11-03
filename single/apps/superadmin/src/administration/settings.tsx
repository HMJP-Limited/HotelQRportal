import { useState } from 'react';
import {
  DEFAULT_RETENTION_POLICY,
  LanguageTagSchema,
  FirsProviderConfigInputSchema,
  PropertyIntegrationConfigSchema,
} from '@hotelqr/contracts';
import type { PropertyIntegrationConfig } from '@hotelqr/contracts';
import { CurrencySettings } from './currency-settings.js';
import { integrationValues } from './integration-values.js';
import { useWorkspace } from './context.js';
import { Panel, ConfirmButton } from './ui.js';
import { AllergenPolicyForm, RetentionPolicyForm, FirsConfigForm } from './settings-forms.js';
import type { ManagementPage } from './workspace.js';

export function SettingsPage({ page }: { page: ManagementPage }) {
  const { currentProperty, propertyId, mutate, financialArchives, integrationConfig, firsConfig } =
    useWorkspace();
  const [validationError, setValidationError] = useState('');
  if (page === 'general')
    return (
      <Panel
        title="Hotel identity & branding"
        subtitle="Appearance and contact points for the guest experience."
      >
        <div key={currentProperty.id}>
          <form
            className="catalog-form settings-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              mutate.mutate({
                path: `/api/v1/admin/properties/${currentProperty.id}`,
                method: 'PUT',
                body: {
                  name: form.get('name'),
                  locale: form.get('locale'),
                  timeZone: form.get('timeZone'),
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
              Time zone
              <input name="timeZone" defaultValue={currentProperty.timeZone} required />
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
            <button disabled={mutate.isPending}>Save general settings</button>
          </form>
        </div>
      </Panel>
    );
  if (page === 'currencies')
    return (
      <Panel title="Supported currencies">
        <CurrencySettings
          key={JSON.stringify(currentProperty.currencyDisplay)}
          baseCurrency={currentProperty.baseCurrency}
          rates={currentProperty.currencyDisplay?.rates ?? {}}
          pending={mutate.isPending}
          save={(rates) =>
            mutate.mutate({
              path: `/api/v1/admin/properties/${propertyId}/currency-display`,
              method: 'PUT',
              body: { rates },
            })
          }
        />
      </Panel>
    );
  if (page === 'allergens')
    return (
      <Panel title="Allergen standard">
        <AllergenPolicyForm
          key={JSON.stringify(currentProperty.allergenTags) + currentProperty.allergenStandard}
          property={currentProperty}
          pending={mutate.isPending}
          save={(standard, tags) =>
            mutate.mutate({
              path: `/api/v1/admin/properties/${propertyId}/allergen-policy`,
              method: 'PUT',
              body: { standard, tags },
            })
          }
        />
      </Panel>
    );
  if (page === 'retention')
    return (
      <Panel title="Retention & archives">
        <RetentionPolicyForm
          key={JSON.stringify(currentProperty.retentionPolicy)}
          policy={currentProperty.retentionPolicy ?? DEFAULT_RETENTION_POLICY}
          pending={mutate.isPending}
          archives={financialArchives.data ?? []}
          save={(body) =>
            mutate.mutate({
              path: `/api/v1/admin/properties/${propertyId}/retention-policy`,
              method: 'PUT',
              body,
            })
          }
        />
        <ConfirmButton
          label="Archive prior financial year"
          title="Create financial archive"
          description="Create a retained archive of the previous financial year. Existing records will remain available."
          action={() =>
            mutate.mutate({
              path: `/api/v1/admin/properties/${propertyId}/financial-archives/${new Date().getUTCFullYear() - 1}`,
            })
          }
        />
      </Panel>
    );
  if (page === 'firs' && firsConfig.data)
    return (
      <Panel title="FIRS eInvoicing" subtitle={`Saved mode: ${firsConfig.data.mode}`}>
        {validationError && (
          <p className="form-error" role="alert">
            {validationError}
          </p>
        )}
        <FirsConfigForm
          key={JSON.stringify(firsConfig.data)}
          firs={firsConfig.data}
          pending={mutate.isPending}
          saveFirs={(body) => {
            const result = FirsProviderConfigInputSchema.safeParse(body);
            if (!result.success) {
              setValidationError(result.error.issues.map((issue) => issue.message).join(' '));
              return;
            }
            setValidationError('');
            mutate.mutate({
              path: `/api/v1/admin/properties/${propertyId}/integrations/firs`,
              method: 'PUT',
              body: result.data,
            });
          }}
        />
      </Panel>
    );
  if (integrationConfig.data)
    return (
      <IntegrationSettings
        key={page + JSON.stringify(integrationConfig.data)}
        page={page}
        integration={integrationConfig.data}
      />
    );
  return null;
}
function IntegrationSettings({
  page,
  integration,
}: {
  page: ManagementPage;
  integration: PropertyIntegrationConfig;
}) {
  const { propertyId, mutate } = useWorkspace();
  const [error, setError] = useState('');
  const [printer, setPrinter] = useState(integration.printerProvider);
  const title =
    page === 'providers'
      ? 'Payment provider'
      : page === 'pms'
        ? 'Room-charge integration'
        : 'Kitchen printer';
  const refInput = (name: string, label: string, value: string | null) => (
    <label>
      {label}
      <input
        name={name}
        defaultValue={value ?? ''}
        placeholder="vault://hotel/property/integration"
        autoComplete="off"
      />
    </label>
  );
  return (
    <Panel title={title} subtitle="Use a credential reference from your configured secret vault.">
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <form
        className="catalog-form settings-form"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const text = (name: string) => String(form.get(name) ?? '').trim() || null;
          const body = integrationValues(integration);
          if (page === 'providers') {
            body.pspProvider = form.get('pspProvider') as PropertyIntegrationConfig['pspProvider'];
            body.pspCredentialsRef = text('pspCredentialsRef');
          }
          if (page === 'pms') {
            body.pmsProvider = form.get('pmsProvider') as PropertyIntegrationConfig['pmsProvider'];
            body.pmsCredentialsRef = body.pmsProvider === 'none' ? null : text('pmsCredentialsRef');
          }
          if (page === 'printers') {
            body.printerProvider = printer;
            body.printerEndpoint = printer === 'none' ? null : text('printerEndpoint');
            body.printerCredentialsRef = printer === 'none' ? null : text('printerCredentialsRef');
          }
          const checked = PropertyIntegrationConfigSchema.safeParse(body);
          if (!checked.success) {
            setError(checked.error.issues.map((issue) => issue.message).join(' '));
            return;
          }
          setError('');
          mutate.mutate({
            path: `/api/v1/admin/properties/${propertyId}/integrations`,
            method: 'PUT',
            mergeIntegration: true,
            body:
              page === 'providers'
                ? {
                    pspProvider: checked.data.pspProvider,
                    pspCredentialsRef: checked.data.pspCredentialsRef,
                  }
                : page === 'pms'
                  ? {
                      pmsProvider: checked.data.pmsProvider,
                      pmsCredentialsRef: checked.data.pmsCredentialsRef,
                    }
                  : {
                      printerProvider: checked.data.printerProvider,
                      printerEndpoint: checked.data.printerEndpoint,
                      printerCredentialsRef: checked.data.printerCredentialsRef,
                    },
          });
        }}
      >
        {page === 'providers' && (
          <>
            <label>
              Payment provider
              <select name="pspProvider" defaultValue={integration.pspProvider}>
                <option value="paystack">Paystack</option>
                <option value="flutterwave">Flutterwave</option>
                <option value="stripe">Stripe</option>
              </select>
            </label>
            {refInput(
              'pspCredentialsRef',
              'Payment credential reference',
              integration.pspCredentialsRef,
            )}
          </>
        )}
        {page === 'pms' && (
          <>
            <label>
              PMS provider
              <select name="pmsProvider" defaultValue={integration.pmsProvider}>
                <option value="none">Disabled</option>
                <option value="local_ledger">Local ledger</option>
                <option value="opera">Oracle OPERA</option>
                <option value="protel">protel</option>
              </select>
            </label>
            {refInput(
              'pmsCredentialsRef',
              'PMS credential reference',
              integration.pmsCredentialsRef,
            )}
          </>
        )}
        {page === 'printers' && (
          <>
            <label>
              Printer provider
              <select
                value={printer}
                onChange={(event) => setPrinter(event.target.value as typeof printer)}
              >
                <option value="none">Disabled</option>
                <option value="epson_escpos">Epson ESC/POS</option>
                <option value="star_escpos">Star ESC/POS</option>
              </select>
            </label>
            {printer !== 'none' && (
              <>
                <label>
                  Printer HTTPS endpoint
                  <input
                    name="printerEndpoint"
                    type="url"
                    pattern="https://.*"
                    defaultValue={integration.printerEndpoint ?? ''}
                    required
                  />
                </label>
                {refInput(
                  'printerCredentialsRef',
                  'Printer credential reference',
                  integration.printerCredentialsRef,
                )}
              </>
            )}
          </>
        )}
        <button disabled={mutate.isPending}>Save {title.toLowerCase()}</button>
      </form>
    </Panel>
  );
}
