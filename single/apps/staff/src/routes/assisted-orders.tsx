import { createFileRoute, redirect } from '@tanstack/react-router';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { staffNavigation } from '../lib/staff-navigation.js';
import { AssistedOrders } from '../features/assisted-orders/page.js';
export const Route = createFileRoute('/assisted-orders')({
  validateSearch: (
    input,
  ): {
    tool?: 'handover' | 'folios';
    outletId?: string;
    bill?: string;
    editMethod?: boolean;
    collection?: 'manual' | 'cash';
  } => ({
    ...(input.tool === 'handover' || input.tool === 'folios' ? { tool: input.tool } : {}),
    ...(typeof input.bill === 'string' &&
    input.bill.length <= 80 &&
    (input.collection === 'cash' || input.collection === 'manual')
      ? {
          bill: input.bill,
          collection: input.collection,
          ...(input.editMethod === true ? { editMethod: true } : {}),
        }
      : {}),
    ...(typeof input.outletId === 'string' ? { outletId: input.outletId } : {}),
  }),
  beforeLoad: ({ location }) => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (!staffNavigation(currentUser()!).some((page) => page.to === location.pathname))
      throw redirect({ to: '/' });
  },
  component: AssistedOrders,
});
