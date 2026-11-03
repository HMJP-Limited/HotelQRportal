import { IvoryAuthFrame } from './ivory-auth-frame.js';
import { SageAuthFrame } from './sage-auth-frame.js';
import type { ReactNode } from 'react';
import { ShiftAuthFrame } from './shift-auth-frame.js';
import { QuietAuthFrame } from './quiet-auth-frame.js';
import { GraphiteAuthFrame } from './graphite-auth-frame.js';
import { SandAuthFrame } from './sand-auth-frame.js';
import { SlateAuthFrame } from './slate-auth-frame.js';
import { WorkspaceAuthFrame } from './workspace-auth-frame.js';
import { PromptAuthFrame } from './prompt-auth-frame.js';
import { ScanAuthFrame } from './scan-auth-frame.js';
import { AuraAuthFrame } from './aura-auth-frame.js';
import { LockKeyhole, PanelTop, ShieldCheck, UserRound } from 'lucide-react';
import { StaffLocaleSelect } from '../lib/i18n.js';
import type { AuthDesign } from '../lib/auth-presentation.js';

export type AuthMethod = 'password' | 'badge' | 'choice';
export type AuthStep = 'email' | 'password' | 'badge' | 'choice' | 'verify';
export const AUTH_DESIGN_COPY = {
  workspace: {
    key: 'workspace',
    title: 'One sign-in. Your working day, connected.',
    story: 'A clear entrance to the tools assigned to your role.',
  },
  prompt: {
    key: 'prompt',
    title: 'Your account. One step at a time.',
    story: 'Email first, then the next clear step to your workspace.',
  },
  scan: {
    key: 'scan',
    title: 'Your badge. Your workspace.',
    story: 'Clear, secure access for shared hotel terminals.',
  },
  aura: {
    key: 'aura',
    title: 'Good service starts with you.',
    story: 'Your team, your role, your workspace. A calmer way to begin.',
  },
  slate_access: {
    key: 'slate',
    title: 'One sign-in. Your whole shift.',
    story: 'A clear, familiar entrance to the hotel workspace.',
  },
  hospitality_sand: {
    key: 'hospitality',
    title: 'A warm welcome to your working day.',
    story: 'Thoughtful hospitality, from the front desk to every guest experience.',
  },
  graphite_security: {
    key: 'graphite',
    title: 'A calmer start to the night shift.',
    story: 'Focused access with dark surfaces and clear verification.',
  },
  quiet_focus: {
    key: 'quiet',
    title: 'One clear step at a time.',
    story: 'An uncluttered path from work email to verified access.',
  },
  shift_desk: {
    key: 'shift',
    title: 'Ready for the next shift.',
    story: 'Fast, deliberate access on a shared hotel terminal.',
  },
  sage_courtyard: {
    key: 'courtyard',
    title: 'Good service starts with a clear head.',
    story: 'A quieter space to begin your day, with every sign-in method within reach.',
  },
  ivory_identity: {
    key: 'ivory',
    title: 'A familiar place to sign in.',
    story: 'One hotel identity, with a focused account card and clear security steps.',
  },
  access_hub: {
    key: 'hub',
    title: 'Choose your way in.',
    story: 'Work email, passkey or staff badge. The right path for each member of the team.',
  },
} satisfies Record<AuthDesign, { key: string; title: string; story: string }>;

export interface AuthDesignFrameProps {
  theme: AuthDesign;
  hotelName: string;
  title: string;
  description: string;
  kicker: string;
  stage?: 'signin' | 'verify' | 'enroll' | 'recovery' | 'activation' | 'callback' | 'setup';
  children: ReactNode;
  step?: AuthStep;
  method?: AuthMethod;
  badgeEnabled?: boolean;
  passkeyEnabled?: boolean;
  onMethod?: (value: AuthMethod) => void;
  onPasskey?: () => void;
  busy?: boolean;
  preview?: boolean;
  contentOwnsHeading?: boolean;
}

