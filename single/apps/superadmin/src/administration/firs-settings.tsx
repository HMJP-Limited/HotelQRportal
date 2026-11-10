import { useState } from 'react';
import { Clock3, FileCheck2, FileText, FlaskConical, Radio, ShieldCheck } from 'lucide-react';
import { FirsProviderConfigInputSchema, type FirsProviderConfigInput } from '@hotelqr/contracts';
import { useWorkspace } from './context.js';
import { AdminDialog } from './dialog.js';
import { usePaymentDraft } from './payment-draft.js';
import {
  PaymentFeedback,
  PaymentField,
  PaymentLinks,
  CredentialHelp,
  paymentNavigate,
} from './payment-settings.js';
import { PolicyCard, PolicyForm } from './policy-ui.js';
import { StudioSaveBar, StudioSummary } from './settings-studio.js';
import type { OwnerSection } from './navigation-data.js';

const read = (source: FirsProviderConfigInput): FirsProviderConfigInput => ({
  mode: source.mode,
  provider: source.provider,
  merchantTin: source.merchantTin,
  credentialsRef: source.credentialsRef,
  transmissionSchedule: source.transmissionSchedule,
});
const normalize = (draft: FirsProviderConfigInput): FirsProviderConfigInput => ({
  ...draft,
  provider: draft.mode === 'disabled' ? 'none' : draft.provider,
  merchantTin: draft.mode === 'disabled' ? null : draft.merchantTin?.trim() || null,
  credentialsRef:
    draft.mode === 'disabled' || draft.provider === 'local_sandbox'
      ? null
      : draft.credentialsRef?.trim() || null,
});
const modes = [
  {
    id: 'disabled',
    name: 'Disabled',
    icon: FileText,
    description: 'Receipts omit FIRS fields. No new transmissions are queued.',
  },
  {
    id: 'sandbox',
    name: 'Sandbox / test',
    icon: FlaskConical,
    description: 'Use the test configuration while preparing the integration.',
  },
  {
    id: 'live',
    name: 'Live',
    icon: Radio,
    description: 'Use the configured NIBSS NInvoiceX provider for invoicing.',
  },
] as const;
const providers = {
  none: 'None',
  local_sandbox: 'Local sandbox',
  nibss_ninvoicex: 'NIBSS NInvoiceX',
};
const schedule = { immediate: 'Immediate', '24h': 'Within 24 hours' };

