import { describe, expect, it, vi } from 'vitest';
import { parseOfflineQueue, replayOfflineQueue, serializeOfflineQueue } from './offline-queue.js';
import type { OfflineOperation } from './offline-queue.js';

const operation = (id: string) => ({
  id,
  path: `/orders/${id}`,
  method: 'PATCH',
  body: { status: 'ready' },
  queuedAt: '2026-09-01T00:00:00.000Z',
});

describe('KDS offline action queue', () => {
  it('rejects malformed storage and caps retained actions', () => {
    expect(parseOfflineQueue('{broken')).toEqual([]);
    const queue = Array.from({ length: 105 }, (_, index) => operation(String(index)));
    expect(parseOfflineQueue(serializeOfflineQueue(queue))).toHaveLength(100);
    expect(parseOfflineQueue(serializeOfflineQueue(queue))[0]!.id).toBe('5');
  });

  it('replays in order and keeps the failed operation plus its tail', async () => {
    const execute = vi.fn(async (item: OfflineOperation) => {
      if (item.id === '2') throw new Error('offline again');
    });
    await expect(
      replayOfflineQueue([operation('1'), operation('2'), operation('3')], execute),
    ).resolves.toEqual({ completed: 1, remaining: [operation('2'), operation('3')] });
    expect(execute.mock.calls.map(([item]) => item.id)).toEqual(['1', '2']);
  });
});