export function AuthDesignFrame({
  theme,
  hotelName,
  title,
  description,
  kicker,
  stage = 'signin',
  children,
  method,
  step,
  badgeEnabled,
  passkeyEnabled,
  onMethod,
  onPasskey,
  busy,
  preview,
  contentOwnsHeading = false,
}: AuthDesignFrameProps) {
  if (theme === 'aura')
    return (
      <AuraAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
      >
        {children}
      </AuraAuthFrame>
    );
  if (theme === 'scan')
    return (
      <ScanAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
        method={method}
        badgeEnabled={badgeEnabled}
        passkeyEnabled={passkeyEnabled}
        onMethod={onMethod}
        onPasskey={onPasskey}
        busy={busy}
      >
        {children}
      </ScanAuthFrame>
    );
  if (theme === 'prompt')
    return (
      <PromptAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        step={step}
        method={method}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
      >
        {children}
      </PromptAuthFrame>
    );
  if (theme === 'workspace')
    return (
      <WorkspaceAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        method={method}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
      >
        {children}
      </WorkspaceAuthFrame>
    );
  if (theme === 'slate_access')
    return (
      <SlateAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        method={method}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
      >
        {children}
      </SlateAuthFrame>
    );
  if (theme === 'hospitality_sand')
    return (
      <SandAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        method={method}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
      >
        {children}
      </SandAuthFrame>
    );
  if (theme === 'graphite_security')
    return (
      <GraphiteAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        method={method}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
      >
        {children}
      </GraphiteAuthFrame>
    );
  if (theme === 'quiet_focus')
    return (
      <QuietAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        step={step}
        method={method}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
      >
        {children}
      </QuietAuthFrame>
    );
  if (theme === 'shift_desk')
    return (
      <ShiftAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        method={method}
        badgeEnabled={badgeEnabled}
        passkeyEnabled={passkeyEnabled}
        onMethod={onMethod}
        onPasskey={onPasskey}
        busy={busy}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
      >
        {children}
      </ShiftAuthFrame>
    );
  if (theme === 'sage_courtyard')
    return (
      <SageAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        method={method}
        badgeEnabled={badgeEnabled}
        passkeyEnabled={passkeyEnabled}
        onMethod={onMethod}
        onPasskey={onPasskey}
        busy={busy}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
      >
        {children}
      </SageAuthFrame>
    );
  if (theme === 'ivory_identity')
    return (
      <IvoryAuthFrame
        hotelName={hotelName}
        title={title}
        description={description}
        kicker={kicker}
        stage={stage}
        method={method}
        preview={preview}
        contentOwnsHeading={contentOwnsHeading}
      >
        {children}
      </IvoryAuthFrame>
    );
  const design = AUTH_DESIGN_COPY[theme];
  const brand = (
    <div className="hq-brand">
      <span className="hq-monogram" aria-hidden="true">
        HQ
      </span>
      <div>
        {hotelName}
        <small>HotelQR · Staff portal</small>
      </div>
    </div>
  );
  return (
    <main
      className="staff-auth-design hq-auth"
      data-auth-theme={theme}
      data-design={design.key}
      data-screen={stage}
      data-choice={method === 'choice' && stage === 'signin'}
    >
      <aside className="hq-story" aria-label="Staff access">
        {brand}
        <div className="hq-story-copy">
          <span className="hq-kicker">Hotel staff access</span>
          <h2>{design.title}</h2>
          <p>{design.story}</p>
          <div className="hq-journey">
            <div className={stage === 'signin' ? 'is-current' : ''}>
              <UserRound aria-hidden="true" />
              Identify your account
            </div>
            <div className={stage === 'verify' || stage === 'enroll' ? 'is-current' : ''}>
              <ShieldCheck aria-hidden="true" />
              Verify it’s you
            </div>
            <div className={stage === 'recovery' ? 'is-current' : ''}>
              <PanelTop aria-hidden="true" />
              Open your workspace
            </div>
          </div>
        </div>
        <footer>
          <ShieldCheck aria-hidden="true" />
          Private access · Your role, your workspace
        </footer>
      </aside>
      <section className="hq-access">
        <header className="hq-access-top">
          <div className="hq-top-brand">{brand}</div>
          <span>Staff portal</span>
          <StaffLocaleSelect />
        </header>
        <div className="hq-content">
          {preview && (
            <p className="hq-preview-notice" role="status">
              Theme preview · <a href="/login">Use active theme</a>
            </p>
          )}
          {!contentOwnsHeading && (
            <>
              <span className="hq-kicker">{kicker}</span>
              <h1>{title}</h1>
              <p className="hq-intro">{description}</p>
            </>
          )}
          {children}
        </div>
        <footer className="hq-bottom">
          <span className="hq-footnote">
            <LockKeyhole aria-hidden="true" />
            Secure, role-based staff access
          </span>
          <span>HotelQR</span>
        </footer>
      </section>
    </main>
  );
}
