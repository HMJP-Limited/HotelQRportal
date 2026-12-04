import { createFileRoute, redirect } from '@tanstack/react-router';
import { hasAnyRole, isAuthenticated } from '../lib/auth.js';
import { FinancePage } from '../features/finance/page.js';
export const Route = createFileRoute('/finance')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (!hasAnyRole(['accountant', 'manager', 'property_admin', 'group_admin']))
      throw redirect({ to: '/' });
  },
  component: FinancePage,
});
