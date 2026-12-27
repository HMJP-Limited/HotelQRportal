import { createFileRoute, redirect } from '@tanstack/react-router';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { AllOrders, managedProperties } from '../features/all-orders.js';

export const Route = createFileRoute('/all-orders')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (!managedProperties(currentUser()).length) throw redirect({ to: '/' });
  },
  component: AllOrders,
});
