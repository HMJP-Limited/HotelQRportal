import { it, expect } from 'vitest';
import { clashes, scenario } from './stay-scenario';
import { proposals } from './room-migration';
import { rehearsalTotal } from './reception-practice';
it('preserves the room identity and blocks unavailable or ambiguous mapping', () => {
  const room = {
    id: 'qr',
    number: '1',
    legacy: null,
    capacity: null,
    category: null,
    floor: null,
    wing: null,
    section: null,
    retired: false,
    promised: false,
    occupied: false,
  };
  const group = [{ code: 'A', capacity: 2 }];
  const choice = { qr: { capacity: '2', category: 'A' } };
  expect(proposals([room], group, {})[0].reason).toBe('Choose category');
  expect(proposals([room], group, choice)[0]).toMatchObject({ reason: 'Ready', r: { id: 'qr' } });
  expect(proposals([room, room], group, choice)[0].reason).toBe('Duplicate room');
  expect(proposals([{ ...room, occupied: true }], group, choice)[0].reason).toBe(
    'Check existing stay',
  );
});
it('models arrivals and rejects overselling and ambiguous quotes', () => {
  expect(scenario(100, 10, 8, 1, 1, 50, 10, 20)).toMatchObject({ gross: 830, occupancy: '60.0' });
  expect(scenario(100, 1, 2, 0, 0, 0, 0, 0)).toBeUndefined();
  const b = {
    name: 'a',
    start: '2026-12-31',
    end: '2027-01-01',
    weekdays: [4],
    priority: 1,
    minStay: 1,
  };
  expect(clashes([b, b], [b.start])[0]).toContain('equal priority');
  expect(clashes([], [b.start])[0]).toContain('no matching');
});
it('clears the training folio', () => expect(rehearsalTotal(15)).toBe(0));
