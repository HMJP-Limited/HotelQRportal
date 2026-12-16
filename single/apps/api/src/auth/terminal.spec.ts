import { it, expect } from 'vitest';
import { checkTerminal } from './terminal.js';
const outletId = '55555555-5555-4555-8555-555555555555';
const device = {
  platform: 'windows',
  status: 'approved',
  propertyId: 'hotel',
  terminal: { outletId, name: 'Bar', cash: false, printer: '', start: '/kds' },
};
const assigned = { propertyId: 'hotel', outletId };
it('permits the assigned account and enforces approval, outlet and property', () => {
  expect(checkTerminal(device, [assigned])).toEqual(device.terminal);
  for (const roles of [
    [],
    [{ propertyId: 'hotel' }],
    [{ ...assigned, propertyId: 'other' }],
    [assigned, { ...assigned, outletId: 'other' }],
  ]) {
    expect(() => checkTerminal(device, roles)).toThrow();
  }
  for (const change of [
    { status: 'blocked' },
    { status: 'pending' },
    { terminal: null },
    { terminal: { ...device.terminal, start: 'https://example.org' } },
  ]) {
    expect(() => checkTerminal({ ...device, ...change }, [assigned])).toThrow();
  }
});
