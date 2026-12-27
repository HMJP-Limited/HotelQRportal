import { canSee } from '../lib/portal-policy.js';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { RestaurantPage } from '../features/restaurant/page.js';
export const Route = createFileRoute('/restaurant')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (!canSee(currentUser()!, '/restaurant')) throw redirect({ to: '/' });
  },
  component: RestaurantPage,
});
