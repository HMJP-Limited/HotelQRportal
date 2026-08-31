import { describe, expect, it } from 'vitest';
import { isValidOrderTransition } from './order.service.js';

describe('FR-OL-002 order lifecycle', () => {
  it('allows the documented happy path', () => {
    const path = [
      'placed',
      'accepted',
      'preparing',
      'ready',
      'out_for_delivery',
      'delivered',
      'completed',
    ];

    for (let index = 0; index < path.length - 1; index += 1) {
      expect(isValidOrderTransition(path[index]!, path[index + 1]!)).toBe(true);
    }
  });

  it('rejects backward and terminal transitions', () => {
    expect(isValidOrderTransition('ready', 'preparing')).toBe(false);
    expect(isValidOrderTransition('cancelled', 'accepted')).toBe(false);
  });
});
