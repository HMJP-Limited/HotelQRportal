import { createFileRoute, redirect } from '@tanstack/react-router';
import { SalesArchive } from '@hotelqr/report-ui/sales-archive';
import { currentUser } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { canSee } from '../lib/portal-policy.js';
export const Route = createFileRoute('/sales-archive')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search: { propertyId } }) => {
    const user = currentUser();
    if (!user) throw redirect({ to: '/login' });
    if (!propertyId) {
      const first = user.roles.find((r) => canSee(user, '/sales-archive', r.propertyId));
      if (first)
        throw redirect({
          to: '/sales-archive',
          search: { propertyId: first.propertyId },
          replace: true,
        });
    }
    if (!propertyId || !canSee(user, '/sales-archive', propertyId)) throw redirect({ to: '/' });
  },
  component: Page,
});
function Page() {
  const { propertyId } = Route.useSearch();
  return (
    <SalesArchive
      key={currentUser()!.id + propertyId}
      property={propertyId}
      request={api}
      view="archive"
    />
  );
}
