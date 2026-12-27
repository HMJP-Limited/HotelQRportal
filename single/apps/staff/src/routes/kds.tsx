import { canSee } from '../lib/portal-policy.js';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { validateWorkspaceSearch } from '../lib/workspace-scope.js';
import { KitchenPage } from '../features/kitchen/page.js';

export const Route = createFileRoute('/kds')({
  validateSearch: validateWorkspaceSearch,
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (!canSee(currentUser()!, '/kds')) throw redirect({ to: '/' });
  },
  component: KitchenPage,
});
