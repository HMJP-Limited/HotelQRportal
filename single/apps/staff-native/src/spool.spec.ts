import { it, expect } from 'vitest';
import { Spool, retryTime } from './spool';
import { shiftTime, localTime, addDays } from './localShift';

it('prioritises preparation tickets without starving receipts or duplicating active jobs', async () => {
  const spool = new Spool(),
    log: string[] = [];
  let release!: () => void;
  const block = new Promise<void>((r) => {
    release = r;
  });
  const first = spool.enqueue('receipt', '0', () => block);
  const requests = (['receipt', 'kitchen', 'kitchen', 'kitchen', 'bar'] as const).map((route, i) =>
    spool.enqueue(route, String(i + 1), async () => {
      log.push(route);
    }),
  );
  await expect(spool.enqueue('receipt', '0', async () => {})).rejects.toThrow('Already queued');
  release();
  await Promise.all([first, ...requests]);
  expect(log).toEqual(['kitchen', 'bar', 'kitchen', 'receipt', 'kitchen']);
  expect(spool.busy).toBe(false);
});
it('continues past transport failures and caps recovery delays', async () => {
  const spool = new Spool();
  await expect(
    spool.enqueue('bar', '1', async () => {
      throw Error('paper');
    }),
  ).rejects.toThrow('paper');
  expect(await spool.enqueue('receipt', '2', async () => 123)).toBe(123);
  expect(retryTime(1, 0)).toBe(30000);
  expect(retryTime(40, 0)).toBe(600000);
});
it('converts hotel times independently of handset time and rolls a week across years', () => {
  const next = addDays('2026-12-29 08:15', 7);
  expect(next).toBe('2027-01-05 08:15');
  const utc = shiftTime(next, 'Africa/Lagos');
  expect(utc).toBe('2027-01-05T07:15:00.000Z');
  expect(localTime(utc, 'Africa/Lagos')).toBe(next);
});
it('rejects invalid dates and missing or ambiguous local hours', () => {
  for (const time of ['2026-03-08 02:30', '2026-11-01 01:30', '2026-02-30 15:10'])
    expect(() => shiftTime(time, 'America/New_York')).toThrow();
});