export function FirsSettings({ navigate }: { navigate?: (section: OwnerSection) => void }) {
  const { propertyId, currentProperty, firsConfig } = useWorkspace();
  const active = firsConfig.data!;
  const [review, setReview] = useState(false);
  const editor = usePaymentDraft({
    data: active,
    read,
    normalize,
    path: `/api/v1/admin/properties/${propertyId}/integrations/firs`,
    queryKey: ['admin-firs-config', propertyId],
    validate: (draft) => {
      const result = FirsProviderConfigInputSchema.safeParse(draft);
      const messages: Record<string, string> = {
        merchantTin: 'Enter the hotel TIN using 8–32 characters.',
        credentialsRef: 'Enter a valid secret-store reference for NIBSS NInvoiceX.',
      };
      return result.success
        ? { success: true }
        : {
            success: false,
            errors: Object.fromEntries(
              result.error.issues.map((issue) => [
                String(issue.path[0]),
                messages[String(issue.path[0])] ?? issue.message,
              ]),
            ),
          };
    },
  });
  const { draft } = editor,
    enabled = draft.mode !== 'disabled',
    needsCredentials = enabled && draft.provider === 'nibss_ninvoicex';
  const selection = normalize(draft),
    modeName = modes.find((mode) => mode.id === active.mode)?.name;
  function changeMode(mode: FirsProviderConfigInput['mode']) {
    editor.change({
      mode,
      provider:
        mode === 'disabled'
          ? 'none'
          : mode === 'live'
            ? 'nibss_ninvoicex'
            : draft.provider === 'none'
              ? 'local_sandbox'
              : draft.provider,
    });
  }
  function submit() {
    if (!editor.check()) return;
    if (selection.mode !== editor.base.mode || selection.provider !== editor.base.provider)
      setReview(true);
    else void editor.save();
  }
  const describedBy = (name: string) =>
    `${name}-help${editor.errors[name] ? ` ${name}-error` : ''}`;
  return (
    <div className="policy-settings studio-settings payment-settings firs-settings">
      <PaymentLinks current="payments/firs" navigate={navigate} />
      <div className="studio-summary-grid">
        <StudioSummary
          icon={FileCheck2}
          eyebrow="SAVED INVOICE MODE"
          title={modeName ?? 'Unavailable'}
          description={currentProperty.name}
        />
        <StudioSummary
          icon={Clock3}
          eyebrow="SAVED TRANSMISSION SCHEDULE"
          title={schedule[active.transmissionSchedule]}
          description={
            active.mode === 'disabled'
              ? 'Schedule retained · transmission is disabled'
              : `${providers[active.provider]} · configured timing`
          }
        />
      </div>
      <PolicyForm
        label="FIRS configuration"
        submit={(event) => {
          event.preventDefault();
          submit();
        }}
        footer={
          <StudioSaveBar
            dirty={editor.dirty}
            busy={editor.busy}
            saved={editor.saved}
            error={editor.error}
            reset={editor.reset}
            label="Save FIRS configuration"
            disabled={editor.conflict}
            detail={`Applies to the invoice configuration for ${currentProperty.name}.`}
          />
        }
      >
        <PaymentFeedback {...editor} />
        <div className="payment-settings-layout">
          <fieldset className="payment-controls" disabled={editor.busy}>
            <legend className="policy-sr-only">FIRS invoice settings</legend>
            <PolicyCard
              icon={FileText}
              title="Operating mode"
              description="Choose whether invoicing is disabled, under test or live."
            >
              <fieldset className="payment-mode-options">
                <legend className="policy-sr-only">FIRS operating mode</legend>
                {modes.map(({ id, name, description, icon: Icon }) => (
                  <label
                    key={id}
                    className={`payment-mode-option${draft.mode === id ? ' is-selected' : ''}`}
                  >
                    <input
                      type="radio"
                      name="firsMode"
                      value={id}
                      checked={draft.mode === id}
                      onChange={() => changeMode(id)}
                    />
                    <Icon aria-hidden="true" />
                    <span>
                      <strong>{name}</strong>
                      <span>{description}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <p className="payment-context-note">
                Selecting a mode changes this draft. The saved invoice mode remains active until you
                save.
              </p>
            </PolicyCard>
            <PolicyCard
              icon={ShieldCheck}
              title="Merchant & provider"
              description="Use the hotel’s invoicing identity and provider configuration."
            >
              <div className="payment-field-grid">
                <PaymentField
                  name="firsProvider"
                  label="Provider"
                  help={
                    draft.mode === 'live'
                      ? 'Live mode uses NIBSS NInvoiceX.'
                      : enabled
                        ? 'Choose a local test adapter or the configured NIBSS provider.'
                        : 'Enable sandbox or live mode to choose a provider.'
                  }
                  error={editor.errors.provider}
                >
                  <select
                    id="firsProvider"
                    name="provider"
                    value={draft.provider}
                    disabled={!enabled || draft.mode === 'live'}
                    onChange={(event) =>
                      editor.change({
                        provider: event.target.value as FirsProviderConfigInput['provider'],
                      })
                    }
                    aria-invalid={Boolean(editor.errors.provider)}
                    aria-describedby={`firsProvider-help${editor.errors.provider ? ' firsProvider-error' : ''}`}
                  >
                    {!enabled && <option value="none">None</option>}
                    {draft.mode === 'sandbox' && (
                      <option value="local_sandbox">Local sandbox</option>
                    )}
                    {enabled && <option value="nibss_ninvoicex">NIBSS NInvoiceX</option>}
                  </select>
                </PaymentField>
                <PaymentField
                  name="merchantTin"
                  label="Hotel TIN"
                  help={
                    enabled
                      ? 'Enter the hotel tax identification number (8–32 characters).'
                      : 'Not used while invoicing is disabled.'
                  }
                  error={editor.errors.merchantTin}
                >
                  <input
                    id="merchantTin"
                    name="merchantTin"
                    value={draft.merchantTin ?? ''}
                    onChange={(event) => editor.change({ merchantTin: event.target.value })}
                    disabled={!enabled}
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="none"
                    maxLength={32}
                    aria-required={enabled}
                    aria-invalid={Boolean(editor.errors.merchantTin)}
                    aria-describedby={describedBy('merchantTin')}
                  />
                </PaymentField>
                <div className="payment-field-wide">
                  <PaymentField
                    name="credentialsRef"
                    label="FIRS credential reference"
                    help={
                      needsCredentials
                        ? 'Required for NIBSS NInvoiceX. Enter the reference configured in your secret store.'
                        : draft.mode === 'sandbox'
                          ? 'The local sandbox does not require a credential reference.'
                          : 'Not used while invoicing is disabled.'
                    }
                    error={editor.errors.credentialsRef}
                  >
                    <input
                      id="credentialsRef"
                      name="credentialsRef"
                      value={draft.credentialsRef ?? ''}
                      onChange={(event) => editor.change({ credentialsRef: event.target.value })}
                      disabled={!needsCredentials}
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={512}
                      placeholder="vault://hotel/property/firs"
                      aria-required={needsCredentials}
                      aria-invalid={Boolean(editor.errors.credentialsRef)}
                      aria-describedby={describedBy('credentialsRef')}
                    />
                  </PaymentField>
                </div>
              </div>
              {!enabled && (
                <p className="payment-context-note">
                  Saving Disabled clears the saved hotel TIN and credential reference and sets the
                  provider to None.
                </p>
              )}
            </PolicyCard>
            <PolicyCard
              icon={Clock3}
              title="Transmission timing"
              description="Set the scheduling preference used when invoicing is enabled."
            >
              <PaymentField
                name="transmissionSchedule"
                label="Transmission schedule"
                help={
                  enabled
                    ? 'Save the timing preference for invoice transmission.'
                    : 'You can prepare a schedule now. No transmissions are queued while disabled.'
                }
                error={editor.errors.transmissionSchedule}
              >
                <select
                  id="transmissionSchedule"
                  name="transmissionSchedule"
                  value={draft.transmissionSchedule}
                  onChange={(event) =>
                    editor.change({
                      transmissionSchedule: event.target
                        .value as FirsProviderConfigInput['transmissionSchedule'],
                    })
                  }
                  aria-describedby={describedBy('transmissionSchedule')}
                >
                  <option value="immediate">Immediate</option>
                  <option value="24h">Within 24 hours</option>
                </select>
              </PaymentField>
            </PolicyCard>
            <div className="payment-related-link">
              <FileText aria-hidden="true" />
              <div>
                <strong>Review system activity</strong>
                <p>
                  Open Finance for financial totals or the overview for invoice queue exceptions.
                </p>
              </div>
              <a href="/finance" onClick={(event) => paymentNavigate(event, 'finance', navigate)}>
                Open Finance
              </a>
            </div>
          </fieldset>
          <aside className="payment-settings-aside">
            <section className="payment-saved-card">
              <span className="policy-eyebrow">CURRENTLY SAVED</span>
              <h2>{modeName}</h2>
              <dl className="studio-saved-values">
                <div>
                  <dt>Provider</dt>
                  <dd>{providers[active.provider]}</dd>
                </div>
                <div>
                  <dt>Hotel TIN</dt>
                  <dd>{active.merchantTin ?? 'Not configured'}</dd>
                </div>
                <div>
                  <dt>Credential reference</dt>
                  <dd>{active.credentialsRef ?? 'Not configured'}</dd>
                </div>
                <div>
                  <dt>Transmission schedule</dt>
                  <dd>{schedule[active.transmissionSchedule]}</dd>
                </div>
              </dl>
              <p className="payment-saved-note">
                Saved configuration does not confirm provider connectivity or invoice clearance.
              </p>
            </section>
            <CredentialHelp />
          </aside>
        </div>
      </PolicyForm>
      {review && (
        <AdminDialog
          title="Review FIRS configuration"
          busy={editor.busy}
          close={() => setReview(false)}
        >
          <div className="policy-dialog-body payment-review">
            <p>
              Review the configuration for <strong>{currentProperty.name}</strong> before saving.
            </p>
            <dl className="studio-saved-values">
              <div>
                <dt>Operating mode</dt>
                <dd>{modes.find((mode) => mode.id === selection.mode)?.name}</dd>
              </div>
              <div>
                <dt>Provider</dt>
                <dd>{providers[selection.provider]}</dd>
              </div>
              <div>
                <dt>Hotel TIN</dt>
                <dd>{selection.merchantTin ?? 'Cleared / not in use'}</dd>
              </div>
              <div>
                <dt>Credential reference</dt>
                <dd>{selection.credentialsRef ?? 'Cleared / not in use'}</dd>
              </div>
              <div>
                <dt>Transmission schedule</dt>
                <dd>{schedule[selection.transmissionSchedule]}</dd>
              </div>
            </dl>
            <p className="payment-context-note">
              {selection.mode === 'disabled'
                ? 'Receipts will omit FIRS fields, and no new transmissions will be queued. The saved TIN and credential reference will be cleared.'
                : selection.mode === 'sandbox'
                  ? 'This saves a test configuration. Confirm the selected provider and test credentials.'
                  : 'This saves live invoicing mode. Confirm the hotel TIN and provider credential reference.'}
            </p>
            {editor.error && (
              <p role="alert" className="studio-error">
                {editor.error}
              </p>
            )}
            {editor.conflict && (
              <p role="alert" className="studio-error">
                The saved configuration changed. Return to editing and load the latest settings.
              </p>
            )}
            <div className="policy-dialog-actions">
              <button
                type="button"
                className="policy-secondary"
                disabled={editor.busy}
                onClick={() => setReview(false)}
              >
                Back to editing
              </button>
              <button
                type="button"
                disabled={editor.busy || editor.conflict}
                onClick={async () => {
                  if (await editor.save()) setReview(false);
                }}
              >
                {editor.busy ? 'Saving…' : 'Confirm and save'}
              </button>
            </div>
          </div>
        </AdminDialog>
      )}
    </div>
  );
}
