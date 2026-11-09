import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { Fingerprint, IdCard, LockKeyhole, Mail, Monitor, ShieldCheck } from 'lucide-react';
import type { AuthDesignFrameProps, AuthMethod } from './auth-design-frame.js';
import { StaffLocaleSelect } from '../lib/i18n.js';

type Props = Omit<AuthDesignFrameProps, 'theme'>;
export function ShiftAuthFrame({
  hotelName,
  title,
  description,
  kicker,
  stage = 'signin',
  method,
  badgeEnabled,
  passkeyEnabled,
  onMethod,
  onPasskey,
  busy,
  preview,
  contentOwnsHeading,
  children,
}: Props) {
  const security = stage === 'verify' || stage === 'enroll';
  const recovery = stage === 'recovery';
  const switchMethod = (next: AuthMethod) => {
    if (next !== method) onMethod?.(next);
  };
  return (
    <main
      className="staff-auth-design shift-auth"
      data-auth-theme="shift_desk"
      data-design="shift"
      data-screen={stage}
      data-method={method}
    >
      <header className="shift-header">
        <div className="shift-brand">
          <HotelLogo hotelName={hotelName} surface="light" />
          <div>
            <strong>{hotelName}</strong>
            <span>HotelQR · Staff portal</span>
          </div>
        </div>
        <div className="shift-header__tools">
          <span>
            <Monitor aria-hidden="true" />
            Shared terminal access
          </span>
          <StaffLocaleSelect />
        </div>
      </header>
      <div className="shift-layout">
        <aside className="shift-rail" aria-label="Shared terminal access">
          <div className="shift-rail__copy">
            <span className="shift-eyebrow">Made for the working day</span>
            <h2>
              {recovery ? (
                <>Keep a way back.</>
              ) : security ? (
                <>
                  One more step.
                  <br />
                  Then you’re in.
                </>
              ) : (
                <>
                  Your shift.
                  <br />
                  Your workspace.
                </>
              )}
            </h2>
            <p>
              {recovery
                ? 'Store your recovery codes somewhere private. Each one works once if your authenticator is unavailable.'
                : security
                  ? 'Confirm your identity before opening the workspace assigned to your role.'
                  : 'Choose your way in. Your staff account takes you to the tools assigned to your role.'}
            </p>
          </div>
          {stage === 'signin' && onMethod && (badgeEnabled || passkeyEnabled) && (
            <nav className="shift-methods" aria-label="Sign-in method">
              {badgeEnabled && (
                <button
                  type="button"
                  aria-label="Use staff badge and PIN"
                  aria-pressed={method === 'badge'}
                  disabled={busy}
                  onClick={() => switchMethod('badge')}
                >
                  <IdCard aria-hidden="true" />
                  <span>
                    Badge &amp; PIN<small>Scan or enter your badge</small>
                  </span>
                </button>
              )}
              <button
                type="button"
                aria-label="Use email and password"
                aria-pressed={method === 'password'}
                disabled={busy}
                onClick={() => switchMethod('password')}
              >
                <Mail aria-hidden="true" />
                <span>
                  Email &amp; password<small>Use your staff account</small>
                </span>
              </button>
              {passkeyEnabled && (
                <button
                  type="button"
                  aria-label="Continue with passkey"
                  disabled={busy}
                  onClick={onPasskey}
                >
                  <Fingerprint aria-hidden="true" />
                  <span>
                    Passkey<small>Face, fingerprint or device PIN</small>
                  </span>
                </button>
              )}
            </nav>
          )}
          <p className="shift-rail__note">
            <ShieldCheck aria-hidden="true" />
            <span>Your role determines the tools you see.</span>
          </p>
        </aside>
        <section className="shift-access" aria-label="Staff account access">
          <div className="hq-content shift-card">
            {preview && (
              <p className="hq-preview-notice" role="status">
                Shift Desk preview · <a href="/login">Use active theme</a>
              </p>
            )}
            {!contentOwnsHeading && (
              <header className="shift-card__heading">
                <span className="hq-kicker">
                  {stage === 'signin' && method === 'badge' ? 'Staff access / Badge & PIN' : kicker}
                </span>
                <h1>{title}</h1>
                <p className="hq-intro">{description}</p>
              </header>
            )}
            {children}
            <p className="shift-card__security">
              <LockKeyhole aria-hidden="true" />
              Private access for your hotel team
            </p>
          </div>
        </section>
      </div>
      <footer className="shift-footer">
        <span>HotelQR · Staff workspace</span>
        <span>Sign out before the next person uses this device.</span>
      </footer>
    </main>
  );
}
