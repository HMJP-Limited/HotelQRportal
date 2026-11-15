import { currentUser } from '../../lib/auth.js';
import { ReportLibrary, ReportPreferences } from '@hotelqr/report-ui';
import { api, download } from '../../lib/api.js';
export function MyReportsPage() {
  return (
    <div className="rpt-page">
      <header>
        <span className="staff-eyebrow">Reporting workspace</span>
        <h1>My reports</h1>
        <p>
          Reports shared with your account, limited to your current role and outlet permissions.
        </p>
      </header>
      <ReportLibrary
        request={api}
        savedViewKey={currentUser()?.id}
        download={(path) => download(path)}
        staff
      />
      <ReportPreferences request={api} />
    </div>
  );
}
