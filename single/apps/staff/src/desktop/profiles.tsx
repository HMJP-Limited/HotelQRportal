import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { UserRound, KeyRound } from 'lucide-react';
import { api } from '../lib/api.js';
import './profiles.css';

const endpoint = '/api/v1/auth/profiles';
type Profile = { name: string; id: string };
const digits = {
  type: 'password',
  inputMode: 'numeric',
  autoComplete: 'off',
  required: true,
  maxLength: 6,
  pattern: '[0-9]{6}',
} as const;

export function ProfilePicker({
  disabled,
  finish,
}: {
  disabled: boolean;
  finish: (response: Response) => Promise<void>;
}) {
  const [list, setList] = useState<Profile[]>([]);
  const [selected, select] = useState<Profile>();
  const [error, tell] = useState('');
  const [master, setMaster] = useState(false);
  const [mfa, requireMfa] = useState(false);
  const [pending, wait] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [attempt, refresh] = useState(0);
  const [status, setStatus] = useState<'loading' | 'failed' | 'ready'>('loading');
  useEffect(() => {
    const controller = new AbortController();
    const retry = () => refresh((n) => n + 1);
    let timer = window.setTimeout(() => controller.abort(), 8000);
    let active = true;
    setStatus('loading');
    void (async () => {
      let delay = 5000;
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
        if (response.status === 429)
          delay = Math.max(delay, (Number(response.headers.get('Retry-After')) || 60) * 1000);
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error();
        if (active) {
          window.clearTimeout(timer);
          setList(data);
          setStatus('ready');
        }
      } catch {
        if (!active) return;
        window.clearTimeout(timer);
        setStatus('failed');
        timer = window.setTimeout(retry, delay);
        window.addEventListener('online', retry);
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener('online', retry);
      controller.abort();
    };
  }, [attempt]);
  if (!list.length)
    return (
      <section className="pos-profiles" aria-label="Saved profiles">
        <div>
          <span role="status">
            {status === 'loading'
              ? 'Loading saved profiles…'
              : status === 'failed'
                ? 'Could not load profiles. Retrying automatically…'
                : 'No saved profiles available on this PC.'}
          </span>
          {status !== 'loading' && (
            <button type="button" disabled={disabled} onClick={() => refresh((n) => n + 1)}>
              Refresh profiles
            </button>
          )}
        </div>
      </section>
    );
  return (
    <section className="pos-profiles" aria-label="Saved profiles">
      <strong>Sign in with your PIN</strong>
      <button
        type="button"
        disabled={disabled || pending || status === 'loading'}
        onClick={() => refresh((n) => n + 1)}
      >
        Refresh profiles
      </button>
      <div>
        {list.map((p) => (
          <button
            type="button"
            key={p.id}
            disabled={disabled || pending}
            onClick={() => {
              tell('');
              requireMfa(false);
              setMaster(false);
              select(p);
              dialog.current?.showModal();
            }}
          >
            <UserRound size={17} />
            {p.name}
          </button>
        ))}
      </div>
      {createPortal(
        <dialog
          ref={dialog}
          className="pos-pin"
          aria-label="PIN sign-in"
          onCancel={(e) => {
            if (pending) e.preventDefault();
          }}
          onClose={() => {
            select(undefined);
            refresh((n) => n + 1);
          }}
        >
          {selected && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (pending) return;
                wait(true);
                tell('');
                const form = e.currentTarget,
                  fields = new FormData(form);
                try {
                  const response = await fetch(endpoint + '/login', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                      id: master ? fields.get('admin') : selected.id,
                      printProfileId: master ? selected.id : undefined,
                      pin: fields.get('pin'),
                      mfaCode: fields.get('code') || undefined,
                    }),
                  });
                  if (!response.ok) {
                    const body = await response.json().catch(() => null);
                    if (body?.error?.code === 'MFA_REQUIRED') {
                      requireMfa(true);
                      tell('Enter a valid authenticator or recovery code.');
                    } else {
                      form.reset();
                      tell(
                        response.status >= 500
                          ? 'Cannot reach the server. Try again.'
                          : 'Check your PIN or use full sign-in. Repeated failures temporarily lock PIN access.',
                      );
                    }
                    return;
                  }
                  form.reset();
                  await finish(response);
                } catch (err) {
                  tell(err instanceof Error ? err.message : 'Unable to sign in. Try again.');
                } finally {
                  wait(false);
                }
              }}
            >
              <h2>{selected.name}</h2>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setMaster(!master);
                  requireMfa(false);
                  tell('');
                }}
              >
                {master ? 'Use staff PIN' : 'Master PIN · Print transactions'}
              </button>
              {master && (
                <>
                  <small>
                    Sign in as yourself to view {selected.name}’s transactions. This opens a full
                    Super Admin session. Sign out after printing.
                  </small>
                  <label>
                    Your Super Admin profile
                    <select
                      name="admin"
                      required
                      defaultValue=""
                      disabled={pending}
                      onChange={(e) => {
                        const form = e.currentTarget.form;
                        if (form) (form.elements.namedItem('pin') as HTMLInputElement).value = '';
                        requireMfa(false);
                        tell('');
                      }}
                    >
                      <option value="" disabled>
                        Select your saved profile
                      </option>
                      {list.map((p) => (
                        <option value={p.id} key={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <small>
                    Missing your profile? Use full sign-in and set up My PIN &amp; profile on this
                    PC.
                  </small>
                </>
              )}
              <label key={String(master)}>
                {master ? 'Master PIN' : 'Six-digit PIN'}
                <input autoFocus name="pin" {...digits} />
              </label>
              {mfa && (
                <label>
                  Authenticator or recovery code
                  <input name="code" autoComplete="one-time-code" maxLength={64} required />
                </label>
              )}
              {error && <small role="alert">{error}</small>}
              <button disabled={pending} type="submit">
                {pending ? 'Checking…' : master ? 'Open transactions' : 'Sign in with PIN'}
              </button>
              <button disabled={pending} type="button" onClick={() => dialog.current?.close()}>
                Back to sign-in
              </button>
            </form>
          )}
        </dialog>,
        document.body,
      )}
    </section>
  );
}

