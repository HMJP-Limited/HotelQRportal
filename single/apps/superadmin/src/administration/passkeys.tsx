import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Fingerprint } from 'lucide-react';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { ownerApi } from '../api.js';
import { ownerIdentity, type HotelSuperAdminIdentity } from '../auth.js';
import { PolicyCard } from './policy-ui.js';

const root = '/api/v1/auth/passkeys';
export async function passkeyLogin() {
  if (!browserSupportsWebAuthn())
    throw new Error('Use a browser or device that supports passkeys.');
  async function post<T>(path: string, body: object): Promise<T> {
    const res = await fetch(root + '/authentication/' + path + '?portal=admin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok)
      throw new Error(
        res.status === 403
          ? 'This account does not have QR Admin access.'
          : 'Passkey sign-in failed. Try again or use your password.',
      );
    return res.json();
  }
  const { challengeId, options } = await post<{
    challengeId: string;
    options: Parameters<typeof startAuthentication>[0]['optionsJSON'];
  }>('options', {});
  const response = await startAuthentication({ optionsJSON: options });
  return post<
    | { user: HotelSuperAdminIdentity; accessToken: string }
    | { authenticatorChallenge: string; enrollment?: { secret: string; provisioningUri: string } }
  >('verify', {
    challengeId,
    response,
  });
}

export function OwnerPasskeys() {
  const [busy, setBusy] = useState(false),
    [message, tell] = useState(''),
    [name, setName] = useState('');
  const keys = useQuery({
    queryKey: ['personal-keys', ownerIdentity()?.id],
    queryFn: () => ownerApi<{ id: string; name: string; createdAt: string }[]>(root),
  });
  async function change(id?: string) {
    if (busy) return;
    if (id && !window.confirm('Remove this passkey from both portals?')) return;
    setBusy(true);
    tell('');
    try {
      if (id) await ownerApi(root + '/' + encodeURIComponent(id), { method: 'DELETE' });
      else {
        const { challengeId, options } = await ownerApi<{
          challengeId: string;
          options: Parameters<typeof startRegistration>[0]['optionsJSON'];
        }>(root + '/registration/options?portal=admin', { method: 'POST', body: '{}' });
        const response = await startRegistration({ optionsJSON: options });
        await ownerApi(root + '/registration/verify?portal=admin', {
          method: 'POST',
          body: JSON.stringify({ name: name.trim(), challengeId, response }),
        });
        setName('');
      }
      await keys.refetch();
      tell(id ? 'Passkey removed.' : 'Your passkey is ready for QR Admin and Staff.');
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Passkey change failed. Please retry.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <PolicyCard
      icon={Fingerprint}
      title="Personal passkeys"
      description="New passkeys work on both QR Admin and Staff. Add a new one here if you registered a Staff-only passkey before RC48.4."
    >
      <form
        className="access-form"
        onSubmit={(e) => {
          e.preventDefault();
          void change();
        }}
      >
        <label>
          Passkey name
          <input
            placeholder="Office PC"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={60}
          />
        </label>
        <button
          type="submit"
          className="policy-primary"
          disabled={busy || !name.trim() || !browserSupportsWebAuthn()}
        >
          Add passkey
        </button>
      </form>
      {!browserSupportsWebAuthn() && <p>Use a compatible browser to add a passkey.</p>}
      {message && <p role="status">{message}</p>}
      {keys.isError && <p role="alert">Unable to load passkeys.</p>}
      {keys.data?.map((k) => (
        <div className="account-key-row" key={k.id}>
          <strong>{k.name}</strong>
          <span>Added {new Date(k.createdAt).toLocaleDateString()}</span>
          <button className="policy-secondary" disabled={busy} onClick={() => void change(k.id)}>
            Remove
          </button>
        </div>
      ))}
    </PolicyCard>
  );
}
