import { ConnectionProfile } from './connection-profile.js';
import { IntegrationServiceSchema } from '@hotelqr/contracts';
import { CheckoutMethods } from './checkout-methods.js';
import { type MouseEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Building2,
  CreditCard,
  Receipt,
  FileText,
  Layers3,
  Landmark,
  Workflow,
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
import { StudioSaveBar } from './settings-studio.js';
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
    ['payments/collections', 'Paystack Collections', Landmark],
    ['distribution/overview', 'Paystack splits', Workflow],
    ['payments/vat-service-charges', 'VAT & Service Charges', Receipt],
    ['payments/business-days', 'Business days', Receipt],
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
                  ? 'Check the saved connection settings.'
                  : issue.message,
              ]),
            ),
          };
    },
  });
  const choices = isPms ? pmsProviders : gateways,
    active = choices.find((option) => option.id === read(integration).provider),
    selected = choices.find((option) => option.id === editor.draft.provider);
  const service = IntegrationServiceSchema.safeParse(editor.draft.provider);
  return (
    <div className="policy-settings studio-settings payment-settings">
      <PaymentLinks
        current={isPms ? 'payments/room-charges' : 'payments/providers'}
        navigate={navigate}
      />
      {!isPms && <CheckoutMethods key={propertyId} propertyId={propertyId} />}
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
              <fieldset className="provider-options">
                <legend className="policy-sr-only">
                  {isPms ? 'PMS provider' : 'Payment provider'}
                </legend>
                {choices.map((option) => (
                  <label key={option.id} data-selected={option.id === editor.draft.provider}>
                    <span className="payment-provider-mark" aria-hidden="true">
                      {option.mark}
                    </span>
                    <span>
                      <strong>{option.name}</strong>
                      <small>{option.description}</small>
                    </span>
                    <input
                      type="radio"
                      name={providerKey}
                      value={option.id}
                      checked={editor.draft.provider === option.id}
                      onChange={() =>
                        editor.change({
                          provider: option.id,
                          credentialsRef:
                            option.id === editor.base.provider ? editor.base.credentialsRef : null,
                        })
                      }
                    />
                  </label>
                ))}
              </fieldset>
              {service.success ? (
                <ConnectionProfile
                  key={service.data}
                  service={service.data}
                  name={selected?.name ?? ''}
                  legacy={!!editor.draft.credentialsRef}
                />
              ) : (
                <p className="payment-context-note">
                  {editor.draft.provider === 'none'
                    ? 'Room posting will be unavailable after saving.'
                    : 'The local ledger works without external credentials. Verify the guest stay before posting.'}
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
                  <dt>Selection</dt>
                  <dd>{editor.dirty ? 'Unsaved · ' + selected?.name : 'Saved'}</dd>
                </div>
              </dl>
            </PaymentSaved>
            <aside className="payment-credential-help">
              <ShieldCheck aria-hidden="true" />
              <h2>{isPms ? 'Room posting' : 'Before going live'}</h2>
              <p>
                {isPms
                  ? 'Only a verified stay can receive a room charge. Check the folio and test a posting and reversal before enabling guest checkout.'
                  : 'Check that the gateway account and webhook belong to the same environment. Test a payment and confirm it in Finance before enabling online checkout.'}
              </p>
              {!isPms && (
                <>
                  <strong>Webhook path</strong>
                  <code>/api/v1/payments/webhook</code>
                </>
              )}
            </aside>
          </aside>
        </div>
      </PolicyForm>
    </div>
  );
}
