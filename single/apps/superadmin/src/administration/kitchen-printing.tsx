import { Equipment } from './equipment.js';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, Cable, Printer, ShieldCheck } from 'lucide-react';
import {
  PropertyIntegrationConfigSchema,
  type PropertyIntegrationConfig,
} from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { useWorkspace } from './context.js';
import { integrationValues } from './integration-values.js';
import { PolicyCard, PolicyForm } from './policy-ui.js';
import { StudioSaveBar, StudioSummary, useSettingsGuard } from './settings-studio.js';
type Draft = Pick<
  PropertyIntegrationConfig,
  'printerProvider' | 'printerEndpoint' | 'printerCredentialsRef'
>;
const read = (value: PropertyIntegrationConfig): Draft => ({
  printerProvider: value.printerProvider,
  printerEndpoint: value.printerEndpoint,
  printerCredentialsRef: value.printerCredentialsRef,
});
const equal = (a: Draft, b: Draft) =>
  a.printerProvider === b.printerProvider &&
  a.printerEndpoint === b.printerEndpoint &&
  a.printerCredentialsRef === b.printerCredentialsRef;
const providers = { none: 'Disabled', epson_escpos: 'Epson ESC/POS', star_escpos: 'Star ESC/POS' };
const normalized = (draft: Draft): Draft =>
  draft.printerProvider === 'none'
    ? { printerProvider: 'none', printerEndpoint: null, printerCredentialsRef: null }
    : {
        ...draft,
        printerEndpoint: draft.printerEndpoint?.trim() || null,
        printerCredentialsRef: draft.printerCredentialsRef?.trim() || null,
      };
