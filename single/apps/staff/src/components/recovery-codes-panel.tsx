import { useState } from 'react';
import type { StaffAuthTheme as AuthTheme } from '@hotelqr/contracts';
import { AuthDesignFrame } from './auth-design-frame.js';
import { isAuthDesign } from '../lib/auth-presentation.js';
export function RecoveryCodesPanel({
  hotelName,
  codes,
  onContinue,
  theme,
}: {
  hotelName: string;
  codes: string[];
  onContinue: () => void;
  theme: AuthTheme;
}) {
  const [copied, setCopied] = useState('');
  const [saved, setSaved] = useState(false);
  const content = [`${hotelName} staff recovery codes`, '', ...codes].join('\n');
  const download = () => {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'hotelqr-staff-recovery-codes.txt';
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const contentPanel = (
    <section>
      <span className="auth-kicker">MFA is ready</span>
      <h1>Save your recovery codes</h1>
      <p>
        Each code signs you in once if your authenticator is unavailable. They will not be shown
        again. Store them in a password manager, not on a shared terminal.
      </p>
      <div className="staff-recovery-codes__list" aria-label="One-time recovery codes">
        {codes.map((code) => (
          <code key={code}>{code}</code>
        ))}
      </div>
      <div className="staff-recovery-codes__actions">
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(content);
              setCopied('Recovery codes copied.');
            } catch {
              setCopied('Copy is unavailable. Download the codes or save them manually.');
            }
          }}
        >
          Copy all
        </button>
        <button onClick={download}>Download</button>
      </div>
      {copied && <p role="status">{copied}</p>}
      {isAuthDesign(theme) && (
        <label className="auth-recovery-confirm">
          <input
            type="checkbox"
            checked={saved}
            onChange={(event) => setSaved(event.target.checked)}
          />
          I have saved these recovery codes somewhere safe.
        </label>
      )}
      <button
        className="staff-auth-submit"
        disabled={isAuthDesign(theme) && !saved}
        onClick={onContinue}
      >
        I have stored these safely <span aria-hidden="true">→</span>
      </button>
    </section>
  );
  return isAuthDesign(theme) ? (
    <AuthDesignFrame
      theme={theme}
      hotelName={hotelName}
      title="Save your recovery codes"
      description="Keep these codes somewhere private. Each code works once."
      kicker="Security · Final step"
      stage="recovery"
      contentOwnsHeading
    >
      {contentPanel}
    </AuthDesignFrame>
  ) : (
    <main className="staff-recovery-codes">{contentPanel}</main>
  );
}
