import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Link2, ShieldCheck, Users } from 'lucide-react';
import { CorporateSsoConfigSchema, type CorporateSsoConfig } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { PolicyCard, PolicyForm } from './policy-ui.js';
import { StudioSaveBar, useSettingsGuard } from './settings-studio.js';
import {
  AccessPage,
  AccessMetric,
  AccessNotice,
  AccessState,
  accessDate,
  useAccessMutation,
  type AccessNavigation,
} from './access-ui.js';
export interface AccessConfig {
  badgeEnabled: boolean;
  sso: Omit<CorporateSsoConfig, 'clientSecret'> & {
    secretConfigured: boolean;
    redirectUri: string;
    revision: number;
    testedAt: string | null;
  };
}
const providers = [
  {
    id: 'entra',
    name: 'Microsoft Entra ID',
    note: 'Use a single-tenant Web application. Add the redirect URI below, grant openid/email/profile, and use the client secret value, not its ID.',
  },
  {
    id: 'google',
    name: 'Google Workspace',
    note: 'Create an OAuth Web application in your organisation project. Set the consent audience to Internal and register the exact redirect URI below. Use your Workspace domains; personal Gmail accounts are rejected.',
  },
  {
    id: 'okta',
    name: 'Okta',
    note: 'Create an OIDC Web Application with authorization-code and PKCE support. Assign the HotelQR application only to approved hotel staff and register the redirect URI below.',
  },
  {
    id: 'oidc',
    name: 'Custom OIDC',
    note: 'Use an OpenID Connect provider with authorization code, PKCE S256, signed ID tokens, discovery and public signing keys.',
  },
] as const;
const values = (config: AccessConfig['sso']) => ({
  enabled: config.enabled,
  provider: config.provider,
  label: config.label,
  issuer: config.issuer,
  clientId: config.clientId,
  clientSecret: '',
  domains: config.allowedEmailDomains.join(', '),
  autoProvision: config.autoProvision,
  defaultRole: config.defaultRole,
});
export function CorporateSsoPage({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate?: AccessNavigation;
}) {
  const config = useQuery({
    queryKey: ['staff-access-config', propertyId],
    queryFn: () =>
      ownerApi<AccessConfig>(`/api/v1/superadmin/staff-access/properties/${propertyId}`),
  });
  return (
    <AccessPage
      title="Corporate SSO"
      description="Connect a company identity provider. Staff accounts, roles and permissions remain under hotel control."
      section="access/sso"
      navigate={navigate}
    >
      <AccessState
        loading={config.isPending}
        error={config.error}
        retry={() => void config.refetch()}
      />
      {config.data && <SsoForm propertyId={propertyId} config={config.data.sso} />}
    </AccessPage>
  );
}
function SsoForm({ propertyId, config }: { propertyId: string; config: AccessConfig['sso'] }) {
  const client = useQueryClient(),
    [draft, setDraft] = useState(() => values(config)),
    [base, setBase] = useState(config),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const dirty = JSON.stringify(draft) !== JSON.stringify(values(base)),
    conflict = dirty && config.revision !== base.revision;
  const path = `/api/v1/superadmin/staff-access/properties/${propertyId}`;
  const save = useAccessMutation(
    async (input: CorporateSsoConfig) => {
      const fresh = await ownerApi<AccessConfig>(path);
      client.setQueryData(['staff-access-config', propertyId], fresh);
      if (fresh.sso.revision !== base.revision)
        throw new Error(
          'The saved SSO connection changed. Load the latest settings before saving.',
        );
      return ownerApi<AccessConfig>(path + '/sso', { method: 'PUT', body: JSON.stringify(input) });
    },
    async (data) => {
      client.setQueryData(['staff-access-config', propertyId], data);
      setBase(data.sso);
      setDraft(values(data.sso));
      setNotice(
        'Corporate SSO settings saved. Complete a staff sign-in to validate client credentials and access.',
      );
      setError('');
    },
  );
  const test = useAccessMutation(
    () =>
      ownerApi<{ message: string; issuer: string; checkedAt: string }>(path + '/sso/test', {
        method: 'POST',
      }),
    () => client.invalidateQueries({ queryKey: ['staff-access-config', propertyId] }),
  );
  const busy = save.isPending || test.isPending;
  useSettingsGuard(dirty, busy);
  useEffect(() => {
    if (!dirty) {
      setBase(config);
      setDraft(values(config));
    }
  }, [config]);
  const selected = providers.find((p) => p.id === draft.provider)!;
  const change = (patch: Partial<typeof draft>) => {
    setDraft((previous) => ({ ...previous, ...patch }));
    setError('');
    setNotice('');
    test.reset();
    save.reset();
  };
  function reset() {
    setBase(config);
    setDraft(values(config));
    setError('');
    setNotice('');
    save.reset();
    test.reset();
  }
  const connectionChanged =
    draft.provider !== base.provider ||
    draft.issuer.replace(/\/$/, '') !== base.issuer.replace(/\/$/, '') ||
    draft.clientId.trim() !== base.clientId;
  return (
    <>
      <div className="access-metrics">
        <AccessMetric
          icon={KeyRound}
          label="SAVED COMPANY SIGN-IN"
          value={config.enabled ? 'Enabled' : 'Disabled'}
          detail={providers.find((p) => p.id === config.provider)?.name ?? config.provider}
        />
        <AccessMetric
          icon={ShieldCheck}
          label="LAST DISCOVERY CHECK"
          value={config.testedAt ? 'Recorded' : 'Not yet tested'}
          detail={
            config.testedAt ? accessDate(config.testedAt) : 'Test saved discovery and signing keys'
          }
        />
      </div>
      <AccessNotice notice={notice} />
      <PolicyForm
        label="Corporate SSO settings"
        submit={(event) => {
          event.preventDefault();
          if (busy || !dirty || conflict) return;
          const parsed = CorporateSsoConfigSchema.safeParse({
            ...draft,
            allowedEmailDomains: draft.domains.split(/[\s,;]+/).filter(Boolean),
            clientSecret: draft.clientSecret || undefined,
          });
          if (!parsed.success) {
            setError(
              parsed.error.issues
                .map((issue) => `${String(issue.path[0])}: ${issue.message}`)
                .join(' '),
            );
            return;
          }
          if ((connectionChanged || !base.secretConfigured) && !draft.clientSecret) {
            setError('Enter a client secret for this new or changed connection.');
            return;
          }
          setError('');
          void save.run(parsed.data);
        }}
        footer={
          <StudioSaveBar
            dirty={dirty}
            busy={busy}
            saved={!!notice && notice.startsWith('Corporate SSO settings saved')}
            error={error || save.error?.message}
            reset={reset}
            label="Save corporate SSO"
            disabled={conflict}
            detail="One company connection is active per property. Existing staff permissions are preserved."
          />
        }
      >
        {conflict && (
          <div className="form-error" role="alert">
            <p>The saved SSO connection changed. Your draft is preserved.</p>
            <button type="button" className="policy-secondary" disabled={busy} onClick={reset}>
              Load latest settings
            </button>
          </div>
        )}
        <fieldset className="access-editor-fields" disabled={busy}>
          <legend className="policy-sr-only">Company connection settings</legend>
          <PolicyCard
            title="Identity provider"
            description="Choose the provider used by your organisation."
            icon={KeyRound}
          >
            <fieldset className="sso-provider-options">
              <legend className="policy-sr-only">Corporate identity provider</legend>
              {providers.map((p) => (
                <label key={p.id} className={draft.provider === p.id ? 'is-selected' : ''}>
                  <input
                    type="radio"
                    name="sso-provider"
                    checked={draft.provider === p.id}
                    onChange={() =>
                      change({
                        provider: p.id,
                        issuer: p.id === 'google' ? 'https://accounts.google.com' : '',
                        clientSecret: '',
                      })
                    }
                  />
                  <strong>{p.name}</strong>
                </label>
              ))}
            </fieldset>
            <p className="access-context">{selected.note}</p>
          </PolicyCard>
          <PolicyCard
            title={`${selected.name} connection`}
            description="Register the exact callback address, then enter the application details."
            icon={Link2}
          >
            <div className="access-copy">
              <div>
                <span>Redirect URI</span>
                <code>{config.redirectUri}</code>
              </div>
              <button
                type="button"
                className="policy-secondary"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(config.redirectUri)
                    .then(() => setNotice('Redirect URI copied.'))
                    .catch(() => setError('Copy the redirect URI shown above.'))
                }
              >
                <Copy aria-hidden="true" />
                Copy redirect URI
              </button>
            </div>
            <div className="access-field-grid">
              <label>
                Button label
                <input
                  value={draft.label}
                  onChange={(e) => change({ label: e.target.value })}
                  maxLength={80}
                  required
                />
              </label>
              {draft.provider === 'entra' && (
                <label>
                  Directory tenant ID
                  <input
                    value={draft.issuer.match(/microsoftonline\.com\/([^/]+)/)?.[1] ?? ''}
                    onChange={(e) =>
                      change({ issuer: `https://login.microsoftonline.com/${e.target.value}/v2.0` })
                    }
                    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                    autoComplete="off"
                  />
                </label>
              )}
              <label className="span-2">
                Issuer URL
                <input
                  type="url"
                  aria-label="Issuer URL"
                  value={draft.issuer}
                  onChange={(e) => change({ issuer: e.target.value })}
                  readOnly={draft.provider === 'entra' || draft.provider === 'google'}
                  required
                  maxLength={500}
                  placeholder={
                    draft.provider === 'okta'
                      ? 'https://hotel.okta.com/oauth2/default'
                      : 'https://identity.company.com'
                  }
                />
                <small>
                  Use the exact issuer published by the provider’s OpenID configuration.
                </small>
              </label>
              <label>
                Application / client ID
                <input
                  value={draft.clientId}
                  onChange={(e) => change({ clientId: e.target.value })}
                  maxLength={500}
                  autoComplete="off"
                  required
                />
              </label>
              <label>
                Client secret
                <input
                  type="password"
                  aria-label="Client secret"
                  value={draft.clientSecret}
                  onChange={(e) => change({ clientSecret: e.target.value })}
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={4096}
                  placeholder={
                    config.secretConfigured && !connectionChanged
                      ? 'Stored securely · leave blank to keep'
                      : 'Enter the client secret value'
                  }
                  required={!config.secretConfigured || connectionChanged}
                />
                <small>Encrypted on the server; never returned by the API.</small>
              </label>
            </div>
          </PolicyCard>
          <PolicyCard
            title="Staff access policy"
            description="Control eligible company domains and the initial permissions for newly created staff."
            icon={Users}
          >
            <div className="access-form">
              <label>
                Allowed company email domains
                <input
                  aria-label="Allowed company email domains"
                  value={draft.domains}
                  onChange={(e) => change({ domains: e.target.value })}
                  placeholder="hotel.com, hotelgroup.com"
                  required
                />
                <small>Exact domains only. Wildcards and personal accounts are not accepted.</small>
              </label>
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={draft.autoProvision}
                  onChange={(e) => change({ autoProvision: e.target.checked })}
                />
                Automatically create approved-domain staff on first company sign-in
              </label>
              <label>
                Initial role for new SSO staff
                <select
                  aria-label="Initial role for new SSO staff"
                  value={draft.defaultRole}
                  onChange={(e) =>
                    change({ defaultRole: e.target.value as typeof draft.defaultRole })
                  }
                >
                  {['front_desk', 'waiter', 'kitchen', 'bar', 'runner'].map((role) => (
                    <option value={role} key={role}>
                      {role.replace('_', ' ')}
                    </option>
                  ))}
                </select>
                <small>
                  Manager and administrator access must be granted separately by the Super Admin.
                </small>
              </label>
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => change({ enabled: e.target.checked })}
                />
                Enable this corporate sign-in connection
              </label>
              <p className="access-context">
                Saving or rotating a connection invalidates pending company sign-ins. Privileged
                staff need provider MFA or their HotelQR authenticator. Company sign-in never grants
                a role from the email domain alone.
              </p>
            </div>
          </PolicyCard>
        </fieldset>
      </PolicyForm>
      <PolicyCard
        title="Connection verification"
        description="Check the saved issuer’s discovery document and signing keys. A staff sign-in is still needed to verify client credentials and provider access policy."
        icon={ShieldCheck}
      >
        <button
          type="button"
          disabled={busy || dirty || !config.issuer}
          onClick={() => void test.run(undefined)}
        >
          {test.isPending ? 'Testing…' : 'Test saved connection'}
        </button>
        {dirty && (
          <p className="access-context">
            Save or discard your changes before testing the saved connection.
          </p>
        )}
        <AccessNotice
          error={test.error?.message}
          notice={!dirty ? test.data?.message : undefined}
        />
        <p className="access-context">
          Keep the Hotel Super Admin’s password and authenticator available as the administrative
          recovery route.
        </p>
      </PolicyCard>
    </>
  );
}