export function KitchenPrintingSettings() {
  const { currentProperty, propertyId, integrationConfig, mutate, setDirty } = useWorkspace();
  const client = useQueryClient();
  const [editor, setEditor] = useState(() => {
    const base = read(integrationConfig.data!);
    return { base, draft: base };
  });
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false),
    [checking, setChecking] = useState(false);
  const inFlight = useRef(false),
    errorRef = useRef<HTMLDivElement>(null);
  const dirty = !equal(normalized(editor.base), normalized(editor.draft));
  const busy = checking || mutate.isPending;
  const conflict = dirty && !equal(editor.base, read(integrationConfig.data!));
  useSettingsGuard(false, busy);
  useEffect(() => setDirty(dirty), [dirty, setDirty]);
  useEffect(() => {
    const next = read(integrationConfig.data!);
    setEditor((previous) =>
      equal(normalized(previous.base), normalized(previous.draft))
        ? { base: next, draft: next }
        : previous,
    );
  }, [integrationConfig.data]);
  function change(key: keyof Draft, value: string) {
    setEditor((previous) => ({ ...previous, draft: { ...previous.draft, [key]: value } }));
    setErrors({});
    setError('');
    setSaved(false);
  }
  function reset() {
    const next = read(integrationConfig.data!);
    setEditor({ base: next, draft: next });
    setErrors({});
    setError('');
    setSaved(false);
    mutate.reset();
  }
  async function save() {
    if (inFlight.current || busy || !dirty || conflict) return;
    const draft = normalized(editor.draft),
      checked = PropertyIntegrationConfigSchema.safeParse({
        ...integrationValues(integrationConfig.data!),
        ...draft,
      });
    if (!checked.success) {
      setErrors(
        Object.fromEntries(
          checked.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
        ),
      );
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    inFlight.current = true;
    setChecking(true);
    setError('');
    try {
      const path = `/api/v1/admin/properties/${propertyId}/integrations`;
      const fresh = await ownerApi<PropertyIntegrationConfig>(path);
      client.setQueryData(['admin-integration', propertyId], fresh);
      if (!equal(editor.base, read(fresh))) {
        setError('The saved printer connection changed. Load the latest settings before saving.');
        return;
      }
      const result = await mutate.mutateAsync({
        path,
        method: 'PUT',
        mergeIntegration: true,
        body: draft,
      });
      const accepted = PropertyIntegrationConfigSchema.safeParse(result);
      const next = accepted.success ? read(accepted.data) : draft;
      client.setQueryData(['admin-integration', propertyId], {
        ...(client.getQueryData<PropertyIntegrationConfig>(['admin-integration', propertyId]) ??
          fresh),
        ...next,
      });
      setEditor({ base: next, draft: next });
      setSaved(true);
    } catch (reason) {
      setError(
        `${reason instanceof Error ? reason.message : 'Unable to save the printer connection.'} Your draft has been kept. Try again.`,
      );
    } finally {
      inFlight.current = false;
      setChecking(false);
    }
  }
  const active = integrationConfig.data!;
  return (
    <div className="policy-settings studio-settings printer-settings">
      <StudioSummary
        icon={Printer}
        eyebrow="SAVED PRINTER CONNECTION"
        title={providers[active.printerProvider]}
        description={`${currentProperty.name} · ${active.printerProvider === 'none' ? 'Printer gateway off. Windows automatic printing is managed per outlet below.' : 'Connection details configured for kitchen printing.'}`}
      >
        <span className="policy-badge">
          {active.printerProvider === 'none' ? 'Disabled' : 'Configured'}
        </span>
      </StudioSummary>
      <PolicyForm
        label="Kitchen printer settings"
        submit={(event) => {
          event.preventDefault();
          void save();
        }}
        footer={
          <StudioSaveBar
            dirty={dirty}
            busy={busy}
            saved={saved}
            error={error}
            reset={reset}
            label="Save kitchen printer"
            disabled={conflict}
            detail="Applies to this hotel’s kitchen printer connection."
          />
        }
      >
        {conflict && (
          <div className="policy-feedback" role="alert">
            <AlertCircle aria-hidden="true" />
            <div>
              <strong>Printer settings have changed</strong>
              <p>Your draft is preserved. Load the latest connection before continuing.</p>
              <button type="button" className="policy-text-button" onClick={reset}>
                Load latest printer settings
              </button>
            </div>
          </div>
        )}
        {Object.keys(errors).length > 0 && (
          <div className="policy-feedback policy-error" tabIndex={-1} role="alert" ref={errorRef}>
            <AlertCircle aria-hidden="true" />
            <div>
              <strong>Check the printer connection</strong>
              <ul>
                {Object.entries(errors).map(([field, message]) => (
                  <li key={field}>
                    <button
                      type="button"
                      className="policy-text-button"
                      onClick={() => document.getElementById(field)?.focus()}
                    >
                      {message}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        <fieldset className="policy-fields" disabled={busy}>
          <div className="policy-layout">
            <div className="policy-sections">
              <PolicyCard
                title="Printer provider"
                description="Choose the connection used to send kitchen tickets."
                icon={Printer}
              >
                <label className="studio-field">
                  Printer provider
                  <select
                    aria-label="Printer provider"
                    value={editor.draft.printerProvider}
                    onChange={(event) => change('printerProvider', event.target.value)}
                  >
                    {Object.entries(providers).map(([value, label]) => (
                      <option value={value} key={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="policy-field-help">
                  Selecting Disabled clears the saved endpoint and credential reference when you
                  save.
                </p>
              </PolicyCard>
              {editor.draft.printerProvider !== 'none' && (
                <PolicyCard
                  title="Connection details"
                  description="Connect through the printer’s HTTPS gateway."
                  icon={Cable}
                >
                  <div className="studio-fields">
                    <label className="studio-field" htmlFor="printerEndpoint">
                      Printer HTTPS endpoint
                      <input
                        id="printerEndpoint"
                        name="printerEndpoint"
                        type="url"
                        inputMode="url"
                        autoCapitalize="none"
                        spellCheck={false}
                        autoComplete="off"
                        value={editor.draft.printerEndpoint ?? ''}
                        onChange={(event) => change('printerEndpoint', event.target.value)}
                        placeholder="https://printer.example/print"
                        aria-invalid={Boolean(errors.printerEndpoint)}
                        aria-describedby="printer-endpoint-help"
                      />
                    </label>
                    <p id="printer-endpoint-help" className="policy-field-help">
                      Enter the complete HTTPS endpoint for your configured printer gateway.
                    </p>
                    <label className="studio-field" htmlFor="printerCredentialsRef">
                      Printer credential reference
                      <input
                        id="printerCredentialsRef"
                        name="printerCredentialsRef"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={editor.draft.printerCredentialsRef ?? ''}
                        onChange={(event) => change('printerCredentialsRef', event.target.value)}
                        placeholder="vault://hotel/property/printer"
                        aria-invalid={Boolean(errors.printerCredentialsRef)}
                        aria-describedby="printer-credential-help"
                      />
                    </label>
                    <p id="printer-credential-help" className="policy-field-help">
                      Optional. Use a vault://, aws-sm://, gcp-sm:// or azure-kv:// reference to the
                      stored credential.
                    </p>
                  </div>
                </PolicyCard>
              )}
            </div>
            <aside className="policy-aside">
              <section className="policy-saved-card">
                <span className="policy-eyebrow">CURRENTLY SAVED</span>
                <h2>{providers[active.printerProvider]}</h2>
                <dl className="studio-saved-values">
                  <div>
                    <dt>HTTPS endpoint</dt>
                    <dd>{active.printerEndpoint || 'Not configured'}</dd>
                  </div>
                  <div>
                    <dt>Credential reference</dt>
                    <dd>{active.printerCredentialsRef || 'Not configured'}</dd>
                  </div>
                </dl>
                <p className="policy-aside-note">
                  These are saved configuration values. Printer availability is determined when
                  tickets are sent.
                </p>
              </section>
              <section className="policy-guidance">
                <ShieldCheck aria-hidden="true" />
                <h2>Prepare the connection</h2>
                <ul>
                  <li>
                    <Check aria-hidden="true" />
                    <span>Use a reachable HTTPS printer gateway.</span>
                  </li>
                  <li>
                    <Check aria-hidden="true" />
                    <span>Keep credentials in the configured secret store.</span>
                  </li>
                  <li>
                    <Check aria-hidden="true" />
                    <span>Save after reviewing the provider and endpoint.</span>
                  </li>
                </ul>
              </section>
            </aside>
          </div>
        </fieldset>
      </PolicyForm>
      <Equipment key={propertyId} propertyId={propertyId} />
    </div>
  );
}
