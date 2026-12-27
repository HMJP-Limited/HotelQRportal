import { cashierAccess } from '@hotelqr/contracts';
import { currentUser } from '../lib/auth.js';
import { createFileRoute, redirect } from '@tanstack/react-router';
export const Route = createFileRoute('/assisted-orders/cashier')({
  beforeLoad: () => {
    if (!currentUser()?.roles.some((r) => cashierAccess(r))) throw redirect({ to: '/' });
  },
});
