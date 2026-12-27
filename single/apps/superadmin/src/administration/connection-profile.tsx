import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  integrationFields,
  privateIntegrationField,
  type IntegrationStatus,
  type IntegrationService,
} from '@hotelqr/contracts';
import { KeyRound } from 'lucide-react';
import { ownerApi } from '../api.js';
import { AdminDialog } from './dialog.js';
import { useWorkspace } from './context.js';

type ProfileProps = {
  service: IntegrationService;
  name: string;
  legacy?: boolean;
  onSaved?: () => void;
};
export function ConnectionProfile(props: ProfileProps) {
  const { propertyId } = useWorkspace();
  return <ProfileEditor key={propertyId + ':' + props.service} {...props} />;
}
function ProfileEditor({ service, name, legacy = false, onSaved }: ProfileProps) {
  const { propertyId, currentProperty } = useWorkspace();
  const path = '/api/v1/admin/properties/' + propertyId + '/integrations/credentials/' + service;
  const client = useQueryClient();
  const status = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<IntegrationStatus>(path),
    retry: false,
  });
  const [editing, edit] = useState<IntegrationStatus | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const data = status.data;
  const invoice = service.startsWith('nibss-'),
    bridge = 'token' in integrationFields[service];
  const title = invoice ? 'NInvoiceX · ' + (service === 'nibss-live' ? 'Live' : 'Sandbox') : name;
  if (!data)
    return status.isError ? (
      <button type="button" className="policy-secondary" onClick={() => void status.refetch()}>
        Retry credential status
      </button>
    ) : (
      <p role="status">Checking setup…</p>
    );
  return (
    <div className="connection-profile">
      <div>
        <KeyRound aria-hidden="true" size={18} />
        <strong>{title}</strong>
        <span className="payment-selection-tag">
          {data.revision
            ? 'Credentials saved'
            : data.serverConfigured
              ? 'Server configuration'
              : legacy
                ? 'Previous configuration'
                : 'Setup needed'}
        </span>
      </div>
      <p>
        {invoice
          ? 'Enter the business identity, supplier address and OAuth credentials for this mode.'
          : bridge
            ? 'Use the token issued for this hotel’s folio bridge.'
            : service === 'paystack'
              ? 'Use your Paystack secret key for checkout and webhook verification.'
              : 'Enter the API key and webhook signing secret for the same account.'}
      </p>
      {!data.endpointReady && (
        <p className="payment-context-note">
          Ask the server administrator to configure{' '}
          {invoice
            ? 'the NInvoiceX URLs for this mode'
            : 'the approved bridge URL and start date for this hotel'}
          . Credentials alone cannot activate this connection.
        </p>
      )}
      <button
        className="policy-secondary"
        type="button"
        onClick={() => {
          edit(data);
          setError('');
          setNotice('');
        }}
      >
        {data.revision ? 'Update credentials' : 'Set up credentials'}
      </button>
      {notice && <p role="status">{notice}</p>}
      {editing &&
        createPortal(
          <AdminDialog drawer title={title + ' credentials'} busy={busy} close={() => edit(null)}>
            <form
              className="profile-form"
              autoComplete="off"
              onSubmit={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (busy) return;
                const values = Object.fromEntries(
                  Array.from(new FormData(e.currentTarget)).filter(([, v]) => String(v).trim()),
                );
                if (!Object.keys(values).length) {
                  setError('Enter the new credentials to save.');
                  return;
                }
                setBusy(true);
                setError('');
                try {
                  const saved = await ownerApi<IntegrationStatus>(path, {
                    method: 'PUT',
                    body: JSON.stringify({ revision: editing.revision, values }),
                  });
                  client.setQueryData([path], saved);
                  edit(null);
                  onSaved?.();
                  setNotice(
                    'Credentials saved. Review the selected provider and save any remaining changes.',
                  );
                } catch (reason) {
                  setError(
                    reason instanceof Error ? reason.message : 'Could not save credentials.',
                  );
                  void status.refetch();
                } finally {
                  setBusy(false);
                }
              }}
            >
              <strong>{currentProperty.name}</strong>
              <p>
                Saving replaces the credentials for this connection immediately, even if you discard
                other changes. Switching providers is a separate action.
              </p>
              {editing.revision > 0 && <p>Leave a secret blank to keep its saved value.</p>}
              <fieldset disabled={busy}>
                {Object.entries(integrationFields[service]).map(([field, label]) => {
                  const hidden = privateIntegrationField(field);
                  return (
                    <label key={field}>
                      {label}
                      <input
                        name={field}
                        type={hidden ? 'password' : field === 'supplierEmail' ? 'email' : 'text'}
                        autoComplete={hidden ? 'new-password' : 'off'}
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder={hidden && editing.revision ? 'Saved securely' : undefined}
                        minLength={field === 'token' ? 32 : hidden ? 8 : 1}
                        maxLength={hidden ? 2048 : 200}
                        defaultValue={hidden ? '' : (editing.fields[field] ?? '')}
                        required={
                          !(
                            service === 'paystack' &&
                            ['webhookSecret', 'previousWebhookSecret'].includes(field)
                          ) &&
                          (!hidden || !editing.revision)
                        }
                      />
                    </label>
                  );
                })}
                {service === 'paystack' && !!editing.revision && (
                  <label>
                    <input type="checkbox" name="previousWebhookSecret" value="retire-previous" />{' '}
                    Retire the previous webhook secret
                  </label>
                )}
              </fieldset>
              <p>
                Secrets are encrypted and cannot be displayed again. Confirm the change with MFA.
              </p>
              {error && <p role="alert">{error}</p>}
              <button type="submit" className="primary-button" disabled={busy}>
                {busy ? 'Saving…' : 'Save credentials'}
              </button>
            </form>
          </AdminDialog>,
          document.body,
        )}
    </div>
  );
}
