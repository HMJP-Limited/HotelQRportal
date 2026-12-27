import { useHotelBrand } from '@hotelqr/auth-ui/brand';
import { HubAuthFrame } from './hub-auth-frame.js';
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
    story: 'An uncluttered path from email or phone to verified access.',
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
    story: 'Email or phone, passkey or staff badge. The right path for each member of the team.',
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
  const brandName = useHotelBrand()?.hotelName ?? hotelName;
  if (theme === 'aura')
    return (
      <AuraAuthFrame
        hotelName={brandName}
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
        hotelName={brandName}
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
        hotelName={brandName}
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
        hotelName={brandName}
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
        hotelName={brandName}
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
        hotelName={brandName}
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
        hotelName={brandName}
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
        hotelName={brandName}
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
        hotelName={brandName}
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
        hotelName={brandName}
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
        hotelName={brandName}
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
  return (
    <HubAuthFrame
      hotelName={brandName}
      title={title}
      description={description}
      kicker={kicker}
      stage={stage}
      method={method}
      preview={preview}
      contentOwnsHeading={contentOwnsHeading}
    >
      {children}
    </HubAuthFrame>
  );
}
