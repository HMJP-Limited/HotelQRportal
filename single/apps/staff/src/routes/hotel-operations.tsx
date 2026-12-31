import { createFileRoute, redirect } from '@tanstack/react-router';
import { currentUser } from '../lib/auth.js';
import { promotionProperty } from '../features/promotion-workspace.js';
import { HotelOperations } from '../features/hotel-operations.js';
export const Route = createFileRoute('/hotel-operations')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search }) => {
    const property = promotionProperty(search.propertyId),
      u = currentUser();
    if (
      !u?.roles.some((r) => r.propertyId === property) ||
      (u.roles.some((r) => r.role === 'director') &&
        !u.roles.some((r) => r.role === 'director' && r.propertyId === property && !r.outletId)) ||
      window.hotelPOS?.practice
    )
      throw redirect({ to: '/' });
    return { property, user: u.id };
  },
  component: Page,
});
function Page() {
  const ctx = Route.useRouteContext();
  return <HotelOperations key={ctx.property + ctx.user} {...ctx} />;
}
