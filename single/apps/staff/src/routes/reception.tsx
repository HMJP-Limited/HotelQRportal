import { createFileRoute, redirect } from '@tanstack/react-router';
import { isAuthenticated, currentUser } from '../lib/auth.js';
import { canSee } from '../lib/portal-policy.js';
import { Reception } from '../features/reception.js';
export const Route = createFileRoute('/reception')({
  beforeLoad: () => {
    const user = currentUser();
    if (!user || !isAuthenticated()) throw redirect({ to: '/login' });
    if (!canSee(user, '/reception') || window.hotelPOS?.practice) throw redirect({ to: '/' });
  },
  component: () => {
    const user = currentUser();
    return user ? <Reception user={user.id} /> : null;
  },
});
