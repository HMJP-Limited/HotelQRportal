import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { Check, LockKeyhole } from 'lucide-react';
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
const steps = ['Work email', 'Password', 'Verification'];

export function QuietAuthFrame({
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
  const guided = method === 'password' && (stage === 'signin' || security);
  const current = security ? 2 : step === 'password' ? 1 : 0;
  const label =
    method === 'badge' && stage === 'signin'
      ? 'Staff access / Badge & PIN'
      : guided
        ? security
          ? 'Account security'
          : 'Staff sign in'
        : kicker;
  return (
    <main
      className="staff-auth-design quiet-auth"
      data-auth-theme="quiet_focus"
      data-design="quiet"
      data-screen={stage}
      data-step={step}
    >
      <header className="quiet-header">
        <div className="quiet-brand">
          <HotelLogo hotelName={hotelName} surface="light" />
          <div>
            <strong>{hotelName}</strong>
            <span>HotelQR · Staff portal</span>
          </div>
        </div>
        <StaffLocaleSelect />
      </header>
      <section className="quiet-access" aria-label="Staff account access">
        <div className="hq-content quiet-card">
          {preview && (
            <p className="hq-preview-notice" role="status">
              Quiet Focus preview · <a href="/login">Use active theme</a>
            </p>
          )}
          {guided && (
            <ol className="quiet-progress" aria-label="Sign-in progress">
              {steps.map((name, index) => (
                <li
                  key={name}
                  aria-current={current === index ? 'step' : undefined}
                  data-complete={index < current}
                >
                  <span className="quiet-progress__number" aria-hidden="true">
                    {index < current ? <Check /> : index + 1}
                  </span>
                  <span>{name}</span>
                </li>
              ))}
            </ol>
          )}
          {!contentOwnsHeading && (
            <header className="quiet-card__heading">
              <span className="hq-kicker">{label}</span>
              <h1>{title}</h1>
              <p className="hq-intro">{description}</p>
            </header>
          )}
          {children}
          <p className="quiet-card__security">
            <LockKeyhole aria-hidden="true" />
            Private access for your hotel team
          </p>
        </div>
      </section>
      <footer className="quiet-footer">
        <span>HotelQR · Staff workspace</span>
        <span>Using a shared device? Sign out when you’re done.</span>
      </footer>
    </main>
  );
}
