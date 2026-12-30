import { it, expect } from 'vitest';
import { draftNumbers } from '../../../packages/report-ui/src/commission-tools';
it('skips existing, pending and supplied personnel numbers', () => {
  expect(draftNumbers(['\tAda', 'EMP-003\tJo', '\tSam'], 0, 'emp-', '001', ['emp-001'])).toEqual([
    'EMP-002\tAda',
    'EMP-003\tJo',
    'EMP-004\tSam',
  ]);
  expect(() => draftNumbers(['Ada'], 0, '=', '001', [])).toThrow();
});
import { syncPunches } from '../../../packages/report-ui/src/commission-tools';
import { vi } from 'vitest';
it('holds rejected records and submits independent punches without clearing failures', async () => {
  vi.stubGlobal('navigator', { onLine: true });
  try {
    expect(
      await syncPunches(['a', 'b'], async (x) => {
        if (x === 'a') throw Error();
      }),
    ).toEqual({ submitted: 1, held: 1 });
  } finally {
    vi.unstubAllGlobals();
  }
});
