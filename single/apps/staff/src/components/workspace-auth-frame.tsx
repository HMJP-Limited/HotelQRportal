import { HotelLogo } from '@hotelqr/auth-ui/brand';
import {
  BellRing,
  Blocks,
  ClipboardList,
  LayoutDashboard,
  LockKeyhole,
  ShieldCheck,
  UserRound,
  UtensilsCrossed,
} from 'lucide-react';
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
export function WorkspaceAuthFrame({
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
  const label = stage === 'signin' && method === 'badge' ? 'Staff access / Badge & PIN' : kicker;
  return (
    <main
      className="staff-auth-design workspace-auth"
      data-auth-theme="workspace"
      data-design="workspace"
      data-screen={stage}
    >
      <header className="workspace-header">
        <div className="workspace-brand">
          <HotelLogo hotelName={hotelName} surface="light" />
          <div>
            <strong>{hotelName}</strong>
            <span>Staff portal</span>
          </div>
        </div>
        <StaffLocaleSelect />
      </header>
      <div className="workspace-layout">
        <section className="workspace-access" aria-label="Staff account access">
          <div className="hq-content workspace-form">
            {preview && (
              <p className="hq-preview-notice" role="status">
                Workspace preview · <a href="/login">Use active theme</a>
              </p>
            )}
            {!contentOwnsHeading && (
              <header className="workspace-form__heading">
                <span className="hq-kicker">{label}</span>
                <h1>{title}</h1>
                <p className="hq-intro">{description}</p>
              </header>
            )}
            {children}
            <p className="workspace-form__security">
              <LockKeyhole aria-hidden="true" />
              Private access for your hotel team
            </p>
          </div>
        </section>
        <aside className="workspace-story" aria-label="Your hotel workspace">
          <div className="workspace-story__copy">
            <span className="workspace-eyebrow">Your hotel. Your role. Your workspace.</span>
            <h2>
              {recovery ? (
                <>
                  Keep a way back
                  <br />
                  <span>to your workspace.</span>
                </>
              ) : security ? (
                <>
                  A secure start.
                  <br />
                  <span>A smoother shift.</span>
                </>
              ) : (
                <>
                  One sign-in.
                  <br />
                  <span>Your working day, connected.</span>
                </>
              )}
            </h2>
            <p>
              {recovery
                ? 'Save your recovery codes somewhere private, so you can regain access if your authenticator is unavailable.'
                : security
                  ? 'Confirm your identity before opening the tools assigned to your role.'
                  : 'Guest service, outlet teams and hotel operations, brought together in one staff portal.'}
            </p>
          </div>
          <div className="workspace-illustration" aria-hidden="true">
            <div className="workspace-illustration__window">
              <div className="workspace-illustration__toolbar">
                <span />
                <span />
                <span />
                <small>WORKSPACE OVERVIEW</small>
              </div>
              <div className="workspace-illustration__body">
                <div className="workspace-illustration__rail">
                  <HotelLogo hotelName={hotelName} variant="icon" />
                  <LayoutDashboard />
                  <BellRing />
                  <UtensilsCrossed />
                  <ClipboardList />
                </div>
                <div className="workspace-illustration__content">
                  <div className="workspace-illustration__heading">
                    <span>{security ? 'Protected access' : 'Your staff workspace'}</span>
                    {security ? <ShieldCheck /> : <Blocks />}
                  </div>
                  <p>Tools that follow your role</p>
                  <div className="workspace-illustration__tiles">
                    <div>
                      <BellRing />
                      <span>Guest service</span>
                    </div>
                    <div>
                      <UtensilsCrossed />
                      <span>Service teams</span>
                    </div>
                    <div>
                      <ClipboardList />
                      <span>Hotel operations</span>
                    </div>
                  </div>
                  <div className="workspace-illustration__rows">
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className="workspace-illustration__privacy">
                    <ShieldCheck />
                    <span>ROLE-BASED ACCESS</span>
                  </div>
                </div>
              </div>
            </div>
            <span className="workspace-illustration__identity">
              <UserRound />
              Your account
            </span>
          </div>
          <div className="workspace-story__note">
            <ShieldCheck aria-hidden="true" />
            <p>Your assigned role determines the tools you see after signing in.</p>
          </div>
        </aside>
      </div>
      <footer className="workspace-footer">
        <span>HotelQR · Staff workspace</span>
        <span>Using a shared device? Sign out when you’re done.</span>
      </footer>
    </main>
  );
}
