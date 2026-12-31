import { SplitReview, supervisorOnly } from '../features/supervision.js';
import { canSee } from '../lib/portal-policy.js';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { currentUser } from '../lib/auth.js';
import { Preparation } from '../features/preparation.js';
export const Route = createFileRoute('/split-orders')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search }) => {
    const user = currentUser();
    if (!user) throw redirect({ to: '/login' });
    if (!search.propertyId) {
      const match = user.roles.find((r) => canSee(user, '/split-orders', r.propertyId));
      if (match)
        throw redirect({
          to: '/split-orders',
          search: { propertyId: match.propertyId },
          replace: true,
        });
    }
    if (!canSee(user, '/split-orders', search.propertyId) || !search.propertyId)
      throw redirect({ to: '/' });
  },
  component: SplitPage,
});
function SplitPage() {
  const { propertyId } = Route.useSearch();
  const user = currentUser()!;
  if (supervisorOnly(propertyId)) return <SplitReview property={propertyId} />;
  return <Preparation page key={user.id + propertyId} property={propertyId} user={user.id} />;
}
