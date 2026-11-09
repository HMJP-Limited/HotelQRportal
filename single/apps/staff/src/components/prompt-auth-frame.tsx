import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { Check, KeyRound, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import type { AuthDesignFrameProps } from './auth-design-frame.js';
import { StaffLocaleSelect } from '../lib/i18n.js';

type Props = Pick<
  AuthDesignFrameProps,
  | 'hotelName'
  | 'title'
  | 'description'
  | 'kicker'
  | 'stage'
  | 'step'
  | 'method'
  | 'preview'
  | 'contentOwnsHeading'
  | 'children'
>;
const steps = [
  { label: 'Work email', icon: Mail },
  { label: 'Password', icon: KeyRound },
  { label: 'Verification', icon: ShieldCheck },
];
export function PromptAuthFrame({
  hotelName,
  title,
  description,
  kicker,
  stage = 'signin',
  step,
  method,
  preview,
  contentOwnsHeading,
  children,
}: Props) {
  const security = stage === 'verify' || stage === 'enroll';
  const recovery = stage === 'recovery';
  const guided = method !== 'badge' && (stage === 'signin' || security);
  const current = security ? 2 : step === 'password' ? 1 : 0;
  const label =
    method === 'badge' && stage === 'signin'
      ? 'Staff access / Badge & PIN'
      : method === 'badge' && security
        ? 'Account security / Verify'
        : guided
          ? `${String(current + 1).padStart(2, '0')} / ${steps[current]!.label}`
          : kicker;
  return (
    <main
      className="staff-auth-design prompt-auth"
      data-auth-theme="prompt"
      data-design="prompt"
      data-screen={stage}
      data-step={step}
    >
      <header className="prompt-header">
        <div className="prompt-brand">
          <HotelLogo hotelName={hotelName} surface="light" />
          <div>
            <strong>{hotelName}</strong>
            <span>Staff portal</span>
          </div>
        </div>
        <StaffLocaleSelect />
      </header>
      <div className="prompt-layout">
        <aside className="prompt-story" aria-label="A clear path to your workspace">
          <span className="prompt-eyebrow">A clear path to your workspace</span>
          <h2>
            {recovery ? (
              <>
                A way back.
                <br />
                <em>When you need it.</em>
              </>
            ) : security ? (
              <>
                Your security.
                <br />
                <em>A moment to verify.</em>
              </>
            ) : (
              <>
                Your account.
                <br />
                <em>One step at a time.</em>
              </>
            )}
          </h2>
          <p>
            {recovery
              ? 'Keep your recovery codes somewhere private. Each one can help you sign in if your authenticator is unavailable.'
              : security
                ? 'Use your authenticator to confirm it’s you, then continue to your hotel workspace.'
                : 'Start with your work email. We’ll guide you through your password and any verification your account requires.'}
          </p>
          <div className="prompt-note">
            <span aria-hidden="true">“</span>
            <p>
              {recovery
                ? 'Keep a copy you can reach, even when your phone is unavailable.'
                : security
                  ? stage === 'enroll'
                    ? 'Scan the QR code with your authenticator, then enter the code it generates.'
                    : 'Use the current authenticator code for this account, or an unused recovery code.'
                  : 'One question at a time, with a clear next step.'}
            </p>
          </div>
          <div className="prompt-story__footer">
            <ShieldCheck aria-hidden="true" />
            <span>
              Private account access
              <br />
              <strong>A workspace for your role.</strong>
            </span>
          </div>
        </aside>
        <section className="prompt-access" aria-label="Staff account access">
          <div className="hq-content prompt-card">
            {preview && (
              <p className="hq-preview-notice" role="status">
                Prompt preview · <a href="/login">Use active theme</a>
              </p>
            )}
            {guided && (
              <ol className="prompt-progress" aria-label="Sign-in progress">
                {steps.map(({ label, icon: Icon }, index) => (
                  <li
                    key={label}
                    aria-current={current === index ? 'step' : undefined}
                    data-complete={index < current}
                  >
                    <span>
                      {index < current ? <Check aria-hidden="true" /> : <Icon aria-hidden="true" />}
                      {label}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {!contentOwnsHeading && (
              <header className="prompt-card__heading">
                <span className="hq-kicker">{label}</span>
                <h1>{title}</h1>
                <p className="hq-intro">{description}</p>
              </header>
            )}
            {children}
            <p className="prompt-card__security">
              <LockKeyhole aria-hidden="true" />
              Private access for your hotel team
            </p>
          </div>
        </section>
      </div>
      <footer className="prompt-footer">
        <span>HotelQR · Staff workspace</span>
        <span>Need access? Ask your hotel super admin.</span>
      </footer>
    </main>
  );
}
