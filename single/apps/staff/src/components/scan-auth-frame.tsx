import { HotelLogo } from '@hotelqr/auth-ui/brand';
import {
  Fingerprint,
  IdCard,
  Keyboard,
  LockKeyhole,
  Mail,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import type { AuthDesignFrameProps } from './auth-design-frame.js';
import { StaffLocaleSelect } from '../lib/i18n.js';

type Props = Omit<AuthDesignFrameProps, 'theme'>;
export function ScanAuthFrame({
  hotelName,
  title,
  description,
  kicker,
  stage = 'signin',
  preview,
  contentOwnsHeading,
  children,
  method,
  badgeEnabled,
  passkeyEnabled,
  onMethod,
  onPasskey,
  busy,
}: Props) {
  const security = stage === 'verify' || stage === 'enroll';
  const recovery = stage === 'recovery';
  const progress = stage === 'signin' || security || recovery;
  return (
    <main
      className="staff-auth-design scan-auth"
      data-auth-theme="scan"
      data-design="scan"
      data-screen={stage}
      data-method={method}
    >
      <header className="scan-header">
        <div className="scan-brand">
          <HotelLogo hotelName={hotelName} surface="light" />
          <div>
            <strong>{hotelName}</strong>
            <span>Staff portal</span>
          </div>
        </div>
        <div className="scan-header__tools">
          <span>
            <LockKeyhole aria-hidden="true" />
            Shared device access
          </span>
          <StaffLocaleSelect />
        </div>
      </header>
      <div className="scan-layout">
        <aside className="scan-story" aria-label="Shared terminal access">
          <div className="scan-story__copy">
            <span className="scan-eyebrow">Built for the working day</span>
            <h2>
              {recovery ? (
                <>
                  Keep your access.
                  <br />
                  <span>Keep it safe.</span>
                </>
              ) : security ? (
                <>
                  One more step.
                  <br />
                  <span>Make it yours.</span>
                </>
              ) : (
                <>
                  Your badge.
                  <br />
                  <span>Your workspace.</span>
                </>
              )}
            </h2>
            <p>
              {recovery
                ? 'Store your recovery codes in a private place. Each code gives you a way back if your authenticator is unavailable.'
                : security
                  ? 'Verify your identity before opening the workspace assigned to your role.'
                  : 'A straightforward way to begin your shift on a shared hotel terminal.'}
            </p>
            <div className="scan-badge-art" aria-hidden="true">
              <div className="scan-badge-art__outline" />
              <div className="scan-badge-art__card">
                <span className="scan-badge-art__clip" />
                <span className="scan-badge-art__label">HOTELQR · STAFF ACCESS</span>
                <div>
                  <UserRound />
                  <span>
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
                <footer>
                  <IdCard />
                  <span>PERSONAL BADGE</span>
                  <span>••••</span>
                </footer>
              </div>
            </div>
            {progress && (
              <ol className="scan-progress" aria-label="Access steps">
                {['Identify yourself', 'Verify your access', 'Open your workspace'].map(
                  (label, index) => (
                    <li
                      key={label}
                      aria-current={
                        (recovery ? 2 : security ? 1 : 0) === index ? 'step' : undefined
                      }
                    >
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      {label}
                    </li>
                  ),
                )}
              </ol>
            )}
          </div>
          <div className="scan-story__note">
            <Keyboard aria-hidden="true" />
            <div>
              <strong>Camera, scanner or keyboard</strong>
              <p>Choose the sign-in method that works on this device.</p>
            </div>
          </div>
        </aside>
        <section className="scan-access" aria-label="Staff account access">
          <div className="hq-content scan-card">
            {preview && (
              <p className="hq-preview-notice" role="status">
                Scan preview · <a href="/login">Use active theme</a>
              </p>
            )}
            {!contentOwnsHeading && (
              <header className="scan-card__heading">
                <span className="hq-kicker">{kicker}</span>
                <h1>{title}</h1>
                <p className="hq-intro">{description}</p>
              </header>
            )}
            {stage === 'signin' && onMethod && (badgeEnabled || passkeyEnabled) && (
              <nav className="scan-methods" aria-label="Sign-in method">
                {badgeEnabled && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={method === 'badge'}
                    onClick={() => onMethod('badge')}
                  >
                    <IdCard aria-hidden="true" />
                    <span>Badge &amp; PIN</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={method === 'password'}
                  onClick={() => onMethod('password')}
                >
                  <Mail aria-hidden="true" />
                  <span>Email &amp; password</span>
                </button>
                {passkeyEnabled && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label="Continue with passkey"
                    onClick={onPasskey}
                  >
                    <Fingerprint aria-hidden="true" />
                    <span>Passkey</span>
                  </button>
                )}
              </nav>
            )}
            {children}
            <p className="scan-card__security">
              <ShieldCheck aria-hidden="true" />
              Access follows your assigned role.
            </p>
          </div>
        </section>
      </div>
      <footer className="scan-footer">
        <span>HotelQR · Staff workspace</span>
        <span>Sign out before the next person uses this device.</span>
      </footer>
    </main>
  );
}
