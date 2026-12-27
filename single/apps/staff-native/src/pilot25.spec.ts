import { expect, it } from 'vitest';
import { sections, sectionOf, requestBody, department } from './pilot25';
it('applies channel order, outlet defaults and visible menus after refresh', () => {
  const menu = {
    items: [{ menuSection: 'drinks' as const }, { serviceType: 'towels' }],
    posMenus: {
      order: ['food', 'drinks', 'services'] as ('food' | 'drinks' | 'services')[],
      initial: 'drinks' as const,
      hideEmpty: true,
    },
  };
  expect(sections(menu, 'food')).toEqual({ tabs: ['drinks', 'services'], active: 'drinks' });
  menu.posMenus.order = ['services'];
  expect(sections(menu, 'drinks').active).toBe('services');
  expect(sectionOf({ sku: 'TDH-RED-094' })).toBe('drinks');
  expect(sectionOf({ serviceType: 'spa', menuSection: 'food' })).toBe('services');
});
it('requires location, service details, quantities and a future spa time', () => {
  const start = Date.now(),
    time = new Date(start + 3600000).toISOString();
  expect(() => requestBody('towels', 'pickup', '', '2', '')).toThrow();
  expect(() => requestBody('towels', 'room/1', '', '0', '')).toThrow();
  expect(() => requestBody('spa', 'table/2', 'Massage', '', '')).toThrow();
  expect(() => requestBody('concierge', 'table/2', '', '', '')).toThrow();
  expect(requestBody('spa', 'room/5', 'Massage', '', time, start).request.requestedFor).toEqual(
    time,
  );
  expect(requestBody('towels', 'room/4', '', '2', '').request.quantity).toBe(2);
  expect(department('towels')).toBe('Housekeeping');
  expect(department('housekeeping', '[Maintenance] Tap')).toBe('Maintenance');
});

it.each(['laundry', 'maintenance'])('recognises %s when no note is present', (type) => {
  expect(department(type).toLowerCase()).toBe(type);
  expect(sectionOf({ serviceType: type })).toBe('services');
});
