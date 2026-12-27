import { createFileRoute, redirect } from '@tanstack/react-router';
import { ProjectVault } from '@hotelqr/report-ui/operations';
import { promotionProperty } from '../features/promotion-workspace.js';
import { currentUser } from '../lib/auth.js';
import { canSee } from '../lib/portal-policy.js';
import { api } from '../lib/api.js';
export const Route = createFileRoute('/credentials')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search }) => {
    const property = promotionProperty(search.propertyId),
      user = currentUser()!;
    if (!canSee(user, '/credentials', property)) throw redirect({ to: '/' });
    return { property, actor: user.id };
  },
  component: Page,
});
function Page() {
  const { property, actor } = Route.useRouteContext();
  return <ProjectVault key={property + actor} api={api} property={property} user={actor} />;
}
