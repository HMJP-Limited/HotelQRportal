import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { ZodValidationPipe } from './zod-validation.pipe.js';

describe('bounded request validation', () => {
  it('rejects oversized collections before Zod can allocate validation issues', () => {
    const schema = z.array(z.number()).max(500),
      parse = vi.spyOn(schema, 'parse');
    expect(() => new ZodValidationPipe(schema).transform(Array(1001).fill('bad'))).toThrow();
    expect(parse).not.toHaveBeenCalled();
  });
  it('rejects deep and cyclic structures without recursion', () => {
    const pipe = new ZodValidationPipe(z.unknown());
    let nested: unknown = {};
    for (let i = 0; i < 34; i++) nested = { nested };
    expect(() => pipe.transform(nested)).toThrow();
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(() => pipe.transform(cycle)).toThrow();
  });
  it('retains ordinary validation and bounds error response details', () => {
    const pipe = new ZodValidationPipe(z.array(z.string().uuid()).max(500));
    expect(pipe.transform(['11111111-1111-4111-8111-111111111111'])).toHaveLength(1);
    try {
      pipe.transform(Array(500).fill('bad'));
    } catch (error) {
      expect(
        (error as { getResponse(): { error: { details: unknown[] } } }).getResponse().error.details,
      ).toHaveLength(20);
      return;
    }
    throw new Error('Expected invalid UUID rejection');
  });
});
