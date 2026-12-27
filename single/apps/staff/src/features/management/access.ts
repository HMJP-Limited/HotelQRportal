import { redirect } from '@tanstack/react-router';
import { currentUser, isAuthenticated } from '../../lib/auth.js';
import { canSee } from '../../lib/portal-policy.js';
export function requireManagementAccess(ctx?: { location: { pathname: string } }) {
  if (!isAuthenticated()) throw redirect({ to: '/login' });
  const path = ctx?.location.pathname;
  if (!canSee(currentUser()!, !path || path === '/management/brand' ? '/management/outlets' : path))
    throw redirect({ to: '/' });
}
