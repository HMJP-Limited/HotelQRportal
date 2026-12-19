import { it, expect } from 'vitest';
import { recoveryHint } from './release';
import { translate } from './i18n';
it('provides actionable recovery for each type of conflict', () => {
  expect(recoveryHint('price changed')).toContain('prices');
  expect(recoveryHint('low stock')).toContain('stock');
  expect(recoveryHint('closed shift')).toContain('supervisor');
  expect(recoveryHint('unknown')).toContain('Do not collect');
});
it('localizes critical station and printer actions', () => {
  for (const lang of ['pcm', 'ar', 'fr'] as const)
    for (const button of [
      'Send Firebase test',
      'Post count',
      'Scan another code',
      'Test primary',
      'Record completion',
      'Approve batch',
      'Shared investigation',
      'Order activity timeline',
    ])
      expect(translate(button, lang)).not.toBe(button);
});
