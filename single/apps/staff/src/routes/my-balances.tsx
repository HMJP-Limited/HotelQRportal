import { currentUser } from '../lib/auth.js';
import { takesOrders } from '@hotelqr/contracts';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { promotionProperty } from '../features/promotion-workspace.js';
import { ShiftBalances } from '../features/shift-balances.js';
export const Route = createFileRoute('/my-balances')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search }) => {
    const scopedProperty = promotionProperty(search.propertyId);
    const user = currentUser();
    if (!user || !takesOrders(user, scopedProperty)) throw redirect({ to: '/' });
    return { scopedProperty };
  },
  component: Page,
});
function Page() {
  const { scopedProperty } = Route.useRouteContext();
  return <ShiftBalances property={scopedProperty} page="my-balances" key={scopedProperty} />;
}
