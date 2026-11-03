import { createFileRoute, redirect } from '@tanstack/react-router';
import { isAuthenticated } from '../lib/auth.js';
import { MovedToQrAdmin } from '../components/moved-to-qr-admin.js';
export const Route = createFileRoute('/payments/room-charges')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: () => <MovedToQrAdmin path="/payments/room-charges" />,
});
