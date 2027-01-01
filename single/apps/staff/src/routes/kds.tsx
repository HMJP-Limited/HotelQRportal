import { canSee } from '../lib/portal-policy.js';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { validateWorkspaceSearch } from '../lib/workspace-scope.js';
import { KitchenPage } from '../features/kitchen/page.js';

export const Route = createFileRoute('/kds')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...validateWorkspaceSearch(search),
    ...(typeof search.stage === 'string' &&
    [
      'placed',
      'accepted',
      'preparing',
      'daily',
      'ready',
      'operations',
      'history',
      'prints',
      'stores',
      'team',
      'reports',
      'breakfast',
    ].includes(search.stage)
      ? { stage: search.stage }
      : {}),
    ...(search.layout === 'board' ? { layout: 'board' } : {}),
  }),
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (!canSee(currentUser()!, '/kds')) throw redirect({ to: '/' });
  },
  component: KitchenPage,
});
