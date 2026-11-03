import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CorporateSsoConfigSchema, type CorporateSsoConfig } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
interface Config {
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
export function CorporateSsoPage({ propertyId }: { propertyId: string }) {
  const config = useQuery({
    queryKey: ['staff-access-config', propertyId],
    queryFn: () => ownerApi<Config>(`/api/v1/superadmin/staff-access/properties/${propertyId}`),
  });
  return (
    <div className="owner-page admin-workspace">
      <header className="staff-page__header">
        <span className="staff-eyebrow">Access & Audit</span>
        <h1>Corporate SSO</h1>
        <p>
          Connect the hotel’s identity provider. One connection is active per property; staff
          accounts and role permissions stay under hotel control.
        </p>
      </header>
      {config.isLoading ? (
        <p role="status">Loading corporate SSO…</p>
      ) : config.error ? (
        <p role="alert">{config.error.message}</p>
      ) : (
        config.data && <SsoForm key={propertyId} propertyId={propertyId} config={config.data.sso} />
      )}
    </div>
  );
}
function SsoForm({ propertyId, config }: { propertyId: string; config: Config['sso'] }) {
  const secretInput = useRef<HTMLInputElement>(null);
  const client = useQueryClient(),
    [provider, setProvider] = useState<CorporateSsoConfig['provider']>(config.provider),
    [issuer, setIssuer] = useState(config.issuer),
    [domains, setDomains] = useState(config.allowedEmailDomains.join(', ')),
    [error, setError] = useState(''),
    [dirty, setDirty] = useState(false),
    [notice, setNotice] = useState('');
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const nav = (e: Event) => {
      if (dirty && !window.confirm('Discard unsaved corporate SSO settings?')) e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    window.addEventListener('hotelqr:before-admin-navigation', nav);
    return () => {
      window.removeEventListener('beforeunload', handler);
      window.removeEventListener('hotelqr:before-admin-navigation', nav);
    };
  }, [dirty]);
  const save = useMutation({
    mutationFn: (input: CorporateSsoConfig) =>
      ownerApi(`/api/v1/superadmin/staff-access/properties/${propertyId}/sso`, {
        method: 'PUT',
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      setDirty(false);
      if (secretInput.current) secretInput.current.value = '';
      setNotice(
        'Corporate SSO settings saved. Complete a staff sign-in to validate client credentials and access.',
      );
      await client.invalidateQueries({ queryKey: ['staff-access-config', propertyId] });
    },
  });
  const test = useMutation({
    mutationFn: () =>
      ownerApi<{ message: string; issuer: string; checkedAt: string }>(
        `/api/v1/superadmin/staff-access/properties/${propertyId}/sso/test`,
        { method: 'POST' },
      ),
  });
  const selected = providers.find((p) => p.id === provider)!;
  function changeProvider(value: typeof provider) {
    setProvider(value);
    setIssuer(value === 'google' ? 'https://accounts.google.com' : '');
    setDirty(true);
  }
  return (
    <>
      <section className="staff-panel">
        <h2>Choose the identity provider</h2>
        <div className="sso-provider-options">
          {providers.map((p) => (
            <label key={p.id} className={provider === p.id ? 'is-selected' : ''}>
              <input
                type="radio"
                name="sso-provider"
                checked={provider === p.id}
                onChange={() => changeProvider(p.id)}
              />
              <strong>{p.name}</strong>
            </label>
          ))}
        </div>
        <p>{selected.note}</p>
        <p>
          Keep the Hotel Super Admin’s password and authenticator available as the administrative
          recovery route.
        </p>
      </section>
      <section className="staff-panel">
        <h2>{selected.name} connection</h2>
        <p>Register this exact redirect URI with the provider:</p>
        <code className="admin-copy-value">{config.redirectUri}</code>
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard
              .writeText(config.redirectUri)
              .then(() => setNotice('Redirect URI copied.'))
              .catch(() => setError('Copy the redirect URI shown above.'))
          }
        >
          Copy redirect URI
        </button>
        {notice && (
          <p className="form-success" role="status">
            {notice}
          </p>
        )}
        {(error || save.error) && (
          <p className="form-error" role="alert">
            {error || save.error?.message}
          </p>
        )}
        <form
          className="admin-form-grid"
          onChangeCapture={() => setDirty(true)}
          onSubmit={(event) => {
            event.preventDefault();
            const f = new FormData(event.currentTarget),
              secret = String(f.get('clientSecret') ?? '');
            const parsed = CorporateSsoConfigSchema.safeParse({
              enabled: f.get('enabled') === 'on',
              provider,
              label: f.get('label'),
              issuer,
              clientId: f.get('clientId'),
              ...(secret ? { clientSecret: secret } : {}),
              allowedEmailDomains: domains.split(/[\s,;]+/).filter(Boolean),
              autoProvision: f.get('autoProvision') === 'on',
              defaultRole: f.get('defaultRole'),
            });
            if (!parsed.success) {
              setError(parsed.error.issues[0]?.message ?? 'Check the connection settings');
              return;
            }
            setError('');
            save.mutate(parsed.data);
          }}
        >
          <fieldset className="admin-form-grid span-2" disabled={save.isPending}>
            <label>
              Button label
              <input
                name="label"
                defaultValue={config.label || `Continue with ${selected.name}`}
                maxLength={80}
                required
              />
            </label>
            {provider === 'entra' && (
              <label>
                Directory tenant ID
                <input
                  name="tenantId"
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  defaultValue={config.issuer.match(/microsoftonline\.com\/([^/]+)/)?.[1] ?? ''}
                  pattern="[0-9a-fA-F-]{36}"
                  onChange={(e) => {
                    setIssuer(`https://login.microsoftonline.com/${e.target.value}/v2.0`);
                    setDirty(true);
                  }}
                  required
                />
              </label>
            )}
            <label className="span-2">
              Issuer URL
              <input
                type="url"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                readOnly={provider === 'google' || provider === 'entra'}
                placeholder={
                  provider === 'okta'
                    ? 'https://your-company.okta.com/oauth2/default'
                    : 'https://identity.company.com'
                }
                required
              />
              <small>Use the exact issuer published by the provider’s OpenID configuration.</small>
            </label>
            <label>
              Application / client ID
              <input
                name="clientId"
                defaultValue={config.clientId}
                autoComplete="off"
                maxLength={500}
                required
              />
            </label>
            <label>
              Client secret
              <input
                name="clientSecret"
                ref={secretInput}
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={4096}
                placeholder={
                  config.secretConfigured && provider === config.provider
                    ? 'Stored securely · leave blank to keep'
                    : 'Enter the client secret value'
                }
                required={!config.secretConfigured || provider !== config.provider}
              />
              <small>Encrypted on the server; never returned by the API.</small>
            </label>
            <label className="span-2">
              Allowed company email domains
              <input
                value={domains}
                onChange={(e) => setDomains(e.target.value)}
                placeholder="hotel.com, hotelgroup.com"
                required
              />
              <small>Exact domains only. Wildcards and personal accounts are not accepted.</small>
            </label>
            <label className="admin-check span-2">
              <input type="checkbox" name="autoProvision" defaultChecked={config.autoProvision} />
              Automatically create approved-domain staff on first company sign-in
            </label>
            <label>
              Initial role for new SSO staff
              <select name="defaultRole" defaultValue={config.defaultRole}>
                <option value="front_desk">Front desk</option>
                <option value="waiter">Waiter</option>
                <option value="kitchen">Kitchen</option>
                <option value="bar">Bar</option>
                <option value="runner">Runner</option>
              </select>
              <small>
                Manager and administrator access must be granted separately by the hotel owner.
              </small>
            </label>
            <label className="admin-check span-2">
              <input type="checkbox" name="enabled" defaultChecked={config.enabled} />
              Enable this corporate sign-in connection
            </label>
            <p className="span-2">
              Saving or rotating a connection invalidates pending SSO sign-ins. Privileged staff
              need provider MFA or their HotelQR authenticator. Company sign-in never grants a role
              from the email domain alone.
            </p>
            <button disabled={save.isPending} className="span-2">
              {save.isPending ? 'Validating and saving…' : 'Save corporate SSO'}
            </button>
          </fieldset>
        </form>
      </section>
      <section className="staff-panel">
        <h2>Connection verification</h2>
        <p>
          Test the saved issuer’s discovery document and signing keys. A successful staff sign-in is
          required to verify client credentials, user assignment and provider policy.
        </p>
        <button disabled={test.isPending || dirty || !config.issuer} onClick={() => test.mutate()}>
          {test.isPending ? 'Testing…' : 'Test saved connection'}
        </button>
        {dirty && <p>Save your changes before testing.</p>}
        {test.error && (
          <p role="alert" className="form-error">
            {test.error.message}
          </p>
        )}
        {test.data && (
          <p role="status" className="form-success">
            {test.data.message}
          </p>
        )}
      </section>
    </>
  );
}
