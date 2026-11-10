import { useState } from 'react';
import { FirsProviderConfigInputSchema, PropertyIntegrationConfigSchema } from '@hotelqr/contracts';
import type { PropertyIntegrationConfig } from '@hotelqr/contracts';
import { GeneralSettingsPage } from './general-settings.js';
import type { OwnerSection } from './navigation-data.js';
import { KitchenPrintingSettings } from './kitchen-printing.js';
import { CurrencySettings } from './currency-settings.js';
import { AllergenSettings } from './allergen-settings.js';
import { RetentionSettings } from './retention-settings.js';
import { integrationValues } from './integration-values.js';
import { useWorkspace } from './context.js';
import { Panel } from './ui.js';
import { FirsConfigForm } from './settings-forms.js';
import type { ManagementPage } from './workspace.js';

export function SettingsPage({
  page,
  navigate,
}: {
  page: ManagementPage;
  navigate?: (section: OwnerSection) => void;
}) {
  const { propertyId, mutate, integrationConfig, firsConfig } = useWorkspace();
  const [validationError, setValidationError] = useState('');
  if (page === 'general') return <GeneralSettingsPage navigate={navigate} />;
  if (page === 'currencies') return <CurrencySettings />;
  if (page === 'allergens') return <AllergenSettings />;
  if (page === 'retention') return <RetentionSettings />;
  if (page === 'printers' && integrationConfig.data) return <KitchenPrintingSettings />;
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
