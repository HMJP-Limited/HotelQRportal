import { it, expect } from 'vitest';
import {
  popular,
  recordSales,
  tillLayout,
  nextStops,
  overlappingCounts,
  workSummary,
} from './pilot23';
import { Spool } from './spool';
import { translate } from './i18n';
import { printerGuide } from './pilot22';

it('runs distinct lanes while serializing each route and rejecting duplicate keys', async () => {
  const spool = new Spool(true);
  const events: string[] = [];
  let resume!: () => void;
  const wait = new Promise<void>((r) => {
    resume = r;
  });
  const first = spool.enqueue('receipt', '1', async () => {
    events.push('first');
    await wait;
  });
  const last = spool.enqueue('receipt', '2', async () => {
    events.push('last');
  });
  await spool.enqueue('bar', '3', async () => events.push('bar'));
  await expect(spool.enqueue('bar', '1', async () => {})).rejects.toThrow();
  expect(events).toEqual(['first', 'bar']);
  expect(spool.busy).toBe(true);
  resume();
  await Promise.all([first, last]);
  expect(events).toEqual(['first', 'bar', 'last']);
  expect(spool.busy).toBe(false);
});
it('uses calibrated width while checking the physical roll', () => {
  const label = 'Online · ESC/POS · 80 mm · 512 dots';
  expect(printerGuide(label, '80mm', 'No backup').profile).toContain('512 dots');
  expect(printerGuide(label.replace('512', '580'), '80mm', '').eligible).toBe(false);
  expect(printerGuide(label, '80mm', 'Offline').eligible).toBe(false);
});
it('reserves basket width and adapts at large font scales', () => {
  expect(tillLayout(1024, 768, 1, true, false, true)).toMatchObject({
    columns: 4,
    side: 320,
    landscape: true,
  });
  expect(tillLayout(1024, 768, 1.5, true, false, true).landscape).toBe(false);
  expect(tillLayout(320, 640, 2, false, false, false).columns).toBe(1);
});
it('prioritises assigned stops then recommended unclaimed work', () => {
  const mine = { claimedByStaff: 'me', routeRank: 3 },
    another = { claimedByStaff: 'you', recommendedForCurrentRunner: true },
    free = { recommendedForCurrentRunner: true };
  expect(nextStops([free, another, mine], 'me')).toEqual([mine]);
  expect(nextStops([free, another], 'me')).toEqual([free]);
  expect(
    workSummary([{ status: 'accepted', placedAt: new Date(1000).toISOString() }], 121000).oldest,
  ).toBe(2);
});
it('bounds favourites and counts one sale per product per order', () => {
  const history = recordSales([['b'], ...Array(60).fill([])], ['a', 'a', 'b']);
  expect(history).toHaveLength(50);
  expect(popular(history)).toEqual(['b', 'a']);
});
it('shows stock conflicts even if only the server revision changed', () => {
  const row = { id: 'a', source: 'shared', revision: 3, expected: 2, quantity: 4 };
  expect(overlappingCounts([row], [row])).toEqual([]);
  expect(overlappingCounts([row], [{ ...row, revision: 4 }])).toHaveLength(1);
});
it('localises the new operational controls', () => {
  for (const locale of ['ar', 'fr', 'pcm'] as const)
    for (const key of [
      'Test primary',
      'Notification health',
      'Review payments',
      'Calibrate backup',
      'Frequently sold',
    ])
      expect(translate(key, locale)).not.toBe(key);
});
