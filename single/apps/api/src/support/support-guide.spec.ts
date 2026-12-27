import { describe, expect, it, vi } from 'vitest';
import { guide, supportReply } from './support-guide.js';

describe('staff support built-in guide', () => {
  it.each([
    ['How do I reprint a receipt?', 'print'],
    ['How do I void an order?', 'void'],
    ['How do I convert an executive order?', 'executive'],
    ['How do I collect the outstanding payment?', 'payment'],
  ] as const)('returns local guidance when AI cannot answer %s', async (message, topic) => {
    const result = await supportReply(message, async () => undefined);
    expect(result).toEqual({
      topic,
      source: 'guide',
      answer: guide.find((entry) => entry.id === topic)?.answer,
    });
  });

  it('returns the matched guide at the deadline even if the AI lookup remains pending', async () => {
    const controller = new AbortController();
    const lookup = vi.fn(() => new Promise<undefined>(() => undefined));
    const result = supportReply('How do I void an order?', lookup, controller.signal);
    controller.abort();
    await expect(result).resolves.toMatchObject({
      topic: 'void',
      source: 'guide',
      answer: expect.stringContaining('Request void'),
    });
    expect(lookup).toHaveBeenCalledOnce();
  });

  it('keeps the guide available after an unexpected routing error', async () => {
    await expect(
      supportReply('How do I convert an executive order?', async () => {
        throw new Error('test routing failure');
      }),
    ).resolves.toMatchObject({ topic: 'executive', source: 'guide' });
  });
});
