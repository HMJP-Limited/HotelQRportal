import { canSee } from '../lib/portal-policy.js';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { FinancePage } from '../features/finance/page.js';
export const Route = createFileRoute('/finance')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (!canSee(currentUser()!, '/finance')) throw redirect({ to: '/' });
  },
  component: FinancePage,
});
