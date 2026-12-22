import { createFileRoute, redirect } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { useWorkspaceScope } from '../lib/workspace-scope.js';
import { StoreBoard } from '../features/store-board.js';
import { QueryNotice } from '../features/operations/ui.js';
export const Route = createFileRoute('/management/inventory')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: Inventory,
});
function Inventory() {
  const user = currentUser()!;
  const query = useQuery({
    queryKey: ['stock-properties', user.id],
    queryFn: () =>
      api<{ id: string; name: string; inventory: boolean }[]>('/api/v1/staff/sku/properties'),
  });
  const choices = query.data?.filter((x) => x.inventory) ?? [];
  const [selected, choose] = useState(() => sessionStorage.getItem('stock-property') || '');
  const p = choices.find((x) => x.id === selected) ?? choices[0];
  useWorkspaceScope({ propertyId: p?.id, propertyName: p?.name });
  return (
    <main className="staff-page ops-workspace stock-board">
      <QueryNotice query={query} label="Inventory access" />
      {choices.length > 1 && (
        <select aria-label="Property" value={p?.id} onChange={(e) => choose(e.target.value)}>
          {choices.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      )}
      {p ? (
        <StoreBoard key={user.id + p.id} id={p.id} user={user.id} />
      ) : query.isSuccess ? (
        <p role="alert">No inventory access for this account.</p>
      ) : null}
    </main>
  );
}
