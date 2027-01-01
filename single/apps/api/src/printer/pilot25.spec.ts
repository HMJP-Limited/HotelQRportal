import { expect, it } from 'vitest';
import { defaults, splitTickets } from './routes.js';
import { renderEscPosTicket } from './printer.service.js';

it('never sends paid services to KOT or BOT and requires an explicit departmental route', () => {
  const items = ['food', 'bar', 'towels', 'concierge', 'spa'].map((kind, i) => ({
    outletMenuItem: { kitchenStation: i === 1 ? 'bar' : 'hot' },
    menuItemSnapshot: { serviceType: i >= 2 ? kind : null },
  }));
  const routes = { ...defaults, kitchen: 'chef', bar: 'drinks' };
  expect(splitTickets(items, routes).map((t) => t.lines)).toEqual([[items[0]], [items[1]]]);
  const stations = ['housekeeping', 'reception', 'spa'].map((station) => ({
    station,
    printer: station + '-01',
  }));
  expect(splitTickets(items, { ...routes, stations }).map((g) => g.printer)).toEqual([
    'chef',
    'drinks',
    'housekeeping-01',
    'reception-01',
    'spa-01',
  ]);
  const paper = renderEscPosTicket({
    department: 'housekeeping',
    number: '1',
    destination: 'Room 20',
    outletName: 'Rooms',
    placedAt: new Date(),
    notes: null,
    items: [{ name: 'Fresh towels', quantity: 2, allergens: [], modifiers: [], notes: null }],
  }).toString();
  expect(paper).toContain('HOUSEKEEPING SERVICE TICKET');
  expect(paper).not.toContain('KITCHEN ORDER');
});

it.each(['laundry', 'maintenance'])('keeps %s off the default kitchen route', (department) => {
  const items = [
    { outletMenuItem: { kitchenStation: 'hot' }, menuItemSnapshot: { serviceType: department } },
  ];
  const routes = { ...defaults, enabled: true, kitchen: 'chef' };
  expect(splitTickets(items, routes)).toHaveLength(0);
  expect(
    splitTickets(items, { ...routes, stations: [{ station: department, printer: 'service' }] }),
  ).toEqual([expect.objectContaining({ printer: 'service', lines: items })]);
});

import { Routes } from './routes.js';
it('keeps stations exclusive and routes kitchen lines without changing bar or service fallback', () => {
  const row = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Grill',
    stations: ['hot'],
    printer: 'grill',
  };
  const config = { ...defaults, kitchens: [row], bar: 'bar', kitchen: 'default' };
  expect(
    Routes.safeParse({
      ...config,
      kitchens: [row, { ...row, id: '22222222-2222-4222-8222-222222222222', name: 'second' }],
    }).success,
  ).toBe(false);
  const items = ['hot', 'cold', 'bar'].map((kitchenStation) => ({
    outletMenuItem: { kitchenStation },
  }));
  expect(splitTickets(items, Routes.parse(config)).map((g) => g.printer)).toEqual([
    'grill',
    'default',
    'bar',
  ]);
});
