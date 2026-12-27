import { createFileRoute, redirect, useNavigate, useRouter } from '@tanstack/react-router';

import { currentUser } from '../lib/auth.js';
import { Breakfast } from '../desktop/breakfast.js';

export const Route = createFileRoute('/breakfast')({
  validateSearch: (s: Record<string, unknown>): { propertyId: string; day?: string } => ({
    propertyId: String(s.propertyId ?? ''),
    day: typeof s.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.day) ? s.day : undefined,
  }),
  beforeLoad: ({ search }) => {
    const user = currentUser();
    if (!user) throw redirect({ to: '/login' });
    if (!user.roles.some((r) => r.propertyId === search.propertyId)) throw redirect({ to: '/' });
  },
  component: BreakfastPage,
});
function BreakfastPage() {
  const { propertyId, day } = Route.useSearch();
  const user = currentUser()!;
  const navigate = useNavigate();
  const router = useRouter();
  return (
    <Breakfast
      key={user.id + propertyId + (day ?? '')}
      initialDay={day}
      propertyId={propertyId}
      user={user}
      close={() =>
        router.history.canGoBack() ? router.history.back() : void navigate({ to: '/' })
      }
    />
  );
}
