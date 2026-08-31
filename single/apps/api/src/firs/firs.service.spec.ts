import { describe, expect, it } from 'vitest';
import { allocateTaxExclusive } from './firs.service.js';

describe('FIRS invoice allocation', () => {
  it('allocates tax-exclusive totals exactly across rounding-sensitive lines', () => {
    const inclusive = [101, 101, 101];
    const allocated = allocateTaxExclusive(inclusive, 282, 303);

    expect(allocated).toEqual([94, 94, 94]);
    expect(allocated.reduce((sum, value) => sum + value, 0)).toBe(282);
    expect(inclusive.map((value, index) => value - allocated[index]!)).toEqual([7, 7, 7]);
  });

  it('uses deterministic index order for equal remainders and handles free lines', () => {
    expect(allocateTaxExclusive([1, 1, 1], 2, 3)).toEqual([1, 1, 0]);
    expect(allocateTaxExclusive([0, 0], 0, 0)).toEqual([0, 0]);
  });

  it('rejects totals that do not match their lines', () => {
    expect(() => allocateTaxExclusive([100, 50], 140, 149)).toThrow(
      'Invalid invoice allocation totals',
    );
  });
});
