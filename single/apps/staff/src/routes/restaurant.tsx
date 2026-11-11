import { createFileRoute, redirect } from '@tanstack/react-router';
import { hasAnyRole, isAuthenticated } from '../lib/auth.js';
import { RestaurantPage } from '../features/restaurant/page.js';
export const Route = createFileRoute('/restaurant')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (!hasAnyRole(['manager', 'property_admin', 'group_admin'])) throw redirect({ to: '/' });
  },
  component: RestaurantPage,
});
