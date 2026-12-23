import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { z } from 'zod';
import { ChangeStaffPasswordSchema, ChangeOwnBadgePinSchema } from '@hotelqr/contracts';
import {
  CreditCard,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  LockKeyhole,
  LogOut,
  Monitor,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api, download } from '../../lib/api.js';
import { clearSession, currentUser } from '../../lib/auth.js';
import { Panel, QueryNotice, Summary, useList, useOnline } from '../operations/ui.js';
import './security.css';

const PasskeysSchema = z.array(
  z.object({
    id: z.string().min(1),
    name: z.string(),
    deviceType: z.string(),
    backedUp: z.boolean(),
    createdAt: z.string(),
    lastUsedAt: z.string().nullable(),
  }),
);
const SessionsSchema = z.array(
  z.object({
    id: z.string().min(1),
    familyId: z.string().min(1),
    createdAt: z.string(),
    expiresAt: z.string(),
    mfaAt: z.string().nullable(),
  }),
);
const CardsSchema = z.array(
  z.object({
    id: z.string().min(1),
    label: z.string(),
    expiresAt: z.string().nullable(),
    revokedAt: z.string().nullable(),
    createdAt: z.string().optional(),
    lastUsedAt: z.string().nullable().optional(),
    downloadable: z.boolean().optional(),
  }),
);
const CapabilitiesSchema = z.object({ passkeyEnabled: z.boolean(), badgeEnabled: z.boolean() });
type Passkey = z.infer<typeof PasskeysSchema>[number];
type Card = z.infer<typeof CardsSchema>[number];
type Editor =
  | { kind: 'password' }
  | { kind: 'add-passkey' }
  | { kind: 'remove-passkey'; passkey: Passkey }
  | { kind: 'pin'; card: Card }
  | { kind: 'sessions' };
type Action =
  | { kind: 'password'; currentPassword: string; newPassword: string }
  | { kind: 'add-passkey'; name: string }
  | { kind: 'remove-passkey'; id: string }
  | { kind: 'pin'; id: string; currentPin: string; newPin: string }
  | { kind: 'sessions' };
