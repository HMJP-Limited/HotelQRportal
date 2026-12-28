import { OfflineTill } from './offline-till.js';
import { useEffect, useState } from 'react';
import { pos, deskSetting } from './bridge.js';
import { OrderWorkspace } from '../features/assisted-orders/page.js';
import type { StaffIdentity } from '../lib/auth.js';
import { usePosConnection } from './connection.js';
import './independent.css';

export type LocalShift = { user: StaffIdentity; until: number; cash: boolean };
export function OfflineUnlock({ begin }: { begin: (session: LocalShift) => void }) {
  const [profiles, set] = useState<Array<{ id: string; name: string; until: number }>>([]);
  const [message, warn] = useState('');
  const [busy, wait] = useState(false);
  useEffect(() => {
    void pos
      ?.independentProfiles?.()
      .then(set)
      .catch(() => warn('Protected storage unavailable.'));
  }, []);
  if (!profiles.length)
    return (
      <small>
        {message ||
          'For offline orders, first sign in online with your saved PIN and sync menus on this till.'}
      </small>
    );
  return (
    <form
      className="independent-unlock"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const fields = new FormData(e.currentTarget);
        e.currentTarget.reset();
        wait(true);
        try {
          const session = await pos?.independentUnlock?.(
            String(fields.get('profile')),
            String(fields.get('pin')),
          );
          if (session) begin(session);
          else
            warn('Check the PIN or sign in online. Five failed attempts require online sign-in.');
        } catch {
          warn('Cannot unlock this profile. Reconnect and sign in.');
        } finally {
          wait(false);
        }
      }}
    >
      <strong>Independent POS · offline sign-in</strong>
      <select name="profile" aria-label="Offline profile" required>
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <input
        name="pin"
        type="password"
        autoComplete="off"
        inputMode="numeric"
        placeholder="Six-digit PIN"
        aria-label="Offline PIN"
        pattern="[0-9]{6}"
        maxLength={6}
        required
      />
      <button disabled={busy}>{busy ? 'Checking…' : 'Work offline'}</button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}
export function IndependentPOS({ session }: { session: LocalShift }) {
  const connected = usePosConnection()?.state === 'online';
  useEffect(() => {
    const timer = setInterval(() => {
      if (Date.now() >= session.until) void pos?.lock();
    }, 1000);
    return () => clearInterval(timer);
  }, [session.until]);
  if (
    session.user.roles.some((r) => r.role === 'cashier') &&
    !session.user.roles.some((r) => r.role === 'group_admin')
  )
    return (
      <main className="pos-duty-lock">
        Connect to verify your cashier shift.{' '}
        <button onClick={() => void pos?.lock()}>Sign out</button>
      </main>
    );
  return (
    <div className="independent-pos">
      <header>
        <strong>
          {deskSetting('name')} · {session.user.name}
        </strong>
        <span role="status">
          {connected
            ? 'Back online · sign in to sync saved orders'
            : 'Offline · orders saved locally'}{' '}
          · until{' '}
          {new Date(session.until).toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
          })}
        </span>
        <OfflineTill user={session.user} local={!connected} independent />
        <button onClick={() => void pos?.lock()}>{connected ? 'Sign in to sync' : 'Lock'}</button>
      </header>
      <OrderWorkspace local={session} search={{}} />
    </div>
  );
}
