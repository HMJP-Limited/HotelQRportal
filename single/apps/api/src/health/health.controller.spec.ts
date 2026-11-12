import type { PrismaClient } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HealthController } from './health.controller.js';

afterEach(() => vi.useRealTimers());

describe('database-backed readiness', () => {
  it('reports ready only after the database responds', async () => {
    const query = vi.fn().mockResolvedValue([{ result: 1 }]);
    const health = new HealthController({ $queryRaw: query } as unknown as PrismaClient);
    await expect(health.ready()).resolves.toEqual({ status: 'ready' });
    expect(query).toHaveBeenCalledOnce();
  });

  it('returns unavailable without exposing connection details', async () => {
    const health = new HealthController({
      $queryRaw: vi.fn().mockRejectedValue(new Error('private-database-host:5432')),
    } as unknown as PrismaClient);
    await expect(health.ready()).rejects.toMatchObject({
      status: 503,
      message: 'Database is unavailable',
    });
    expect(health.check().status).toBe('ok');
  });

  it('bounds a stalled database probe and clears the timer', async () => {
    vi.useFakeTimers();
    const health = new HealthController({
      $queryRaw: vi.fn(() => new Promise(() => {})),
    } as unknown as PrismaClient);
    const result = expect(health.ready()).rejects.toMatchObject({ status: 503 });
    await vi.advanceTimersByTimeAsync(3000);
    await result;
    expect(vi.getTimerCount()).toBe(0);
  });
});
