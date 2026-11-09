import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { KeyRound, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';
import type { AuthDesignFrameProps } from './auth-design-frame.js';
import { StaffLocaleSelect } from '../lib/i18n.js';

type Props = Pick<
  AuthDesignFrameProps,
  | 'hotelName'
  | 'title'
  | 'description'
  | 'kicker'
  | 'stage'
  | 'method'
  | 'preview'
  | 'contentOwnsHeading'
  | 'children'
>;

/** A decorative courtyard, kept separate from the real account controls. */
function Courtyard() {
  return (
    <svg className="sand-courtyard" viewBox="0 -12 520 342" fill="none" aria-hidden="true">
      <path d="M16 314h488" stroke="#b4a08b" />
      <path d="M104 314V148a156 156 0 0 1 312 0v166" fill="#d2bba1" />
      <path d="M127 314V148a133 133 0 0 1 266 0v166" fill="#e9d9c4" />
      <path d="M157 314V152a103 103 0 0 1 206 0v162" fill="#f5ebdb" />
      <path d="M178 314V153a82 82 0 0 1 164 0v161" fill="#c1c5ab" />
      <path d="M260 73v241M178 207h164" stroke="#99a080" />
      <path d="M178 275h164v39H178z" fill="#aeb793" />
      <circle cx="282" cy="135" r="27" fill="#f9f1dd" />
      <path d="m158 314 35-29h135l34 29" fill="#e0ccb1" />
      <path d="m193 285 22-18h89l24 18" fill="#ebdbc4" />
      <path d="M67 269h56l-8 45H75z" fill="#ae765b" />
      <path d="M95 273V162m0 59-24-29m24 47 29-36" stroke="#697757" strokeWidth="3" />
      <path
        d="M95 197c-27-4-35-23-31-38 24 3 33 17 31 38ZM95 220c26-4 39-23 35-39-25 2-37 17-35 39ZM95 178c-18-14-17-34-7-45 18 13 21 30 7 45Z"
        fill="#778360"
      />
      <path d="M427 313v-60m-18 0h36" stroke="#9e8c75" strokeWidth="3" />
      <path d="M403 249h49v9h-49z" fill="#c0a98b" />
      <path d="M422 249v-23h12v23" fill="#eeecdc" />
      <path d="M428 226v-12m0 6 9-8m-9 5-7-9" stroke="#778360" strokeWidth="2" />
    </svg>
  );
}

export function SandAuthFrame({
  hotelName,
  title,
  description,
  kicker,
  stage = 'signin',
  method,
  preview,
  contentOwnsHeading,
  children,
}: Props) {
  const security = stage === 'verify' || stage === 'enroll';
  const recovery = stage === 'recovery';
  const Mark = recovery ? KeyRound : security ? ShieldCheck : UserRound;
  const label = method === 'badge' && stage === 'signin' ? 'Staff access / Badge & PIN' : kicker;
  return (
    <main
      className="staff-auth-design sand-auth"
      data-auth-theme="hospitality_sand"
      data-design="hospitality"
      data-screen={stage}
    >
      <header className="sand-header">
        <div className="sand-brand">
          <HotelLogo hotelName={hotelName} surface="light" />
          <div>
            <strong>{hotelName}</strong>
            <span>HotelQR · Staff portal</span>
          </div>
        </div>
        <StaffLocaleSelect />
      </header>
      <div className="sand-layout">
        <section className="sand-access" aria-label="Staff account access">
          <div className="hq-content sand-card">
            {preview && (
              <p className="hq-preview-notice" role="status">
                Hospitality Sand preview · <a href="/login">Use active theme</a>
              </p>
            )}
            {!contentOwnsHeading && (
              <header className="sand-card__heading">
                <span className="sand-card__kicker">
                  <Mark aria-hidden="true" />
                  <span className="hq-kicker">{label}</span>
                </span>
                <h1>{title}</h1>
                <p className="hq-intro">{description}</p>
              </header>
            )}
            {children}
            <p className="sand-card__security">
              <LockKeyhole aria-hidden="true" />
              Private access for your hotel team
            </p>
          </div>
        </section>
        <aside className="sand-story" aria-label="Welcome to your hotel workspace">
          <div className="sand-story__copy">
            <span className="sand-eyebrow">The care behind every stay</span>
            <h2>
              {recovery ? (
                <>
                  A way back.
                  <br />
                  <em>Kept with care.</em>
                </>
              ) : security ? (
                <>
                  A moment of care.
                  <br />
                  <em>A safer workspace.</em>
                </>
              ) : (
                <>
                  A warm welcome.
                  <br />
                  <em>A thoughtful start.</em>
                </>
              )}
            </h2>
            <p>
              {recovery
                ? 'Save your recovery codes somewhere private, so you can reach your workspace when your authenticator is unavailable.'
                : security
                  ? 'Confirm your identity, then continue to the tools and people that make your working day.'
                  : 'Behind every thoughtful guest experience is a connected team. Your hotel workspace starts here.'}
            </p>
          </div>
          <Courtyard />
          <div className="sand-story__note">
            <ShieldCheck aria-hidden="true" />
            <span>
              {recovery ? 'Each recovery code works once.' : 'Your account. Your role. Your hotel.'}
            </span>
          </div>
        </aside>
      </div>
      <footer className="sand-footer">
        <span>HotelQR · Staff workspace</span>
        <span>Using a shared device? Sign out when you’re done.</span>
      </footer>
    </main>
  );
}
