import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { LockKeyhole } from 'lucide-react';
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
export function HubAuthFrame({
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
  const choice = stage === 'signin' && method === 'choice';
  const label =
    stage === 'signin'
      ? choice
        ? 'Staff portal / Access options'
        : method === 'badge'
          ? 'Staff access / Badge & PIN'
          : 'Staff access / Email & password'
      : kicker;
  return (
    <main
      className="staff-auth-design hub-auth"
      data-auth-theme="access_hub"
      data-design="hub"
      data-screen={stage}
      data-choice={choice}
      data-method={method}
    >
      <header className="hub-header">
        <div className="hub-brand">
          <HotelLogo hotelName={hotelName} surface="light" />
          <div>
            <strong>{hotelName}</strong>
            <span>HotelQR · Staff portal</span>
          </div>
        </div>
        <StaffLocaleSelect />
      </header>
      <section className="hub-access" aria-label="Staff account access">
        <div className="hq-content hub-card">
          {preview && (
            <p className="hq-preview-notice" role="status">
              Access Hub preview · <a href="/login">Use active theme</a>
            </p>
          )}
          {!contentOwnsHeading && (
            <header className="hub-card__heading">
              <span className="hq-kicker">{label}</span>
              <h1>{title}</h1>
              <p className="hq-intro">{description}</p>
            </header>
          )}
          {children}
          <p className="hub-card__security">
            <LockKeyhole aria-hidden="true" />
            Private access for your hotel team
          </p>
        </div>
      </section>
      <footer className="hub-footer">
        <span>HotelQR · Staff workspace</span>
        <span>Using a shared device? Sign out when you’re done.</span>
      </footer>
    </main>
  );
}
