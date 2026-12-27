import { currentUser } from '../../lib/auth.js';
import { ReportLibrary, ReportPreferences } from '@hotelqr/report-ui';
import { useQuery } from '@tanstack/react-query';
import { Bell, FileBarChart2 } from 'lucide-react';
import { api, download } from '../../lib/api.js';
import './reports.css';

export function MyReportsPage() {
  const outlets = useQuery({
    queryKey: ['staff-outlets'],
    queryFn: () =>
      api<Array<{ id: string; nameI18n: Record<string, string> }>>('/api/v1/staff/outlets'),
    retry: 1,
  });
  return (
    <main className="rpt-page staff-reports">
      <header className="staff-reports-heading">
        <div className="staff-reports-title">
          <span className="staff-reports-mark">
            <FileBarChart2 aria-hidden="true" />
          </span>
          <div>
            <h1>My reports</h1>
            <p>Review and download reports shared with your account.</p>
          </div>
        </div>
        <a
          className="rpt-button"
          href="#report-notifications"
          onClick={() => {
            const settings = document.getElementById('report-notifications');
            if (settings instanceof HTMLDetailsElement) settings.open = true;
          }}
        >
          <Bell aria-hidden="true" /> Notification settings
        </a>
      </header>
      <ReportLibrary
        request={api}
        savedViewKey={currentUser()?.id}
        download={(path) => download(path)}
        outlets={outlets.data ?? []}
        staff
      />
      <ReportPreferences request={api} id="report-notifications" />
    </main>
  );
}
