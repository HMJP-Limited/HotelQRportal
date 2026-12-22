import { createFileRoute, redirect, useNavigate, useRouter } from '@tanstack/react-router';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import { currentUser } from '../lib/auth.js';
import { MyOrders } from '../desktop/my-orders.js';

export const Route = createFileRoute('/my-orders')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search }) => {
    const user = currentUser();
    if (!user) throw redirect({ to: '/login' });
    if (
      !user.roles.some(
        (r) =>
          r.propertyId === search.propertyId &&
          ((r.role === 'group_admin' && !r.outletId) ||
            ASSISTED_ORDER_ROLES.some((role) => r.role === role)),
      )
    )
      throw redirect({ to: '/' });
  },
  component: HistoryPage,
});
function HistoryPage() {
  const { propertyId } = Route.useSearch();
  const user = currentUser()!;
  const navigate = useNavigate();
  const router = useRouter();
  return (
    <MyOrders
      key={user.id + propertyId}
      propertyId={propertyId}
      user={user}
      close={() => router.history.canGoBack() ? router.history.back() : void navigate({ to: '/' })}
    />
  );
}
