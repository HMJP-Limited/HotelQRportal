import { describe, expect, it } from 'vitest';
import { defaultDestination } from './default-destination.js';

describe('New assisted order destination', () => {
  it.each([
    'Restaurant',
    '  RESTAURANT  ',
    'Outside Pool Bar',
    'Inner Bar',
    'Inside Pool Bar',
    'Pool Bar Inside',
    '  OUTSIDE   POOL BAR ',
  ])('defaults %s to outlet pickup', (name) => {
    expect(defaultDestination(name)).toBe('pickup');
  });
  it.each(['Rooms', 'Palm Court', 'Inner Bar Annex', undefined])(
    'leaves %s unselected',
    (name) => {
      expect(defaultDestination(name)).toBe('');
    },
  );
});
