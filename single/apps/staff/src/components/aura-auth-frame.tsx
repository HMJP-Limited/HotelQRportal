import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { Fingerprint, Grid2X2, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';
import type { AuthDesignFrameProps } from './auth-design-frame.js';
import { StaffLocaleSelect } from '../lib/i18n.js';

type Props = Pick<
  AuthDesignFrameProps,
  | 'hotelName'
  | 'title'
  | 'description'
  | 'kicker'
  | 'stage'
  | 'preview'
  | 'contentOwnsHeading'
  | 'children'
>;
const steps = [
  { label: 'Your account', icon: UserRound },
  { label: 'Your security', icon: ShieldCheck },
  { label: 'Your workspace', icon: Grid2X2 },
];

export function AuraAuthFrame({
  hotelName,
  title,
  description,
  kicker,
  stage = 'signin',
  preview,
  contentOwnsHeading,
  children,
}: Props) {
  const security = stage === 'verify' || stage === 'enroll';
  const recovery = stage === 'recovery';
  const progress = stage === 'signin' || security || recovery;
  const currentStep = recovery ? 2 : security ? 1 : 0;
  return (
    <main
      className="staff-auth-design aura-auth"
      data-auth-theme="aura"
      data-design="aura"
      data-screen={stage}
    >
      <header className="aura-header">
        <div className="aura-brand">
          <HotelLogo hotelName={hotelName} surface="light" />
          <div>
            <strong>{hotelName}</strong>
            <span>Staff portal</span>
          </div>
        </div>
        <StaffLocaleSelect />
      </header>
      <div className="aura-layout">
        <aside className="aura-story" aria-label="Welcome to your staff workspace">
          <div className="aura-story__copy">
            <span className="aura-presence">
              <span aria-hidden="true" />A little clarity for your working day
            </span>
            <h2>
              {recovery ? (
                <>
                  Keep a spare
                  <br />
                  <span>way back in.</span>
                </>
              ) : security ? (
                <>
                  A moment for
                  <br />
                  <span>peace of mind.</span>
                </>
              ) : (
                <>
                  Good service
                  <br />
                  <span>starts with you.</span>
                </>
              )}
            </h2>
            <p>
              {recovery
                ? 'Save your recovery codes somewhere private, so you can get back to work if your authenticator is unavailable.'
                : security
                  ? 'Protect your staff account with a second factor. Your workspace is just one secure step away.'
                  : 'One place to begin your shift. Sign in to the tools and workspaces assigned to your role.'}
            </p>
            <div className="aura-emblem" aria-hidden="true">
              <span className="aura-emblem__ring" />
              <span className="aura-emblem__ring" />
              <span className="aura-emblem__tile">
                <Fingerprint />
              </span>
              <span className="aura-emblem__caption">
                <ShieldCheck />A space for your best work
              </span>
            </div>
            {progress && (
              <ol className="aura-progress" aria-label="Sign-in progress">
                {steps.map(({ label, icon: Icon }, index) => (
                  <li key={label} aria-current={index === currentStep ? 'step' : undefined}>
                    <span>
                      <Icon aria-hidden="true" />
                    </span>
                    {label}
                  </li>
                ))}
              </ol>
            )}
          </div>
          <p className="aura-story__note">
            <LockKeyhole aria-hidden="true" />
            Private access. A workspace for your role.
          </p>
        </aside>
        <section className="aura-access" aria-label="Staff account access">
          <div className="hq-content aura-card">
            {preview && (
              <p className="hq-preview-notice" role="status">
                Aura preview · <a href="/login">Use active theme</a>
              </p>
            )}
            {!contentOwnsHeading && (
              <header className="aura-card__heading">
                <span className="hq-kicker">{kicker}</span>
                <h1>{title}</h1>
                <p className="hq-intro">{description}</p>
              </header>
            )}
            {children}
            <p className="aura-card__security">
              <ShieldCheck aria-hidden="true" />
              Secure access for your hotel team
            </p>
          </div>
        </section>
      </div>
      <footer className="aura-footer">
        <span>HotelQR · Staff workspace</span>
        <span>Using a shared device? Sign out when you’re done.</span>
      </footer>
    </main>
  );
}
