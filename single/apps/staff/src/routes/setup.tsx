import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { createFileRoute, Link } from '@tanstack/react-router';
import { StaffSuperAdminSetupStatusSchema } from '@hotelqr/contracts';
import { useEffect, useState } from 'react';
import { useAuthPresentation, isAuthDesign } from '../lib/auth-presentation.js';
import { AuthDesignFrame } from '../components/auth-design-frame.js';

export const Route = createFileRoute('/setup')({ component: StaffSetupHandoffPage });

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | {
      kind: 'ready';
      setupAvailable: boolean;
      hotelName: string;
      superAdminOrigin: string;
    };

function StaffSetupHandoffPage() {
  const presentation = useAuthPresentation();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    void fetch('/api/v1/auth/setup/status', { cache: 'no-store' })
      .then(async (response) => {
        const parsed = StaffSuperAdminSetupStatusSchema.safeParse(await response.json());
        if (!response.ok || !parsed.success) {
          throw new Error('Could not verify hotel ownership state.');
        }
        const next: State = { kind: 'ready', ...parsed.data };
        setState(next);
        if (parsed.data.setupAvailable) {
          window.location.replace(`${parsed.data.superAdminOrigin.replace(/\/$/, '')}/setup`);
        }
      })
      .catch((reason) =>
        setState({
          kind: 'error',
          message: reason instanceof Error ? reason.message : 'Could not verify hotel ownership.',
        }),
      );
  }, []);

  const hotelName = state.kind === 'ready' ? state.hotelName : 'HotelQR';
  if (isAuthDesign(presentation.theme))
    return (
      <AuthDesignFrame
        theme={presentation.theme}
        hotelName={hotelName}
        title="Staff access starts with the hotel owner"
        description="The hotel super admin creates the first owner identity, then invites the staff team."
        kicker="Ownership boundary"
        stage="setup"
      >
        <div className="staff-setup-closed">
          {state.kind === 'loading' && <p role="status">Checking hotel setup…</p>}
          {state.kind === 'error' && (
            <p className="staff-auth-error" role="alert">
              {state.message}
            </p>
          )}
          {state.kind === 'ready' &&
            (state.setupAvailable ? (
              <>
                <p>Opening Hotel Super Admin setup…</p>
                <a href={`${state.superAdminOrigin.replace(/\/$/, '')}/setup`}>
                  Continue to owner setup →
                </a>
              </>
            ) : (
              <>
                <p>
                  Hotel ownership is initialized. Use an invited staff identity, or ask the hotel
                  super admin to create access.
                </p>
                <Link to="/login">Continue to staff sign in →</Link>
              </>
            ))}
        </div>
      </AuthDesignFrame>
    );
  return (
    <main className="staff-setup-shell">
      <section className="staff-setup-story">
        <HotelLogo hotelName={hotelName} surface="dark" />
        <p className="staff-setup-kicker">{hotelName} · staff access</p>
        <h1>Staff access begins with the hotel owner.</h1>
        <p>
          The Hotel Super Admin is created in the separate owner portal, then invites and scopes
          every staff account used here.
        </p>
      </section>
      <section className="staff-setup-workspace">
        <div className="staff-setup-card">
          <span className="staff-setup-kicker">Ownership boundary</span>
          <h2>{state.kind === 'loading' ? 'Checking hotel setup…' : 'Staff Portal'}</h2>
          {state.kind === 'error' ? <p className="staff-auth-error">{state.message}</p> : null}
          {state.kind === 'ready' && state.setupAvailable ? (
            <div className="staff-setup-closed">
              <strong>Opening Hotel Super Admin setup…</strong>
              <p>The first owner identity must be created in the protected owner portal.</p>
              <a href={`${state.superAdminOrigin.replace(/\/$/, '')}/setup`}>
                Continue to owner setup →
              </a>
            </div>
          ) : null}
          {state.kind === 'ready' && !state.setupAvailable ? (
            <div className="staff-setup-closed">
              <strong>Hotel ownership is initialized.</strong>
              <p>Use an invited staff identity, or ask the Hotel Super Admin to create access.</p>
              <Link to="/login">Continue to staff sign in →</Link>
            </div>
          ) : null}
        </div>
      </section>
    </main>
  );
}
