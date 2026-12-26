import { expect, it } from 'vitest';
import { checkSheet } from './inventory-sheet.js';

const items = [
  { sku: 'WATER', name: 'Still water', unit: 'bottle', cost: null },
  { sku: 'LAGER', name: 'Lager', unit: 'bottle', cost: 900 },
];
const day = '2026-12-26';
it('reads money in minor units and keeps entered base quantities', () => {
  const opening = checkSheet('water,3,0.29,b1,2027-01-01\nLAGER,2,12.50,b2,', items, true, day);
  expect(opening.total).toBe(2587);
  expect(checkSheet('WATER\t1\t101.02', items, false, day).rows[0]!.minor).toBe(10102);
});
it.each([
  'WATER,1,',
  'WATER,1,0',
  'WATER,1,1.009',
  'water,1,1\nWATER,1,1',
  'UNKNOWN,1,1',
  'WATER,1,=A1',
  'WATER,2,10',
  'WATER,1,1,extra',
])('rejects an unsafe cost sheet %s', (row) => {
  expect(() => checkSheet(row, items, false, day)).toThrow();
});
it.each([
  'WATER,0,1,b',
  'WATER,1,1,',
  'WATER,1,1,b,2026-12-25',
  'WATER,1,1,b,2027-02-30',
  'WATER,1.2,1,b',
  'WATER,90000000,100,b',
])('rejects invalid opening %s', (row) => {
  expect(() => checkSheet(row, items, true, day)).toThrow();
});
