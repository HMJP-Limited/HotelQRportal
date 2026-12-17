import { CheckoutMethods } from './checkout-methods.js';
import { type MouseEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Building2,
  CreditCard,
  Receipt,
  FileText,
  KeyRound,
  Layers3,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  PropertyIntegrationConfigSchema,
  type PropertyIntegrationConfig,
} from '@hotelqr/contracts';
import { useWorkspace } from './context.js';
import { integrationValues } from './integration-values.js';
import { usePaymentDraft } from './payment-draft.js';
import { PolicyCard, PolicyForm } from './policy-ui.js';
import { StudioSaveBar, StudioSummary } from './settings-studio.js';
import type { OwnerSection } from './navigation-data.js';
import './payment-settings.css';

export function PaymentLinks({
  current,
  navigate,
}: {
  current: OwnerSection;
  navigate?: (section: OwnerSection) => void;
}) {
  const links = [
    ['payments/providers', 'Payment Providers', CreditCard],
    ['payments/vat-service-charges', 'VAT & Service Charges', Receipt],
    ['payments/firs', 'FIRS eInvoicing', FileText],
    ['payments/room-charges', 'Room Charges & PMS', Building2],
  ] as const;
  return (
    <nav className="payment-section-nav" aria-label="Payment settings pages">
      {links.map(([section, name, Icon]) => (
        <a
          key={section}
          href={`/${section}`}
          aria-current={section === current ? 'page' : undefined}
          onClick={(event) => paymentNavigate(event, section, navigate)}
        >
          <Icon aria-hidden="true" />
          {name}
        </a>
      ))}
    </nav>
  );
}
export function paymentNavigate(
  event: MouseEvent<HTMLAnchorElement>,
  section: OwnerSection,
  navigate?: (section: OwnerSection) => void,
) {
  if (
    navigate &&
    event.button === 0 &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey
  ) {
    event.preventDefault();
    navigate(section);
  }
}
export function PaymentField({
  name,
  label,
  help,
  error,
  children,
}: {
  name: string;
  label: string;
  help: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="payment-field">
      <label htmlFor={name}>{label}</label>
      {children}
      <p className="policy-field-help" id={`${name}-help`}>
        {help}
      </p>
      {error && (
        <p className="policy-field-error" id={`${name}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}
export function PaymentFeedback({
  errors,
  errorRef,
  conflict,
  reset,
  busy,
}: {
  errors: Record<string, string>;
  errorRef: React.RefObject<HTMLDivElement | null>;
  conflict: boolean;
  reset: () => void;
  busy: boolean;
}) {
  return (
    <>
      {Object.keys(errors).length > 0 && (
        <div className="payment-validation studio-error" role="alert" tabIndex={-1} ref={errorRef}>
          <strong>Check the highlighted fields</strong>
          <ul>
            {Object.values(errors).map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        </div>
      )}
      {conflict && (
        <div className="policy-feedback" role="alert">
          <AlertCircle aria-hidden="true" />
          <div>
            <strong>The saved configuration changed</strong>
            <p>Your draft is preserved. Load the latest settings before making further changes.</p>
            <button className="policy-text-button" type="button" disabled={busy} onClick={reset}>
              Load latest settings
            </button>
          </div>
        </div>
      )}
    </>
  );
}
export function PaymentSaved({ children }: { children: ReactNode }) {
  return (
    <div className="payment-saved-card">
      <span className="policy-eyebrow">CURRENTLY SAVED</span>
      {children}
      <p className="payment-saved-note">
        These are saved settings. Connection availability is determined when a payment or room
        charge is processed.
      </p>
    </div>
  );
}
export function CredentialHelp() {
  return (
    <aside className="payment-credential-help">
      <ShieldCheck aria-hidden="true" />
      <h2>Credential references</h2>
      <p>Enter a secret-store reference, rather than an API key or password.</p>
      <p>
        Supported stores: Vault, AWS Secrets Manager, Google Secret Manager and Azure Key Vault.
      </p>
      <code>vault://hotel/property/integration</code>
      <p>The reference must point to credentials configured for the selected provider.</p>
    </aside>
  );
}

type ConnectionDraft = { provider: string; credentialsRef: string | null };
const readPayment = (data: PropertyIntegrationConfig): ConnectionDraft => ({
  provider: data.pspProvider,
  credentialsRef: data.pspCredentialsRef,
});
const readPms = (data: PropertyIntegrationConfig): ConnectionDraft => ({
  provider: data.pmsProvider,
  credentialsRef: data.pmsCredentialsRef,
});
const normalizePayment = (draft: ConnectionDraft): ConnectionDraft => ({
  ...draft,
  credentialsRef: draft.credentialsRef?.trim() || null,
});
const normalizePms = (draft: ConnectionDraft): ConnectionDraft => ({
  ...draft,
  credentialsRef: draft.provider === 'none' ? null : draft.credentialsRef?.trim() || null,
});
const paymentBody = (draft: ConnectionDraft) => ({
  pspProvider: draft.provider,
  pspCredentialsRef: draft.credentialsRef,
});
const pmsBody = (draft: ConnectionDraft) => ({
  pmsProvider: draft.provider,
  pmsCredentialsRef: draft.credentialsRef,
});
const gateways = [
  {
    id: 'paystack',
    name: 'Paystack',
    mark: 'P',
    description: 'Route online checkout through Paystack.',
  },
  {
    id: 'flutterwave',
    name: 'Flutterwave',
    mark: 'F',
    description: 'Route online checkout through Flutterwave.',
  },
  { id: 'stripe', name: 'Stripe', mark: 'S', description: 'Route online checkout through Stripe.' },
];
const pmsProviders = [
  {
    id: 'none',
    name: 'Disabled',
    mark: '—',
    description: 'Turn off the configured room-charge connection.',
  },
  {
    id: 'local_ledger',
    name: 'Local ledger',
    mark: 'LL',
    description: 'Use the HotelQR local folio ledger.',
  },
  {
    id: 'opera',
    name: 'Oracle OPERA',
    mark: 'OP',
    description: 'Use the configured Oracle OPERA integration.',
  },
  {
    id: 'protel',
    name: 'protel',
    mark: 'PR',
    description: 'Use the configured protel integration.',
  },
  {
    id: 'cloudbeds',
    name: 'Cloudbeds',
    mark: 'CB',
    description: 'Requires a connected hotel folio bridge.',
  },
  { id: 'mews', name: 'Mews', mark: 'M', description: 'Requires a connected hotel folio bridge.' },
];
export function ConnectionSettings({
  kind,
  navigate,
}: {
  kind: 'providers' | 'pms';
  navigate?: (section: OwnerSection) => void;
}) {
  const { propertyId, currentProperty, integrationConfig } = useWorkspace();
  const integration = integrationConfig.data!;
  const isPms = kind === 'pms',
    read = isPms ? readPms : readPayment,
    write = isPms ? pmsBody : paymentBody;
  const providerKey = isPms ? 'pmsProvider' : 'pspProvider',
    credentialKey = isPms ? 'pmsCredentialsRef' : 'pspCredentialsRef';
  const editor = usePaymentDraft({
    data: integration,
    read,
    normalize: isPms ? normalizePms : normalizePayment,
    write,
    path: `/api/v1/admin/properties/${propertyId}/integrations`,
    queryKey: ['admin-integration', propertyId],
    mergeIntegration: true,
    validate: (draft) => {
      const result = PropertyIntegrationConfigSchema.safeParse({
        ...integrationValues(integration),
        ...write(draft),
      });
      return result.success
        ? { success: true }
        : {
            success: false,
            errors: Object.fromEntries(
              result.error.issues.map((issue) => [
                String(issue.path[0]),
                issue.path[0] === credentialKey
                  ? 'Use a valid secret-store reference, for example vault://hotel/property/integration.'
                  : issue.message,
              ]),
            ),
          };
    },
  });
  const choices = isPms ? pmsProviders : gateways,
    active = choices.find((option) => option.id === read(integration).provider),
    selected = choices.find((option) => option.id === editor.draft.provider);
  const label = isPms ? 'PMS provider' : 'Payment provider',
    credentialLabel = isPms ? 'PMS credential reference' : 'Payment credential reference';
  const disabled = isPms && editor.draft.provider === 'none';
  return (
    <div className="policy-settings studio-settings payment-settings">
      <PaymentLinks
        current={isPms ? 'payments/room-charges' : 'payments/providers'}
        navigate={navigate}
      />
      {!isPms && <CheckoutMethods key={propertyId} propertyId={propertyId} />}
      <div className="studio-summary-grid">
        <StudioSummary
          icon={isPms ? Building2 : CreditCard}
          eyebrow={isPms ? 'SAVED ROOM-CHARGE PROVIDER' : 'SAVED PAYMENT PROVIDER'}
          title={active?.name ?? 'Unavailable'}
          description={currentProperty.name}
        />
        <StudioSummary
          icon={KeyRound}
          eyebrow="SAVED CREDENTIAL REFERENCE"
          title={
            isPms && integration.pmsProvider === 'none'
              ? 'Not in use'
              : read(integration).credentialsRef
                ? 'Reference saved'
                : 'No reference saved'
          }
          description="Configuration details · connection availability is not tested here"
        />
      </div>
      <PolicyForm
        label={isPms ? 'Room-charge settings' : 'Payment provider settings'}
        submit={(event) => {
          event.preventDefault();
          void editor.save();
        }}
        footer={
          <StudioSaveBar
            dirty={editor.dirty}
            busy={editor.busy}
            saved={editor.saved}
            error={editor.error}
            reset={editor.reset}
            label={isPms ? 'Save room-charge integration' : 'Save payment provider'}
            disabled={editor.conflict}
            detail={`Applies to ${currentProperty.name}. Other integrations are preserved.`}
          />
        }
      >
        <PaymentFeedback {...editor} />
        <div className="payment-settings-layout">
          <fieldset className="payment-controls" disabled={editor.busy}>
            <legend className="policy-sr-only">
              {isPms ? 'Room-charge connection' : 'Online payment connection'}
            </legend>
            <PolicyCard
              icon={isPms ? Layers3 : Wallet}
              title={isPms ? 'Room-charge connection' : 'Online payment connection'}
              description={
                isPms
                  ? 'Choose how room charges connect to the hotel folio.'
                  : 'Choose the provider used for online guest payments.'
              }
            >
              <div className="studio-fields">
                <PaymentField
                  name={providerKey}
                  label={label}
                  help={
                    isPms
                      ? 'Choose Disabled to stop using the configured PMS connection.'
                      : 'Only one online payment provider is active for this hotel.'
                  }
                  error={editor.errors[providerKey]}
                >
                  <select
                    id={providerKey}
                    name={providerKey}
                    aria-invalid={Boolean(editor.errors[providerKey])}
                    aria-describedby={`${providerKey}-help${editor.errors[providerKey] ? ` ${providerKey}-error` : ''}`}
                    value={editor.draft.provider}
                    onChange={(event) => editor.change({ provider: event.target.value })}
                  >
                    {choices.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </PaymentField>
                <div className="payment-provider-detail">
                  <span className="payment-provider-mark" aria-hidden="true">
                    {selected?.mark}
                  </span>
                  <div>
                    <strong>{selected?.name}</strong>
                    <p>{selected?.description}</p>
                  </div>
                  <span className="payment-selection-tag">
                    {editor.dirty ? 'Draft selection' : 'Saved selection'}
                  </span>
                </div>
              </div>
            </PolicyCard>
            <PolicyCard
              icon={KeyRound}
              title="Credentials"
              description={
                isPms
                  ? 'Configure the reference used by this room-charge integration.'
                  : 'Configure the reference used by the selected payment provider.'
              }
            >
              <PaymentField
                name={credentialKey}
                label={credentialLabel}
                help={
                  disabled
                    ? 'Saving Disabled clears the saved PMS credential reference.'
                    : 'Optional in this configuration. Leave blank to save without a hotel credential reference.'
                }
                error={editor.errors[credentialKey]}
              >
                <input
                  id={credentialKey}
                  name={credentialKey}
                  value={editor.draft.credentialsRef ?? ''}
                  disabled={disabled}
                  onChange={(event) => editor.change({ credentialsRef: event.target.value })}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="vault://hotel/property/integration"
                  maxLength={512}
                  aria-invalid={Boolean(editor.errors[credentialKey])}
                  aria-describedby={`${credentialKey}-help${editor.errors[credentialKey] ? ` ${credentialKey}-error` : ''}`}
                />
              </PaymentField>
              {disabled && (
                <p className="payment-context-note">
                  The saved connection stays unchanged until you save this selection.
                </p>
              )}
            </PolicyCard>
            <div className="payment-related-link">
              <Wallet aria-hidden="true" />
              <div>
                <strong>Need financial activity?</strong>
                <p>Review payment totals and service revenue in Finance.</p>
              </div>
              <a href="/finance" onClick={(event) => paymentNavigate(event, 'finance', navigate)}>
                Open Finance <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
          </fieldset>
          <aside className="payment-settings-aside">
            <PaymentSaved>
              <h2>{active?.name}</h2>
              <dl className="studio-saved-values">
                <div>
                  <dt>Hotel</dt>
                  <dd>{currentProperty.name}</dd>
                </div>
                <div>
                  <dt>{credentialLabel}</dt>
                  <dd>{read(integration).credentialsRef ?? 'Not configured'}</dd>
                </div>
              </dl>
            </PaymentSaved>
            <CredentialHelp />
          </aside>
        </div>
      </PolicyForm>
    </div>
  );
}
