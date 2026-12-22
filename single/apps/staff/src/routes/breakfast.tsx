import { createFileRoute, redirect, useNavigate, useRouter } from '@tanstack/react-router';

import { currentUser } from '../lib/auth.js';
import { Breakfast } from '../desktop/breakfast.js';

export const Route = createFileRoute('/breakfast')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search }) => {
    const user = currentUser();
    if (!user) throw redirect({ to: '/login' });
    if (!user.roles.some((r) => r.propertyId === search.propertyId)) throw redirect({ to: '/' });
  },
  component: BreakfastPage,
});
function BreakfastPage() {
  const { propertyId } = Route.useSearch();
  const user = currentUser()!;
  const navigate = useNavigate();
  const router = useRouter();
  return (
    <Breakfast
      key={user.id + propertyId}
      propertyId={propertyId}
      user={user}
      close={() =>
        router.history.canGoBack() ? router.history.back() : void navigate({ to: '/' })
      }
    />
  );
}