function date(value?: string | null, short = false) {
  const time = Date.parse(value ?? '');
  return Number.isFinite(time)
    ? new Intl.DateTimeFormat(
        undefined,
        short ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' },
      ).format(time)
    : 'Not available';
}
function cardStatus(card: Card) {
  if (card.revokedAt) return 'revoked';
  if (card.expiresAt) {
    const time = Date.parse(card.expiresAt);
    if (!Number.isFinite(time)) return 'unavailable';
    if (time <= Date.now()) return 'expired';
  }
  return 'active';
}
function statusLabel(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function AccountSecurityPage() {
  const badgeDownload = useMutation({
    mutationFn: (id: string) => download(`/api/v1/auth/badges/${encodeURIComponent(id)}/pdf`),
  });
  const identity = currentUser(),
    client = useQueryClient(),
    online = useOnline(),
    lock = useRef(false);
  const [editor, setEditor] = useState<Editor | null>(null),
    [notice, setNotice] = useState(''),
    [leaving, setLeaving] = useState(false);
  const capabilities = useQuery({
    queryKey: ['staff-security-options'],
    queryFn: async ({ signal }) =>
      CapabilitiesSchema.parse(await api('/api/v1/auth/sso/status', { signal })),
  });
  const passkeys = useQuery({
    queryKey: ['staff-passkeys', identity?.id],
    queryFn: async ({ signal }) =>
      PasskeysSchema.parse(await api('/api/v1/auth/passkeys', { signal })),
  });
  const sessions = useQuery({
    queryKey: ['staff-sessions', identity?.id],
    queryFn: async ({ signal }) =>
      SessionsSchema.parse(await api('/api/v1/auth/sessions', { signal })),
  });
  const cards = useQuery({
    queryKey: ['own-staff-badges', identity?.id],
    queryFn: async ({ signal }) => CardsSchema.parse(await api('/api/v1/auth/badges', { signal })),
  });
  const [cardFilter, setCardFilter] = useState('all');
  // Keep expiry labels current without retaining credentials or issuing writes.
  const [, refreshExpiry] = useState(0);
  useEffect(() => {
    const tick = () => refreshExpiry((value) => value + 1);
    const timer = window.setInterval(tick, 30000);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
    };
  }, []);

  const keyList = useList(
    passkeys.data ?? [],
    (p) => p.name + ' ' + p.deviceType,
    () => true,
    (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
  );
  const cardList = useList(
    cards.data ?? [],
    (c) => c.label + ' ' + c.id,
    (c) => cardFilter === 'all' || cardStatus(c) === cardFilter,
  );
  const sessionList = useList(
    sessions.data ?? [],
    (s) => s.familyId + ' ' + date(s.createdAt),
    () => true,
    (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
  );
  const action = useMutation({
    networkMode: 'always',
    retry: 0,
    gcTime: 0,
    mutationFn: async (input: Action) => {
      if (!navigator.onLine)
        throw new Error('You are offline. Reconnect before changing account security.');
      if (input.kind === 'password')
        return api('/api/v1/auth/password/change', {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: input.currentPassword,
            newPassword: input.newPassword,
          }),
        });
      if (input.kind === 'pin')
        return api(`/api/v1/auth/badges/${encodeURIComponent(input.id)}/pin`, {
          method: 'POST',
          body: JSON.stringify({ currentPin: input.currentPin, newPin: input.newPin }),
        });
      if (input.kind === 'sessions') return api('/api/v1/auth/sessions', { method: 'DELETE' });
      if (input.kind === 'remove-passkey')
        return api(`/api/v1/auth/passkeys/${encodeURIComponent(input.id)}`, { method: 'DELETE' });
      if (!browserSupportsWebAuthn())
        throw new Error(
          'This browser does not support passkeys. Use a compatible browser or device.',
        );
      const ceremony = await api<{
        challengeId: string;
        options: Parameters<typeof startRegistration>[0]['optionsJSON'];
      }>('/api/v1/auth/passkeys/registration/options?portal=staff', { method: 'POST', body: '{}' });
      if (typeof ceremony.challengeId !== 'string' || !ceremony.options?.challenge)
        throw new Error('Passkey setup could not be started. Retry the setup.');
      let response: Awaited<ReturnType<typeof startRegistration>>;
      try {
        response = await startRegistration({ optionsJSON: ceremony.options });
      } catch (reason) {
        if (
          reason instanceof Error &&
          (reason.name === 'NotAllowedError' ||
            /cancel|timed out|not allowed/i.test(reason.message))
        ) {
          throw new Error(
            'Passkey setup was cancelled or timed out. No passkey was added. Try again when you are ready.',
            { cause: reason },
          );
        }
        throw reason;
      }
      return api('/api/v1/auth/passkeys/registration/verify?portal=staff', {
        method: 'POST',
        body: JSON.stringify({ challengeId: ceremony.challengeId, response, name: input.name }),
      });
    },
    onSuccess: async (_, input) => {
      if (['password', 'pin', 'sessions'].includes(input.kind)) {
        setEditor(null);
        setLeaving(true);
        return;
      }
      await client.invalidateQueries({ queryKey: ['staff-passkeys', identity?.id] });
      setEditor(null);
      setNotice(
        input.kind === 'add-passkey'
          ? 'Passkey registered for Staff and, if authorized, QR Admin.'
          : 'Passkey removed.',
      );
    },
  });
  useEffect(() => {
    if (leaving) {
      clearSession();
      window.location.assign('/login');
    }
  }, [leaving]);
  useBlocker({
    shouldBlockFn: () => !leaving && action.isPending,
    enableBeforeUnload: !leaving && action.isPending,
  });
  async function run(input: Action) {
    if (lock.current || action.isPending || !online || leaving) return;
    lock.current = true;
    try {
      await action.mutateAsync(input);
    } catch {
      /* Keep form values and display the action error. */
    } finally {
      lock.current = false;
    }
  }
  function open(next: Editor) {
    if (action.isPending || leaving) return;
    action.reset();
    setNotice('');
    setEditor(next);
  }
  const busy = action.isPending || leaving;
  const count = (q: { data?: unknown[]; isError: boolean; isPending: boolean }) =>
    q.isError ? 'Unavailable' : q.isPending ? '…' : (q.data?.length ?? 0);
  const activeCards = cards.data?.filter((c) => cardStatus(c) === 'active').length;
  return (
    <main className="staff-page ops-workspace staff-security-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">My account</span>
          <h1>Account Security</h1>
          <p>Manage your sign-in methods, staff cards and access across devices.</p>
        </div>
        <button
          className="ops-button"
          disabled={!online || busy}
          onClick={() => {
            void capabilities.refetch();
            void passkeys.refetch();
            void sessions.refetch();
            void cards.refetch();
          }}
        >
          <RefreshCw aria-hidden="true" />
          Refresh security
        </button>
      </header>
      <section className="staff-security-profile" aria-label="Signed-in account">
        <span className="staff-security-avatar" aria-hidden="true">
          {identity?.name
            ?.split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((s) => s[0])
            .join('')
            .toUpperCase() || 'HQ'}
        </span>
        <div>
          <span className="staff-security-eyebrow">Personal account</span>
          <h2>{identity?.name ?? 'Your account'}</h2>
          <p>{identity?.email}</p>
        </div>
        <span className="staff-security-profile__label">
          <ShieldCheck aria-hidden="true" />
          Your sign-in settings
        </span>
      </section>
      {!online && (
        <p className="ops-feedback is-warning" role="status">
          You are offline. Loaded information is available; security changes are paused until you
          reconnect.
        </p>
      )}
      {notice && (
        <p className="ops-feedback is-success" role="status">
          {notice}
        </p>
      )}
      {leaving && (
        <p className="ops-feedback" role="status">
          Security updated. Signing you out…
        </p>
      )}
      <Summary
        items={[
          {
            label: 'Password',
            value: 'Account access',
            detail: 'Change using your current password',
            icon: <LockKeyhole />,
          },
          {
            label: 'Personal passkeys',
            value: count(passkeys),
            detail: 'Registered for this account',
            icon: <Fingerprint />,
          },
          {
            label: 'Active staff cards',
            value: cards.isError ? 'Unavailable' : cards.isPending ? '…' : (activeCards ?? 0),
            detail: 'Unexpired cards that have not been revoked',
            icon: <CreditCard />,
          },
          {
            label: 'Active sessions',
            value: count(sessions),
            detail: 'Sign-in sessions returned for your account',
            icon: <Monitor />,
          },
        ]}
      />
      <nav className="staff-security-nav" aria-label="Account security sections">
        {[
          ['password', 'Password', LockKeyhole],
          ['passkeys', 'Passkeys', Fingerprint],
          ['cards', 'Staff cards', CreditCard],
          ['sessions', 'Active sessions', Monitor],
        ].map(([id, label, Icon]) => (
          <a href={`#security-${id}`} key={String(id)}>
            <Icon aria-hidden="true" />
            {String(label)}
          </a>
        ))}
      </nav>
      <div className="staff-security-grid">
        <section id="security-password" className="staff-security-section">
          <Panel
            title="Password"
            description="Update the password used to sign in to your staff account."
          >
            <div className="staff-security-feature">
              <span>
                <KeyRound aria-hidden="true" />
              </span>
              <div>
                <h3>A password only you know</h3>
                <p>Use 12–256 characters and choose a password different from your current one.</p>
              </div>
            </div>
            <div className="staff-security-note">
              <LogOut aria-hidden="true" />
              <p>
                Changing your password signs out every device, including this one. Sign in again
                with your new password.
              </p>
            </div>
            <button
              className="ops-button is-primary"
              disabled={!online || busy}
              onClick={() => open({ kind: 'password' })}
            >
              <LockKeyhole aria-hidden="true" />
              Change password
            </button>
            <p className="staff-security-help">
              Use corporate SSO without a local password? Ask your hotel administrator about your
              sign-in options.
            </p>
          </Panel>
        </section>
        <section id="security-passkeys" className="staff-security-section">
          <Panel
            title="Personal passkeys"
            description="Use a fingerprint, face, device PIN or hardware security key."
            actions={
              <button
                className="ops-button"
                disabled={
                  !online ||
                  busy ||
                  !capabilities.data?.passkeyEnabled ||
                  capabilities.isError ||
                  !browserSupportsWebAuthn()
                }
                onClick={() => open({ kind: 'add-passkey' })}
              >
                <Plus aria-hidden="true" />
                Add passkey
              </button>
            }
          >
            <QueryNotice query={capabilities} label="Sign-in options" />
            <QueryNotice query={passkeys} label="Passkeys" />
            {capabilities.data && !capabilities.isError && !capabilities.data.passkeyEnabled && (
              <p className="staff-security-note">
                Passkey sign-in is currently unavailable for this hotel. You can still review and
                remove your registered passkeys.
              </p>
            )}
            {capabilities.data?.passkeyEnabled && !browserSupportsWebAuthn() && (
              <p className="staff-security-note">
                This browser does not support passkeys. You can still review existing passkeys or
                use another compatible device to add one.
              </p>
            )}
            {passkeys.data && (
              <>
                {!keyList.total ? (
                  <p className="ops-empty">No passkeys registered yet.</p>
                ) : (
                  <ul className="staff-security-records" aria-label="Registered passkeys">
                    {keyList.rows.map((p) => (
                      <li key={p.id}>
                        <div className="staff-security-record-heading">
                          <Fingerprint aria-hidden="true" />
                          <h3>{p.name || 'Personal passkey'}</h3>
                          <span className="ops-badge">
                            {p.backedUp
                              ? 'Backed up'
                              : p.deviceType === 'multiDevice'
                                ? 'Multi-device'
                                : 'Device passkey'}
                          </span>
                        </div>
                        <dl>
                          <div>
                            <dt>Added</dt>
                            <dd>{date(p.createdAt, true)}</dd>
                          </div>
                          <div>
                            <dt>Last used</dt>
                            <dd>{p.lastUsedAt ? date(p.lastUsedAt) : 'Not used yet'}</dd>
                          </div>
                        </dl>
                        <button
                          className="ops-button is-danger"
                          disabled={!online || busy || passkeys.isError}
                          onClick={() => open({ kind: 'remove-passkey', passkey: p })}
                        >
                          <Trash2 aria-hidden="true" />
                          Remove passkey<span className="staff-security-sr-only"> {p.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {keyList.total > 12 && <nav aria-label="Passkey list pages">{keyList.pager}</nav>}
              </>
            )}
          </Panel>
        </section>
        <section id="security-cards" className="staff-security-section">
          <Panel
            title="My staff cards"
            description="Review cards issued to you and change an active card’s PIN."
          >
            <QueryNotice query={cards} label="Staff cards" />
            {capabilities.data && !capabilities.data.badgeEnabled && (
              <p className="staff-security-note">
                Badge sign-in is turned off for this hotel. PIN changes remain available for active
                cards.
              </p>
            )}
            {cards.data && (
              <>
                {badgeDownload.isError && (
                  <p role="alert" className="ops-feedback is-error">
                    {badgeDownload.error.message}
                  </p>
                )}
                <label className="staff-security-filter">
                  Show cards
                  <select
                    aria-label="Filter staff cards"
                    value={cardFilter}
                    onChange={(e) => {
                      setCardFilter(e.target.value);
                      cardList.reset();
                    }}
                  >
                    <option value="all">All cards</option>
                    <option value="active">Active cards</option>
                    <option value="expired">Expired cards</option>
                    <option value="revoked">Revoked cards</option>
                  </select>
                </label>
                {!cardList.total ? (
                  <div className="ops-empty">
                    <h3>
                      {cards.data.length ? 'No cards match this filter' : 'No staff cards issued'}
                    </h3>
                    <p>Your hotel administrator issues and replaces staff cards.</p>
                  </div>
                ) : (
                  <ul className="staff-security-records" aria-label="Your staff cards">
                    {cardList.rows.map((c) => {
                      const state = cardStatus(c);
                      return (
                        <li key={c.id}>
                          <div className="staff-security-record-heading">
                            <CreditCard aria-hidden="true" />
                            <h3>{c.label || 'Staff card'}</h3>
                            <span
                              className={`ops-badge ${state === 'active' ? 'is-delivered' : state === 'revoked' ? 'is-delayed' : 'is-pending'}`}
                            >
                              {statusLabel(state)}
                            </span>
                          </div>
                          <dl>
                            <div>
                              <dt>Card reference</dt>
                              <dd>{c.id.slice(0, 8).toUpperCase()}</dd>
                            </div>
                            <div>
                              <dt>Expires</dt>
                              <dd>{c.expiresAt ? date(c.expiresAt, true) : 'No expiry date'}</dd>
                            </div>
                            {c.lastUsedAt && (
                              <div>
                                <dt>Last used</dt>
                                <dd>{date(c.lastUsedAt)}</dd>
                              </div>
                            )}
                          </dl>
                          <div className="staff-security-card-actions">
                            {c.downloadable &&
                              state === 'active' &&
                              capabilities.data?.badgeEnabled && (
                                <button
                                  className="ops-button"
                                  type="button"
                                  disabled={!online || busy || badgeDownload.isPending}
                                  onClick={() => badgeDownload.mutate(c.id)}
                                >
                                  <Download aria-hidden="true" /> Download badge
                                </button>
                              )}
                            <button
                              className="ops-button"
                              disabled={state !== 'active' || cards.isError || !online || busy}
                              onClick={() => open({ kind: 'pin', card: c })}
                            >
                              <KeyRound aria-hidden="true" />
                              Change PIN
                              <span className="staff-security-sr-only"> for {c.label}</span>
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {cardList.total > 12 && (
                  <nav aria-label="Staff card list pages">{cardList.pager}</nav>
                )}
              </>
            )}
          </Panel>
        </section>
        <section id="security-sessions" className="staff-security-section">
          <Panel
            title="Active sessions"
            description="Review sign-in times and end access everywhere if you don’t recognise a session."
          >
            <QueryNotice query={sessions} label="Sessions" />
            {sessions.data && (
              <>
                {!sessionList.total ? (
                  <p className="ops-empty">No active refresh sessions were returned.</p>
                ) : (
                  <ul className="staff-security-records" aria-label="Active sign-in sessions">
                    {sessionList.rows.map((s) => (
                      <li key={s.id}>
                        <div className="staff-security-record-heading">
                          <Monitor aria-hidden="true" />
                          <h3>Session {s.familyId.slice(0, 8).toUpperCase()}</h3>
                        </div>
                        <dl>
                          <div>
                            <dt>Started</dt>
                            <dd>{date(s.createdAt)}</dd>
                          </div>
                          <div>
                            <dt>Expires</dt>
                            <dd>{date(s.expiresAt)}</dd>
                          </div>
                          <div>
                            <dt>MFA check</dt>
                            <dd>{s.mfaAt ? date(s.mfaAt) : 'No MFA timestamp'}</dd>
                          </div>
                        </dl>
                      </li>
                    ))}
                  </ul>
                )}
                {sessionList.total > 12 && (
                  <nav aria-label="Session list pages">{sessionList.pager}</nav>
                )}
              </>
            )}
            <div className="staff-security-session-footer">
              <p>End every session, including the one you are using now.</p>
              <button
                className="ops-button is-danger"
                disabled={!online || busy}
                onClick={() => open({ kind: 'sessions' })}
              >
                <LogOut aria-hidden="true" />
                Sign out all devices
              </button>
            </div>
          </Panel>
        </section>
      </div>
      <aside className="staff-security-assistance">
        <ShieldCheck aria-hidden="true" />
        <div>
          <h2>Need help with account access?</h2>
          <p>
            Your hotel administrator can help with a lost authenticator, recovery access or a
            replacement staff card. Security changes here apply to your own account.
          </p>
        </div>
      </aside>
      {editor && !leaving && (
        <SecurityDialog
          key={
            editor.kind +
            (editor.kind === 'pin'
              ? editor.card.id
              : editor.kind === 'remove-passkey'
                ? editor.passkey.id
                : '')
          }
          title={
            editor.kind === 'password'
              ? 'Change password'
              : editor.kind === 'pin'
                ? 'Change staff card PIN'
                : editor.kind === 'add-passkey'
                  ? 'Add a passkey'
                  : editor.kind === 'remove-passkey'
                    ? 'Remove passkey'
                    : 'Sign out all devices'
          }
          busy={busy}
          compact={['sessions', 'remove-passkey'].includes(editor.kind)}
          close={() => {
            setEditor(null);
            action.reset();
          }}
        >
          {editor.kind === 'password' || editor.kind === 'pin' || editor.kind === 'add-passkey' ? (
            <SecurityForm
              editor={editor}
              busy={busy}
              online={online}
              error={action.error?.message}
              run={run}
              capabilityEnabled={
                capabilities.data?.passkeyEnabled === true && !capabilities.isError
              }
              cardAvailable={
                editor.kind !== 'pin' ||
                (!cards.isError &&
                  (cards.data ?? []).some(
                    (c) => c.id === editor.card.id && cardStatus(c) === 'active',
                  ))
              }
            />
          ) : (
            <div className="staff-security-confirm">
              <span className="staff-security-confirm-icon">
                {editor.kind === 'sessions' ? (
                  <LogOut aria-hidden="true" />
                ) : (
                  <Fingerprint aria-hidden="true" />
                )}
              </span>
              <p>
                {editor.kind === 'sessions'
                  ? 'Sign out every device, including this one? You will return to staff sign-in.'
                  : `Remove “${editor.passkey.name}” from your account? Make sure another sign-in method is available before removing it.`}
              </p>
              {action.error && (
                <p className="ops-feedback is-error" role="alert">
                  {action.error.message}
                </p>
              )}
              <div className="ops-actions">
                <button
                  className="ops-button"
                  disabled={busy}
                  onClick={() => {
                    setEditor(null);
                    action.reset();
                  }}
                >
                  Cancel
                </button>
                <button
                  className="ops-button is-danger"
                  disabled={
                    busy || !online || (editor.kind === 'remove-passkey' && passkeys.isError)
                  }
                  onClick={() =>
                    void run(
                      editor.kind === 'sessions'
                        ? { kind: 'sessions' }
                        : { kind: 'remove-passkey', id: editor.passkey.id },
                    )
                  }
                >
                  {busy
                    ? 'Updating…'
                    : editor.kind === 'sessions'
                      ? 'Confirm sign out'
                      : 'Confirm remove passkey'}
                </button>
              </div>
            </div>
          )}
        </SecurityDialog>
      )}
    </main>
  );
}

function SecretField({
  label,
  name,
  pin = false,
  confirm = false,
  help,
}: {
  label: string;
  name: string;
  pin?: boolean;
  confirm?: boolean;
  help?: string;
}) {
  const [show, setShow] = useState(false),
    id = useId();
  return (
    <label className="staff-security-secret">
      <span>{label}</span>
      <div>
        <input
          aria-label={label}
          name={name}
          type={show ? 'text' : 'password'}
          autoComplete={
            pin
              ? confirm
                ? 'new-password'
                : 'off'
              : name === 'currentPassword'
                ? 'current-password'
                : 'new-password'
          }
          inputMode={pin ? 'numeric' : undefined}
          minLength={pin ? 6 : undefined}
          maxLength={pin ? 6 : 256}
          pattern={pin ? '[0-9]{6}' : undefined}
          required
          aria-describedby={help ? id : undefined}
        />
        <button
          type="button"
          className="ops-button"
          aria-label={`${show ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
          aria-pressed={show}
          onClick={() => setShow((v) => !v)}
        >
          {show ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </button>
      </div>
      {help && <small id={id}>{help}</small>}
    </label>
  );
}
function SecurityForm({
  editor,
  busy,
  online,
  error,
  run,
  capabilityEnabled,
  cardAvailable,
}: {
  editor: Extract<Editor, { kind: 'password' | 'pin' | 'add-passkey' }>;
  busy: boolean;
  online: boolean;
  error?: string;
  run: (input: Action) => Promise<void>;
  capabilityEnabled: boolean;
  cardAvailable: boolean;
}) {
  const [validation, setValidation] = useState(''),
    alert = useRef<HTMLParagraphElement>(null);
  const problem = validation || error;
  useEffect(() => {
    if (problem) alert.current?.focus();
  }, [problem]);
  return (
    <form
      className="staff-security-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !online) return;
        setValidation('');
        const f = new FormData(event.currentTarget);
        if (editor.kind === 'password') {
          const result = ChangeStaffPasswordSchema.safeParse({
            currentPassword: f.get('currentPassword'),
            newPassword: f.get('newPassword'),
          });
          if (!result.success) {
            setValidation(
              'Enter your current password and a different new password of 12–256 characters.',
            );
            return;
          }
          if (result.data.newPassword !== f.get('confirmPassword')) {
            setValidation('The new passwords must match.');
            return;
          }
          void run({ kind: 'password', ...result.data });
        } else if (editor.kind === 'pin') {
          if (!cardAvailable || cardStatus(editor.card) !== 'active') {
            setValidation(
              'This staff card is no longer active. Refresh your cards before changing its PIN.',
            );
            return;
          }
          const result = ChangeOwnBadgePinSchema.safeParse({
            currentPin: f.get('currentPin'),
            newPin: f.get('newPin'),
          });
          if (!result.success) {
            setValidation('Enter a six-digit current PIN and a six-digit new PIN.');
            return;
          }
          if (result.data.newPin !== f.get('confirmPin')) {
            setValidation('The new PINs must match.');
            return;
          }
          void run({ kind: 'pin', id: editor.card.id, ...result.data });
        } else {
          const name = String(f.get('name') ?? '').trim();
          if (!name || name.length > 80) {
            setValidation('Enter a passkey name of 1–80 characters.');
            return;
          }
          if (!capabilityEnabled) {
            setValidation('Passkey setup is unavailable. Refresh your sign-in options and retry.');
            return;
          }
          void run({ kind: 'add-passkey', name });
        }
      }}
    >
      {editor.kind === 'password' ? (
        <>
          <p className="staff-security-dialog-copy">
            Changing your password signs out all devices. Sign in again with your new password.
          </p>
          <SecretField label="Current password" name="currentPassword" />
          <SecretField
            label="New password"
            name="newPassword"
            help="Use 12–256 characters and a password different from your current one."
          />
          <SecretField label="Confirm new password" name="confirmPassword" confirm />
        </>
      ) : editor.kind === 'pin' ? (
        <>
          <p className="staff-security-dialog-copy">
            Change the PIN for <strong>{editor.card.label}</strong> ·{' '}
            {editor.card.id.slice(0, 8).toUpperCase()}. Saving signs out all devices, including this
            one.
          </p>
          <SecretField label="Current PIN" name="currentPin" pin />
          <SecretField
            label="New PIN"
            name="newPin"
            pin
            confirm
            help="Use exactly six digits. Leading zeros are kept."
          />
          <SecretField label="Confirm new PIN" name="confirmPin" pin confirm />
        </>
      ) : (
        <>
          <p className="staff-security-dialog-copy">
            Use your device’s fingerprint, face, PIN or a hardware security key. Give this passkey a
            name you will recognise.
          </p>
          <label>
            Passkey name
            <input
              name="name"
              maxLength={80}
              autoComplete="off"
              placeholder="For example, my work phone"
              required
            />
          </label>
          <p className="staff-security-help">
            Your browser will guide you through setup. Your biometric data stays with your device.
          </p>
        </>
      )}
      {!online && (
        <p className="ops-feedback is-warning" role="status">
          You are offline. Your entries are kept; reconnect before continuing.
        </p>
      )}
      {problem && (
        <p className="ops-feedback is-error" role="alert" tabIndex={-1} ref={alert}>
          {problem}
        </p>
      )}
      <div className="staff-security-form-footer">
        <button
          className="ops-button is-primary"
          type="submit"
          disabled={
            busy ||
            !online ||
            (editor.kind === 'pin' && !cardAvailable) ||
            (editor.kind === 'add-passkey' && !capabilityEnabled)
          }
        >
          {busy
            ? editor.kind === 'add-passkey'
              ? 'Follow your browser’s passkey prompt…'
              : 'Updating security…'
            : editor.kind === 'password'
              ? 'Change password and sign out'
              : editor.kind === 'pin'
                ? 'Change PIN and sign out'
                : 'Continue with this device'}
        </button>
      </div>
    </form>
  );
}
function SecurityDialog({
  title,
  busy,
  close,
  children,
  compact,
}: {
  title: string;
  busy: boolean;
  close: () => void;
  children: ReactNode;
  compact: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId(),
    opener = useRef<HTMLElement | null>(null),
    [dirty, setDirty] = useState(false),
    [discard, setDiscard] = useState(false);
  useEffect(() => {
    opener.current = document.activeElement as HTMLElement;
    ref.current?.showModal();
    return () => {
      ref.current?.close();
      const target = opener.current;
      if (target?.isConnected) requestAnimationFrame(() => target.focus());
    };
  }, []);
  useBlocker({
    shouldBlockFn: () =>
      busy || (dirty && !window.confirm('Discard your unsaved security changes?')),
    enableBeforeUnload: busy || dirty,
  });
  function dismiss() {
    if (busy) return;
    if (dirty) setDiscard(true);
    else close();
  }
  return (
    <dialog
      ref={ref}
      className={`ops-dialog staff-security-dialog${compact ? ' is-confirmation' : ''}`}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <header>
        <div>
          <span className="staff-eyebrow">Account Security</span>
          <h2 id={id}>{title}</h2>
        </div>
        <button
          type="button"
          className="ops-button"
          aria-label="Close panel"
          disabled={busy}
          onClick={dismiss}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      {discard && (
        <div className="ops-feedback is-warning" role="alert">
          <p>Discard your unsaved security changes?</p>
          <div className="ops-actions">
            <button className="ops-button is-danger" onClick={close}>
              Discard changes
            </button>
            <button className="ops-button" onClick={() => setDiscard(false)}>
              Keep editing
            </button>
          </div>
        </div>
      )}
      <fieldset
        className="ops-fields"
        disabled={busy || discard}
        onChangeCapture={(event) => {
          if ((event.target as HTMLElement).closest('form')) setDirty(true);
        }}
      >
        <legend className="staff-security-sr-only">{title}</legend>
        {children}
      </fieldset>
    </dialog>
  );
}