export function ProfileSettings({ name }: { name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [remove, forget] = useState(false);
  const [message, tell] = useState('');
  const [pending, wait] = useState(false);
  return (
    <>
      <button
        type="button"
        title="My PIN & profile"
        aria-label="My PIN & profile"
        className="staff-shell-icon"
        onClick={() => {
          forget(false);
          tell('');
          dialog.current?.showModal();
        }}
      >
        <KeyRound aria-hidden />
        <span>My PIN &amp; profile</span>
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          className="pos-pin"
          aria-label="My PIN and profile"
          onClose={() => dialog.current?.querySelector('form')?.reset()}
          onCancel={(e) => {
            if (pending) e.preventDefault();
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (pending) return;
              const form = e.currentTarget,
                fields = new FormData(form);
              const pin = fields.get('pin');
              if (!remove && pin !== fields.get('repeat')) {
                tell('PINs must match.');
                return;
              }
              wait(true);
              try {
                await api(endpoint, {
                  method: 'POST',
                  body: JSON.stringify({
                    password: fields.get('password'),
                    ...(remove ? { action: 'remove' } : { action: 'save', pin }),
                  }),
                });
                form.reset();
                tell(
                  remove
                    ? 'Profile removed from this POS.'
                    : 'Profile saved. Select your name next time you sign in.',
                );
              } catch (error) {
                tell(error instanceof Error ? error.message : 'Try again.');
              } finally {
                wait(false);
              }
            }}
          >
            <h2>{name}</h2>
            <small>
              Save your name on this computer for faster sign-in. A connection and any required
              authenticator code are still needed. Lock the POS when stepping away.
            </small>
            <label>
              Current password
              <input type="password" name="password" required autoComplete="off" />
            </label>
            {!remove && (
              <>
                <label>
                  New six-digit PIN
                  <input name="pin" {...digits} />
                </label>
                <label>
                  Repeat PIN
                  <input name="repeat" {...digits} />
                </label>
              </>
            )}
            {message && <small role="status">{message}</small>}
            <button type="submit" disabled={pending}>
              {remove ? 'Confirm removal' : 'Save or replace PIN'}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                forget(!remove);
                tell('');
              }}
            >
              {remove ? 'Back to PIN setup' : 'Remove my profile from this POS'}
            </button>
            <button type="button" disabled={pending} onClick={() => dialog.current?.close()}>
              Done
            </button>
          </form>
        </dialog>,
        document.body,
      )}
    </>
  );
}
