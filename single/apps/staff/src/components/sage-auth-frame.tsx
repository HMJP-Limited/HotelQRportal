import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { Fingerprint, IdCard, Leaf, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import type { AuthDesignFrameProps, AuthMethod } from './auth-design-frame.js';
import { StaffLocaleSelect } from '../lib/i18n.js';

type Props = Omit<AuthDesignFrameProps, 'theme'>;
function CourtyardPlan() {
  return (
    <svg className="sage-courtyard" viewBox="0 0 420 280" fill="none" aria-hidden="true">
      <ellipse cx="210" cy="147" rx="160" ry="115" fill="#c5d4b9" />
      <ellipse cx="210" cy="147" rx="127" ry="90" fill="#eaf0df" />
      <ellipse cx="210" cy="147" rx="97" ry="65" fill="#b6c9a5" />
      <path
        d="M35 251c56-4 68-30 93-65 25-36 68-23 90-50 31-37 67-51 157-67"
        stroke="#f5f5e9"
        strokeWidth="24"
        strokeLinecap="round"
      />
      <path
        d="M36 252c56-4 68-30 93-65 25-36 68-23 90-50 31-37 67-51 157-67"
        stroke="#d3dac2"
        strokeWidth="1"
        strokeDasharray="3 8"
      />
      <ellipse cx="216" cy="153" rx="36" ry="25" fill="#dce8d8" stroke="#779976" />
      <ellipse cx="216" cy="153" rx="24" ry="15" fill="#a9c4b3" />
      <path
        d="M206 151c6-6 15-6 22-1m-24 8c8-5 18-4 25 1"
        stroke="#eaf2e5"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <g fill="#6c8b60">
        <ellipse cx="105" cy="87" rx="15" ry="27" transform="rotate(-33 105 87)" />
        <ellipse cx="131" cy="75" rx="14" ry="26" transform="rotate(26 131 75)" />
        <ellipse cx="304" cy="216" rx="15" ry="27" transform="rotate(36 304 216)" />
        <ellipse cx="329" cy="197" rx="12" ry="24" transform="rotate(-20 329 197)" />
      </g>
      <g fill="#8ba277">
        <ellipse cx="90" cy="117" rx="12" ry="22" transform="rotate(-57 90 117)" />
        <ellipse cx="150" cy="93" rx="11" ry="21" transform="rotate(48 150 93)" />
        <ellipse cx="282" cy="220" rx="11" ry="20" transform="rotate(-25 282 220)" />
        <ellipse cx="339" cy="222" rx="10" ry="20" transform="rotate(50 339 222)" />
      </g>
      <path
        d="m106 123 11-29m16 17 1-22m167 130 9-26m10 30 9-17"
        stroke="#486b49"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="m73 194 17 8m-11-17 17 8m233-74 17 8m-11-17 17 8"
        stroke="#9ba584"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <circle cx="286" cy="70" r="6" fill="#f5f0d8" />
      <circle cx="158" cy="224" r="5" fill="#f5f0d8" />
    </svg>
  );
}

export function SageAuthFrame({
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
  const Mark = security ? ShieldCheck : Leaf;
  const switchMethod = (next: AuthMethod) => {
    if (next !== method) onMethod?.(next);
  };
  return (
    <main
      className="staff-auth-design sage-auth"
      data-auth-theme="sage_courtyard"
      data-design="courtyard"
      data-screen={stage}
      data-method={method}
    >
      <header className="sage-header">
        <div className="sage-brand">
          <HotelLogo hotelName={hotelName} surface="light" />
          <div>
            <strong>{hotelName}</strong>
            <span>HotelQR · Staff portal</span>
          </div>
        </div>
        <StaffLocaleSelect />
      </header>
      <div className="sage-layout">
        <section className="sage-access" aria-label="Staff account access">
          <div className="hq-content sage-card">
            {preview && (
              <p className="hq-preview-notice" role="status">
                Sage Courtyard preview · <a href="/login">Use active theme</a>
              </p>
            )}
            {!contentOwnsHeading && (
              <header className="sage-card__heading">
                <span className="sage-card__kicker">
                  <Mark aria-hidden="true" />
                  <span className="hq-kicker">
                    {stage === 'signin' && method === 'badge'
                      ? 'Staff access / Badge & PIN'
                      : kicker}
                  </span>
                </span>
                <h1>{title}</h1>
                <p className="hq-intro">{description}</p>
              </header>
            )}
            {stage === 'signin' && onMethod && (badgeEnabled || passkeyEnabled) && (
              <nav className="sage-methods" aria-label="Sign-in method">
                <button
                  type="button"
                  aria-label="Email & password"
                  disabled={busy}
                  aria-pressed={method === 'password'}
                  onClick={() => switchMethod('password')}
                >
                  <Mail aria-hidden="true" />
                  <span>Email</span>
                </button>
                {badgeEnabled && (
                  <button
                    type="button"
                    aria-label="Staff badge"
                    disabled={busy}
                    aria-pressed={method === 'badge'}
                    onClick={() => switchMethod('badge')}
                  >
                    <IdCard aria-hidden="true" />
                    <span>Staff badge</span>
                  </button>
                )}
                {passkeyEnabled && (
                  <button
                    type="button"
                    aria-label="Continue with passkey"
                    disabled={busy}
                    onClick={onPasskey}
                  >
                    <Fingerprint aria-hidden="true" />
                    <span>Passkey</span>
                  </button>
                )}
              </nav>
            )}
            {children}
            <p className="sage-card__security">
              <LockKeyhole aria-hidden="true" />
              Private access for your hotel team
            </p>
          </div>
        </section>
        <aside className="sage-story" aria-label="Welcome to your hotel workspace">
          <div className="sage-story__copy">
            <span className="sage-eyebrow">A little space to begin</span>
            <h2>
              {recovery ? (
                <>
                  A way back.
                  <br />
                  <em>Kept with care.</em>
                </>
              ) : security ? (
                <>
                  A moment to verify.
                  <br />
                  <em>Then, back to your day.</em>
                </>
              ) : (
                <>
                  A calmer start.
                  <br />
                  <em>A clearer day.</em>
                </>
              )}
            </h2>
            <p>
              {recovery
                ? 'Keep your recovery codes somewhere private, so your workspace stays within reach when your authenticator is unavailable.'
                : security
                  ? 'Confirm your identity before continuing to the workspace assigned to your role.'
                  : 'A clear start for the team behind every stay. Sign in to the tools assigned to your role.'}
            </p>
          </div>
          <CourtyardPlan />
          <p className="sage-story__note">
            <Leaf aria-hidden="true" />
            Your hotel. Your team. Your workspace.
          </p>
        </aside>
      </div>
      <footer className="sage-footer">
        <span>HotelQR · Staff workspace</span>
        <span>Using a shared device? Sign out when you’re done.</span>
      </footer>
    </main>
  );
}
