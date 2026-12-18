import { it, expect, vi } from 'vitest';
import { MobileAlerts } from './mobile-alerts.processor.js';
it('schedules supervisor checks once a minute and discards stale jobs', async () => {
  const db = { $executeRaw: vi.fn() };
  const queue = { add: vi.fn() };
  const worker = new MobileAlerts(db as never, queue as never);
  await worker.onModuleInit();
  expect(queue.add).toHaveBeenCalledWith(
    'review',
    {},
    expect.objectContaining({ repeat: { every: 60000 } }),
  );
  await worker.process({ id: 'repeat:job:' + (Date.now() - 3600000) } as never);
  expect(db.$executeRaw).not.toHaveBeenCalled();
});
