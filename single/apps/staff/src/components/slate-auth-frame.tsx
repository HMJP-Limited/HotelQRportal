import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { KeyRound, LayoutDashboard, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';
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
const journey = [
  { title: 'Your account', description: 'Sign in with your staff identity.', icon: UserRound },
  { title: 'Your security', description: 'Verify your identity when required.', icon: ShieldCheck },
  {
    title: 'Your workspace',
    description: 'Open the tools assigned to your role.',
    icon: LayoutDashboard,
  },
];
export function SlateAuthFrame({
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
  const guided = stage === 'signin' || security;
  const label = method === 'badge' && stage === 'signin' ? 'Staff access / Badge & PIN' : kicker;
  const Mark = recovery ? KeyRound : security ? ShieldCheck : UserRound;
  return (
    <main
      className="staff-auth-design slate-auth"
      data-auth-theme="slate_access"
      data-design="slate"
      data-screen={stage}
    >
      <header className="slate-header">
        <div className="slate-header__identity">
          <div className="slate-brand">
            <HotelLogo hotelName={hotelName} surface="light" />
            <div>
              <strong>{hotelName}</strong>
              <span>HotelQR · Staff portal</span>
            </div>
          </div>
        </div>
        <div className="slate-header__tools">
          <span>Staff account access</span>
          <StaffLocaleSelect />
        </div>
      </header>
      <div className="slate-layout">
        <aside className="slate-story" aria-label="Your path to the staff workspace">
          <div className="slate-story__content">
            <span className="slate-eyebrow">Private hotel access</span>
            <h2>
              {recovery ? (
                <>
                  Keep a way back.
                  <br />
                  <span>Keep it private.</span>
                </>
              ) : security ? (
                <>
                  A secure step.
                  <br />
                  <span>Then you’re in.</span>
                </>
              ) : (
                <>
                  One account.
                  <br />
                  <span>A clear way in.</span>
                </>
              )}
            </h2>
            <p>
              {recovery
                ? 'Your recovery codes are another way to reach your workspace if your authenticator is unavailable.'
                : security
                  ? 'Confirm your identity before continuing to the workspace assigned to you.'
                  : 'Start your shift with the hotel tools assigned to your role, all through one staff account.'}
            </p>
            {guided && (
              <ol className="slate-journey" aria-label="Staff access steps">
                {journey.map(({ title, description, icon: Icon }, index) => (
                  <li key={title} aria-current={(security ? 1 : 0) === index ? 'step' : undefined}>
                    <span className="slate-journey__icon">
                      <Icon aria-hidden="true" />
                    </span>
                    <div>
                      <strong>{title}</strong>
                      <p>{description}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {recovery && (
              <div className="slate-recovery-note">
                <KeyRound aria-hidden="true" />
                <p>Each code works once. Save them somewhere private before continuing.</p>
              </div>
            )}
            <div className="slate-story__note">
              <span aria-hidden="true" />
              <span>Your hotel. Your role. Your workspace.</span>
            </div>
          </div>
        </aside>
        <section className="slate-access" aria-label="Staff account access">
          <div className="hq-content slate-card">
            {preview && (
              <p className="hq-preview-notice" role="status">
                Slate Access preview · <a href="/login">Use active theme</a>
              </p>
            )}
            {!contentOwnsHeading && (
              <header className="slate-card__heading">
                <span className="slate-card__kicker">
                  <Mark aria-hidden="true" />
                  <span className="hq-kicker">{label}</span>
                </span>
                <h1>{title}</h1>
                <p className="hq-intro">{description}</p>
              </header>
            )}
            {children}
            <p className="slate-card__security">
              <LockKeyhole aria-hidden="true" />
              Private access for your hotel team
            </p>
          </div>
        </section>
      </div>
      <footer className="slate-footer">
        <span className="slate-footer__identity">
          <ShieldCheck aria-hidden="true" />
          HotelQR · Staff access
        </span>
        <span className="slate-footer__help">
          Using a shared device? Sign out when you’re done.
        </span>
      </footer>
    </main>
  );
}
