import { createFileRoute, redirect } from '@tanstack/react-router';
import { isAuthenticated } from '../lib/auth.js';
import { AccountSecurityPage } from '../features/security/page.js';
import { badgeSection, rememberBadgeLink } from '../lib/badge-link.js';
export const Route = createFileRoute('/security')({
  beforeLoad: ({ location }) => {
    if (isAuthenticated()) return;
    if (location.hash.replace(/^#/, '') === badgeSection) rememberBadgeLink();
    throw redirect({ to: '/login' });
  },
  component: AccountSecurityPage,
});
