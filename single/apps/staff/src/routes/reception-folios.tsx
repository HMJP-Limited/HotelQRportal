import { createFileRoute, redirect } from '@tanstack/react-router';
import { isAuthenticated, currentUser } from '../lib/auth.js';
import { canSee } from '../lib/portal-policy.js';
import '../features/assisted-orders/style.css';
import { Folios } from '../features/till/folios.js';
export const Route = createFileRoute('/reception-folios')({
  beforeLoad: () => {
    const user = currentUser();
    if (!user || !isAuthenticated()) throw redirect({ to: '/login' });
    if (!canSee(user, '/reception-folios') || window.hotelPOS?.practice)
      throw redirect({ to: '/' });
  },
  component: () => (
    <main className="staff-page">
      <Folios />
    </main>
  ),
});
