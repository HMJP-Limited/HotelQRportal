import { redirect } from '@tanstack/react-router';
import { hasAnyRole, isAuthenticated } from '../../lib/auth.js';
export function requireManagementAccess() {
  if (!isAuthenticated()) throw redirect({ to: '/login' });
  if (!hasAnyRole(['group_admin', 'property_admin'])) throw redirect({ to: '/' });
}
