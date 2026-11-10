import { useState } from 'react';
import type { FirsProviderConfigInput } from '@hotelqr/contracts';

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
