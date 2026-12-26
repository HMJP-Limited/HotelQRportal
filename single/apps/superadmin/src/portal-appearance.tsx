import { DisplayPolicy } from './display-policy.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Fingerprint, PanelsTopLeft } from 'lucide-react';
import {
  STAFF_AUTH_THEMES,
  LEGACY_STAFF_AUTH_THEMES,
  STAFF_PORTAL_THEMES,
  UpdateStaffAppearanceSchema,
  UpdateStaffAuthAppearanceSchema,
} from '@hotelqr/contracts';
import { StaffAuthThemeSettings } from '@hotelqr/auth-ui';
import { StaffAppearanceSettings } from './staff-appearance.js';
import { ownerApi } from './api.js';
import { StudioPage, StudioSummary, useSettingsGuard } from './administration/settings-studio.js';
export function PortalAppearancePage({
  staffOrigin,
  propertyId,
}: {
  staffOrigin: string;
  propertyId: string;
}) {
  const [tab, setTab] = useState<'style' | 'dashboard' | 'authentication'>('dashboard');
  const [styleDirty, setStyleDirty] = useState(false),
    [styleBusy, setStyleBusy] = useState(false);
  const [dashboardDirty, setDashboardDirty] = useState(false),
    [authDirty, setAuthDirty] = useState(false),
    [dashboardBusy, setDashboardBusy] = useState(false),
    [authBusy, setAuthBusy] = useState(false);
  const dashboard = useQuery({
    queryKey: ['owner-staff-appearance'],
    queryFn: async () =>
      UpdateStaffAppearanceSchema.parse(await ownerApi('/api/v1/staff/appearance')),
  });
  const auth = useQuery({
    queryKey: ['staff-auth-appearance', 'owner'],
    queryFn: async () =>
      UpdateStaffAuthAppearanceSchema.parse(await ownerApi('/api/v1/staff/auth-appearance')),
  });
  useSettingsGuard(
    dashboardDirty || authDirty || styleDirty,
    dashboardBusy || authBusy || styleBusy,
  );
  const activeDashboard = STAFF_PORTAL_THEMES.find(
    (theme) => theme.id === dashboard.data?.theme,
  )?.name;
  const activeAuth = [...STAFF_AUTH_THEMES, ...LEGACY_STAFF_AUTH_THEMES].find(
    (theme) => theme.id === auth.data?.theme,
  )?.name;
  return (
    <StudioPage
      title="Portal Appearance"
      description="Choose the dashboard and sign-in experience your staff use every day."
    >
      <div className="studio-summary-grid">
        <StudioSummary
          icon={PanelsTopLeft}
          eyebrow="ACTIVE STAFF DASHBOARD"
          title={activeDashboard ?? (dashboard.isError ? 'Unavailable' : 'Loading…')}
          description={`${STAFF_PORTAL_THEMES.length} dashboard designs · hotel-wide setting`}
        />
        <StudioSummary
          icon={Fingerprint}
          eyebrow="ACTIVE STAFF AUTHENTICATION"
          title={activeAuth ?? (auth.isError ? 'Unavailable' : 'Loading…')}
          description={`${STAFF_AUTH_THEMES.length + LEGACY_STAFF_AUTH_THEMES.length} sign-in designs · hotel-wide setting`}
        />
      </div>
      <div className="studio-section-tabs" aria-label="Appearance sections">
        <button
          type="button"
          aria-label="Staff dashboard"
          aria-pressed={tab === 'dashboard'}
          onClick={() => setTab('dashboard')}
        >
          <PanelsTopLeft aria-hidden="true" />
          Staff dashboard{dashboardDirty && <span className="studio-unsaved">Unsaved</span>}
        </button>
        <button type="button" aria-pressed={tab === 'style'} onClick={() => setTab('style')}>
          Themes &amp; typography{styleDirty && <span className="studio-unsaved">Unsaved</span>}
        </button>
        <button
          type="button"
          aria-label="Staff authentication"
          aria-pressed={tab === 'authentication'}
          onClick={() => setTab('authentication')}
        >
          <Fingerprint aria-hidden="true" />
          Staff authentication{authDirty && <span className="studio-unsaved">Unsaved</span>}
        </button>
      </div>
      <div hidden={tab !== 'style'}>
        <DisplayPolicy propertyId={propertyId} onDirty={setStyleDirty} onBusy={setStyleBusy} />
      </div>
      <div className="studio-appearance-pane" hidden={tab !== 'dashboard'}>
        <StaffAppearanceSettings
          onDirtyChange={setDashboardDirty}
          onBusyChange={setDashboardBusy}
        />
      </div>
      <div className="studio-appearance-pane" hidden={tab !== 'authentication'}>
        <StaffAuthThemeSettings
          request={ownerApi}
          staffOrigin={staffOrigin}
          scopeKey="owner"
          onDirtyChange={setAuthDirty}
          onBusyChange={setAuthBusy}
        />
      </div>
      <p className="studio-footnote">
        Dashboard and authentication themes save independently. Switching sections keeps your
        selections until you save or discard them.
      </p>
    </StudioPage>
  );
}
