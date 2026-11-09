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

export function GraphiteAuthFrame({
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
  const Mark = stage === 'recovery' ? KeyRound : security ? ShieldCheck : UserRound;
  const label = method === 'badge' && stage === 'signin' ? 'Staff access / Badge & PIN' : kicker;
  return (
    <main
      className="staff-auth-design graphite-auth"
      data-auth-theme="graphite_security"
      data-design="graphite"
      data-screen={stage}
    >
      <header className="graphite-header">
        <div className="graphite-brand">
          <HotelLogo hotelName={hotelName} surface="dark" />
          <div>
            <strong>{hotelName}</strong>
            <span>HotelQR · Staff portal</span>
          </div>
        </div>
        <div className="graphite-header__tools">
          <span>Staff account access</span>
          <StaffLocaleSelect />
        </div>
      </header>
      <section className="graphite-access" aria-label="Staff account access">
        <div className="hq-content graphite-card">
          {preview && (
            <p className="hq-preview-notice" role="status">
              Graphite Security preview · <a href="/login">Use active theme</a>
            </p>
          )}
          {!contentOwnsHeading && (
            <header className="graphite-card__heading">
              <span className="graphite-card__kicker">
                <span className="graphite-seal">
                  <Mark aria-hidden="true" />
                </span>
                <span className="hq-kicker">{label}</span>
              </span>
              <h1>{title}</h1>
              <p className="hq-intro">{description}</p>
            </header>
          )}
          {children}
          <p className="graphite-card__security">
            <LockKeyhole aria-hidden="true" />
            Private access for your hotel team
          </p>
        </div>
      </section>
      <footer className="graphite-footer">
        <span>
          <ShieldCheck aria-hidden="true" />
          HotelQR · Staff workspace
        </span>
        <span>Using a shared device? Sign out when you’re done.</span>
      </footer>
    </main>
  );
}
