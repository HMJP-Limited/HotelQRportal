import { canSee } from '../lib/portal-policy.js';
import { rememberReportLink } from '@hotelqr/report-ui/report-link';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { MyReportsPage } from '../features/reports/page.js';
export const Route = createFileRoute('/reports')({
  beforeLoad: () => {
    if (!isAuthenticated()) {
      rememberReportLink('staff');
      throw redirect({ to: '/login' });
    }
    if (!canSee(currentUser()!, '/reports')) throw redirect({ to: '/' });
  },
  component: MyReportsPage,
});
