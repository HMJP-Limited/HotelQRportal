import { createFileRoute, redirect } from '@tanstack/react-router';
import { useState } from 'react';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { useWorkspaceScope } from '../lib/workspace-scope.js';
import { useControlHotels } from '../lib/hotel-controls.js';
import { HotelControls } from '../features/hotel-controls.js';
import { QueryNotice } from '../features/operations/ui.js';

export const Route = createFileRoute('/management/hotel-controls')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: Controls,
});
function Controls() {
  const user = currentUser()!;
  const hotels = useControlHotels(user.id);
  const params = new URLSearchParams(window.location.search);
  const target = params.get('reception');
  const [hotel, choose] = useState(target ?? '');
  const property = hotel ? hotels.data?.find((x) => x.id === hotel) : hotels.data?.[0];
  useWorkspaceScope({ propertyId: property?.id, propertyName: property?.name });
  return (
    <main className="staff-page ops-workspace hctrl">
      <QueryNotice query={hotels} label="Hotel controls" />
      {hotels.isSuccess && property && (
        <>
          {hotels.data.length > 1 && (
            <label>
              Property
              <select value={property.id} onChange={(e) => choose(e.target.value)}>
                {hotels.data.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <HotelControls
            key={property.id + user.id}
            hotel={property.id}
            user={user.id}
            initialArea={target ? 'Reservations' : undefined}
            initialAction={
              property.id === target
                ? { kind: params.get('operation') || '', booking: params.get('booking') || '' }
                : undefined
            }
          />
        </>
      )}
      {hotels.isSuccess && !property && (
        <p role="alert">Your account has no hotel control duties.</p>
      )}
    </main>
  );
}
