import {canSee} from '../lib/portal-policy.js';
import { createFileRoute, redirect, useNavigate, useRouter } from '@tanstack/react-router';

import { currentUser } from '../lib/auth.js';
import { MyOrders } from '../desktop/my-orders.js';

export const Route = createFileRoute('/my-orders')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search }) => {
    const user = currentUser();
    if (!user) throw redirect({ to: '/login' });
    if(!canSee(user,'/my-orders',search.propertyId)||!search.propertyId)throw redirect({to:'/'});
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
