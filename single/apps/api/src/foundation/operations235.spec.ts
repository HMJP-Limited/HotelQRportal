import { it, expect } from 'vitest';
import type { Data } from './model.js';
const row = (kind: string, fields: Data = {}, id = 'e') => ({ kind, id, fields });
import { launchSteps } from './workforce-launch.js';
it('keeps incomplete setup blocked and reopens expired checks', () => {
  const a = [
    row('LaunchStep', {
      launchTask: 'Opening balances',
      verifiedThrough: '2026-01-01',
      milestoneStatus: 'Completed',
    }),
  ];
  expect(launchSteps(a, '2026-01-01')[5].next).toBe('Complete');
  expect(launchSteps(a, '2026-01-02')[5].progress).toBe('0%');
});
