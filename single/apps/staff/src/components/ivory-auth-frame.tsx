import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { Building2, LockKeyhole } from 'lucide-react';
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

export function IvoryAuthFrame({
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
  const label = stage === 'signin' && method === 'badge' ? 'Staff access / Badge & PIN' : kicker;
  return (
    <main
      className="staff-auth-design ivory-auth"
      data-auth-theme="ivory_identity"
      data-design="ivory"
      data-screen={stage}
    >
      <header className="ivory-topbar">
        <span>
          <Building2 aria-hidden="true" />
          HotelQR · Team access
        </span>
        <StaffLocaleSelect />
      </header>
      <section className="ivory-access" aria-label="Staff account access">
        <div className="ivory-card">
          <header className="ivory-identity">
            <div className="ivory-brand">
              <HotelLogo hotelName={hotelName} surface="light" />
              <div>
                <span className="ivory-brand__label">Your hotel workspace</span>
                <strong>{hotelName}</strong>
                <span className="ivory-brand__portal">Staff portal</span>
              </div>
            </div>
          </header>
          <div className="hq-content ivory-content">
            {preview && (
              <p className="hq-preview-notice" role="status">
                Ivory Identity preview · <a href="/login">Use active theme</a>
              </p>
            )}
            {!contentOwnsHeading && (
              <header className="ivory-card__heading">
                <span className="hq-kicker">{label}</span>
                <h1>{title}</h1>
                <p className="hq-intro">{description}</p>
              </header>
            )}
            {children}
            <p className="ivory-card__security">
              <LockKeyhole aria-hidden="true" />
              Private access for your hotel team
            </p>
          </div>
        </div>
      </section>
      <footer className="ivory-footer">
        <span>HotelQR · Staff workspace</span>
        <span>Using a shared device? Sign out when you’re done.</span>
      </footer>
    </main>
  );
}
