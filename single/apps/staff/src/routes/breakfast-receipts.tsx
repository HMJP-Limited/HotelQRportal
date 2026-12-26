import { createFileRoute, redirect } from '@tanstack/react-router';
import { currentUser } from '../lib/auth.js';
import { BreakfastReceipts } from '../desktop/breakfast-receipts.js';
export const Route = createFileRoute('/breakfast-receipts')({
  validateSearch: (s: Record<string, unknown>): { propertyId: string; day?: string } => ({
    propertyId: String(s.propertyId ?? ''),
    day: typeof s.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.day) ? s.day : undefined,
  }),
  beforeLoad: ({ search }) => {
    const user = currentUser();
    if (!user) throw redirect({ to: '/login' });
    if (!user.roles.some((r) => r.propertyId === search.propertyId)) throw redirect({ to: '/' });
  },
  component: () => <BreakfastReceipts {...Route.useSearch()} />,
});
