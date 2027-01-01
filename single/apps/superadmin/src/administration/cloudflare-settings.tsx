import { useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Cloud,
  ShieldCheck,
  KeyRound,
  RefreshCw,
  Trash2,
  ExternalLink,
  Eraser,
} from 'lucide-react';
import { ownerApi } from '../api.js';
import { useSettingsGuard } from './settings-studio.js';
import './cloudflare-settings.css';

type State = {
  revision: number;
  zone: string;
  configured: boolean;
  busy: boolean;
  verified?: string;
  expires?: string;
  urls: string[];
  last?: { at: string; accepted: number; ok: boolean };
};
const stamp = (s: string) => new Date(s).toLocaleString();
export function CloudflareSettings({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/superadmin/cloudflare/' + propertyId;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<State>(path),
    retry: false,
    refetchInterval: (q) => (q.state.data?.busy ? 5000 : false),
  });
  const [zone, setZone] = useState<string | null>(null),
    [dirty, edit] = useState(false),
    [pending, setPending] = useState(''),
    [error, fail] = useState(''),
    [notice, say] = useState('');
  const token = useRef<HTMLInputElement>(null),
    lock = useRef(false);
  const changed = dirty || zone !== null;
  useSettingsGuard(changed, !!pending);
  const data = query.data;
  if (!data || query.isError)
    return (
      <section className="sw-box" role="status">
        {query.isPending ? (
          'Loading Cloudflare settings…'
        ) : (
          <>
            Cloudflare settings unavailable.{' '}
            <button onClick={() => void query.refetch()}>Retry</button>
          </>
        )}
      </section>
    );
  const disabled = !!pending || data.busy;
  const expired = !!data.expires && Date.parse(data.expires) <= Date.now();
  const submit = async (action: 'save' | 'test' | 'remove' | 'purge') => {
    if (lock.current || disabled) return;
    if (
      action === 'purge' &&
      !window.confirm(
        'Purge ' +
          data.urls.length +
          ' retired Windows 7 installer URLs from Cloudflare? Standard downloads and the offsite archive will stay intact.',
      )
    )
      return;
    if (
      action === 'remove' &&
      !window.confirm(
        'Remove the saved Cloudflare credentials from QR Admin? Revoke the API token separately in Cloudflare.',
      )
    )
      return;
    lock.current = true;
    setPending(action);
    say('');
    fail('');
    const body = {
      action,
      revision: data.revision,
      ...(action === 'save'
        ? { zone: zone ?? data.zone, token: token.current?.value.trim() }
        : action === 'purge'
          ? { confirm: 'retired-auto-setup' }
          : {}),
    };
    try {
      await client.cancelQueries({ queryKey: [path] });
      const res = await ownerApi<State>(path, { method: 'POST', body: JSON.stringify(body) });
      client.setQueryData([path], res);
      if (token.current) token.current.value = '';
      edit(false);
      setZone(null);
      if (action === 'purge' && !res.last?.ok)
        fail(
          'Purge incomplete. Check the zone ID, Cache Purge permission and rate limits before retrying.',
        );
      else
        say(
          {
            test: 'The saved token is active.',
            save: 'Token verified and credentials saved.',
            remove: 'Saved credentials removed.',
            purge:
              'Cloudflare accepted the purge request. Cached copies may take time to disappear.',
          }[action],
        );
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Request failed. Refresh and try again.');
      await query.refetch();
    } finally {
      lock.current = false;
      setPending('');
    }
  };
  return (
    <div className="cf-settings">
      <section className="cf-site">
        <Cloud size={28} aria-hidden />
        <div>
          <small>Download host</small>
          <strong>updates.ternopildew.com</strong>
        </div>
        <span className={data.configured && !expired ? 'cf-active' : ''}>
          {data.busy
            ? 'Purge in progress'
            : expired
              ? 'Token expired'
              : data.configured
                ? 'Credentials saved'
                : 'Not configured'}
        </span>
      </section>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="cf-grid">
        <form
          className="sw-box"
          onSubmit={(e) => {
            e.preventDefault();
            void submit('save');
          }}
        >
          <h2>
            <KeyRound size={19} />
            API credentials
          </h2>
          <label>
            Zone ID
            <input
              required
              pattern="[0-9a-fA-F]{32}"
              maxLength={32}
              title="32 hexadecimal characters"
              autoComplete="off"
              value={zone ?? data.zone}
              disabled={disabled}
              onChange={(e) => setZone(e.target.value.trim())}
              placeholder="32-character zone ID"
            />
          </label>
          <label>
            User API token
            <input
              type="password"
              ref={token}
              required
              minLength={20}
              maxLength={512}
              autoComplete="new-password"
              disabled={disabled}
              onChange={(e) => edit(!!e.target.value)}
              placeholder={
                data.configured
                  ? 'Enter a new token to replace the saved one'
                  : 'Paste the Cloudflare token'
              }
            />
          </label>
          <p>
            Tokens are encrypted and never displayed after saving. Verification checks token status.
            Zone access is checked when you purge.
          </p>
          {data.verified && (
            <small>
              Last verified · {stamp(data.verified)}
              {data.expires ? ' · Expires ' + stamp(data.expires) : ''}
            </small>
          )}
          <div className="cf-actions">
            <button type="submit" disabled={disabled} className="cf-primary">
              <ShieldCheck size={16} />
              {pending === 'save' ? 'Verifying…' : 'Verify and save'}
            </button>
            {data.configured && (
              <>
                <button
                  type="button"
                  disabled={disabled || changed}
                  onClick={() => void submit('test')}
                >
                  <RefreshCw size={15} />
                  Test token
                </button>
                <button type="button" disabled={disabled} onClick={() => void submit('remove')}>
                  <Trash2 size={15} />
                  Remove
                </button>
              </>
            )}
            {changed && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setZone(null);
                  edit(false);
                  if (token.current) token.current.value = '';
                }}
              >
                Discard
              </button>
            )}
          </div>
        </form>
        <section className="sw-box">
          <h2>Connect Cloudflare</h2>
          <ol>
            <li>
              Open <strong>ternopildew.com</strong> in Cloudflare. Copy its Zone ID from Overview.
            </li>
            <li>
              Create a custom user API token. Select <strong>Zone → Cache Purge → Purge</strong> and
              include only this zone.
            </li>
            <li>
              Set a short expiry, paste the token here and select <strong>Verify and save</strong>.
            </li>
          </ol>
          <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer">
            Create a Cloudflare token <ExternalLink size={15} />
          </a>
        </section>
      </div>
      <section className="sw-box">
        <h2>
          <Eraser size={19} />
          Retired installer cache
        </h2>
        <p>
          Clear only the Windows 7 Auto Setup links. This leaves Standard downloads, Legacy updates,
          other site content and offsite archives intact.
        </p>
        {data.last && (
          <strong>
            Last request · {data.last.accepted} of {data.urls.length} URLs accepted ·{' '}
            {stamp(data.last.at)}
          </strong>
        )}
        <details>
          <summary>Review {data.urls.length} URLs</summary>
          <div className="cf-urls">
            {data.urls.map((url) => (
              <code key={url}>{url}</code>
            ))}
          </div>
        </details>
        <div className="cf-actions">
          <button
            disabled={disabled || !data.configured || expired || changed}
            onClick={() => void submit('purge')}
          >
            {pending === 'purge' || data.busy ? 'Purging…' : 'Purge retired URLs'}
          </button>
        </div>
      </section>
    </div>
  );
}
