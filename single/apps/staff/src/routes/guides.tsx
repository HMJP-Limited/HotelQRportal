import { createFileRoute, redirect } from '@tanstack/react-router';
import { useState } from 'react';
import { GuideLibrary } from '@hotelqr/report-ui/guides';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { useWorkspaceScope } from '../lib/workspace-scope.js';
export const Route = createFileRoute('/guides')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: Workspace,
});
function Workspace() {
  const user = currentUser()!;
  const ids = Array.from(new Set(user.roles.map((r) => r.propertyId)));
  const [property, select] = useState(ids[0]!);
  useWorkspaceScope({ propertyId: property });
  return (
    <main className="staff-page">
      {ids.length > 1 && (
        <label>
          Hotel
          <select value={property} onChange={(e) => select(e.target.value)}>
            {ids.map((id) => (
              <option key={id} value={id}>
                {user.grantProperties?.find((p) => p.id === id)?.name ?? id}
              </option>
            ))}
          </select>
        </label>
      )}
      <GuideLibrary key={user.id + property} property={property} api={api} />
    </main>
  );
}
