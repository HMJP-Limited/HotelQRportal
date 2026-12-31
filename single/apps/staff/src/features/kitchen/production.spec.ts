import { expect, it } from 'vitest';
import { production } from './production';
import type { Ticket, TicketItem } from './types';
it('counts delayed, blocked work by station and excludes completed, cancelled and service lines', () => {
  const ticket = { placedAt: new Date(0).toISOString() } as Ticket;
  const item = {
    outletMenuItemId: '1',
    quantity: 2,
    status: 'pending',
    menuItemSnapshot: { name: 'Soup' },
    outletMenuItem: { kitchenStation: 'hot', availability86s: [{ id: '1', reason: null }] },
  } as TicketItem;
  const lines = production(
    [
      {
        ticket,
        items: [
          item,
          { ...item, status: 'cancelled' },
          { ...item, status: 'done' },
          { ...item, menuItemSnapshot: { serviceType: 'room' } },
          {
            ...item,
            outletMenuItemId: '2',
            outletMenuItem: { kitchenStation: 'cold', availability86s: [] },
          },
        ],
      },
      { ticket: { ...ticket, placedAt: new Date(60000).toISOString() }, items: [item] },
    ],
    1800000,
  );
  expect(lines).toEqual(
    expect.arrayContaining([
      { station: 'hot', name: 'Soup', units: 4, blocked: 4, late: 2 },
      { station: 'cold', name: 'Soup', units: 2, blocked: 0, late: 2 },
    ]),
  );
});
