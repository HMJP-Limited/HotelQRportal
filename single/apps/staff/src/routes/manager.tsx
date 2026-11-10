import { createFileRoute, redirect } from '@tanstack/react-router';
import { isAuthenticated } from '../lib/auth.js';
import { validateWorkspaceSearch } from '../lib/workspace-scope.js';
import { ManagerPage } from '../features/manager/page.js';
export const Route = createFileRoute('/manager')({
  validateSearch: validateWorkspaceSearch,
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: ManagerPage,
});
