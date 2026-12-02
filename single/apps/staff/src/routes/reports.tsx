import { rememberReportLink } from '@hotelqr/report-ui/report-link';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { isAuthenticated } from '../lib/auth.js';
import { MyReportsPage } from '../features/reports/page.js';
export const Route = createFileRoute('/reports')({
  beforeLoad: () => {
    if (!isAuthenticated()) {
      rememberReportLink('staff');
      throw redirect({ to: '/login' });
    }
  },
  component: MyReportsPage,
});
