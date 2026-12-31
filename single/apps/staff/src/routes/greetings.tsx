import { createFileRoute, redirect } from '@tanstack/react-router';
import { GreetingsWorkspace } from '@hotelqr/report-ui/greetings';
import { canSee } from '../lib/portal-policy.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { api } from '../lib/api.js';
export const Route = createFileRoute('/greetings')({
  validateSearch: (v: Record<string, unknown>) => ({
    propertyId: typeof v.propertyId === 'string' ? v.propertyId : undefined,
  }),
  beforeLoad: ({ search }) => {
    const user = currentUser();
    if (!user || !isAuthenticated()) throw redirect({ to: '/login' });
    const ids = [...new Set(user.roles.map((r) => r.propertyId))].filter((id) =>
      canSee(user, '/greetings', id),
    );
    const property = search.propertyId || ids[0];
    if (!property || !ids.includes(property)) throw redirect({ to: '/' });
    if (!search.propertyId)
      throw redirect({ to: '/greetings', search: { propertyId: property }, replace: true });
    return { property, ids, user };
  },
  component: Page,
});
function Page() {
  const { property, ids, user } = Route.useRouteContext();
  const navigate = Route.useNavigate();
  return (
    <section>
      <h1>Greetings &amp; Celebrations</h1>
      {ids.length > 1 && (
        <label>
          Hotel{' '}
          <select
            value={property}
            onChange={(e) => void navigate({ search: { propertyId: e.target.value } })}
          >
            {ids.map((id) => (
              <option key={id} value={id}>
                {user.grantProperties?.find((h) => h.id === id)?.name ?? id}
              </option>
            ))}
          </select>
        </label>
      )}
      <GreetingsWorkspace
        key={user.id + property}
        propertyId={property}
        request={api}
        userId={user.id}
      />
    </section>
  );
}
