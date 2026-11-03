import { useState } from 'react';
import { AllergenTagSchema, EU14_ALLERGENS, US9_ALLERGENS } from '@hotelqr/contracts';
import type {
  AllergenStandard,
  AllergenTag,
  RetentionPolicy,
  FirsProviderConfigInput,
} from '@hotelqr/contracts';
import type { Property, FinancialArchive } from './types.js';

export function AllergenPolicyForm({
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

export function RetentionPolicyForm({
  policy,
  pending,
  archives,
  save,
}: {
  policy: RetentionPolicy;
  pending: boolean;
  archives: FinancialArchive[];
  save: (policy: RetentionPolicy) => void;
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

export function FirsConfigForm({
  firs,
  pending,
  saveFirs,
}: {
  firs: FirsProviderConfigInput;
  pending: boolean;
  saveFirs: (config: FirsProviderConfigInput) => void;
}) {
  const [firsMode, setFirsMode] = useState(firs.mode);
  const [firsProvider, setFirsProvider] = useState(firs.provider);
  return (
    <form
      className="catalog-form firs-config-form"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        saveFirs({
          mode: firsMode,
          provider: firsMode === 'disabled' ? 'none' : firsProvider,
          merchantTin: firsMode === 'disabled' ? null : textOrNull(form.get('merchantTin')),
          credentialsRef:
            firsMode === 'disabled' || firsProvider === 'local_sandbox'
              ? null
              : textOrNull(form.get('credentialsRef')),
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
            : `Selected mode: ${firsMode === 'sandbox' ? 'Sandbox/test' : 'Live'}. Save to apply changes.`}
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
          minLength={8}
          maxLength={32}
          required={firsMode !== 'disabled'}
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
