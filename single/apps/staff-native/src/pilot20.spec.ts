import { it, expect } from 'vitest';
import { reminderPriority } from './release';
import { cacheSettings } from './printing';
it('limits the urgency boost so old work takes priority', () => {
  const score = (type: string, time: number) => reminderPriority({ type, time }, 600000, 60000);
  expect(score('payment', 120000)).toBeGreaterThan(score('ready', 120000));
  expect(score('placed', 0)).toBeGreaterThan(score('payment', 120000));
});
it('allows a station to keep a hundred recent documents without extending retention', () => {
  expect(cacheSettings({ limit: 100, hours: 48 })).toEqual({ limit: 100, hours: 8 });
});
