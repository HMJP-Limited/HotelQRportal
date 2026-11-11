import { createFileRoute, redirect } from '@tanstack/react-router';
import { isAuthenticated } from '../lib/auth.js';
import { AccountSecurityPage } from '../features/security/page.js';
export const Route = createFileRoute('/security')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: AccountSecurityPage,
});
