import { useState } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { currentUser } from '../lib/auth.js';
import { useWorkspaceScope } from '../lib/workspace-scope.js';
import { useSkuProperties } from '../lib/sku-properties.js';
import { storePage } from '../lib/store-pages.js';
import { StoreBoard } from './store-board.js';
import { QueryNotice } from './operations/ui.js';

export function Inventory() {
  const user = currentUser()!;
  const query = useSkuProperties(user.id);
  const page = storePage(useRouterState({ select: (s) => s.location.pathname }));
  const choices = query.isSuccess ? query.data.filter((p) => p.inventory) : [];
  const key = 'stock-property.' + user.id;
  const [selected, choose] = useState(
    () =>
      new URLSearchParams(window.location.search).get('propertyId') ||
      '' ||
      sessionStorage.getItem(key) ||
      '',
  );
  const p = choices.find((x) => x.id === selected) ?? choices[0];
  useWorkspaceScope({ propertyId: p?.id, propertyName: p?.name });
  if (!page) return null;
  return (
    <main className="staff-page ops-workspace stock-board" data-store={page.id}>
      <QueryNotice query={query} label="Inventory access" />
      {choices.length > 1 && (
        <label className="store-property">
          Hotel
          <select
            aria-label="Property"
            value={p?.id}
            onChange={(e) => {
              choose(e.target.value);
              sessionStorage.setItem(key, e.target.value);
            }}
          >
            {choices.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {p ? (
        <StoreBoard key={user.id + p.id + page.id} id={p.id} user={user.id} page={page} />
      ) : query.isSuccess ? (
        <p role="alert">No inventory access for this account.</p>
      ) : null}
    </main>
  );
}
