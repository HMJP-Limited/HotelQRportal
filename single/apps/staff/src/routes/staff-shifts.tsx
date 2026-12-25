import { createFileRoute, redirect } from '@tanstack/react-router';
import { promotionProperty } from '../features/promotion-workspace.js';
import { StaffShifts } from '../features/staff-shifts.js';
import { canSee } from '../lib/portal-policy.js';
import { currentUser } from '../lib/auth.js';

export const Route = createFileRoute('/staff-shifts')({
  validateSearch: (value: Record<string, unknown>) => ({
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => {
    const property = promotionProperty(search.propertyId);
    const user = currentUser()!;
    if (user.isTestAccount || !canSee(user, '/staff-shifts', property)) throw redirect({ to: '/' });
    return { property };
  },
  component: Page,
});
function Page() {
  const { property } = Route.useRouteContext();
  return <StaffShifts key={property} property={property} />;
}
