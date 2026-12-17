import { it, expect, vi } from 'vitest';
import { MobileAlerts } from './mobile-alerts.processor.js';
import { notifyMobile } from '../realtime/mobile-push.js';
vi.mock('../realtime/mobile-push.js', () => ({ notifyMobile: vi.fn() }));
it('limits five-minute alerts to outlets with unaccepted tickets, without replaying old jobs', async () => {
  const findMany = vi.fn().mockResolvedValue([{ outletId: 'pool' }]);
  const db = { order: { findMany } };
  const queue = { add: vi.fn() };
  const worker = new MobileAlerts(db as never, queue as never);
  await worker.onModuleInit();
  const now = Math.floor(Date.now() / 60000) * 60000;
  await worker.process({ id: 'repeat:job:' + (now - 3600000) } as never);
  expect(findMany).not.toHaveBeenCalled();
  await worker.process({ id: 'repeat:job:' + now } as never);
  expect(findMany.mock.calls[0]![0]).toMatchObject({
    distinct: ['outletId'],
    where: {
      status: 'placed',
      isSynthetic: false,
      kdsNotifiedAt: { gte: new Date(now - 360000), lt: new Date(now - 300000) },
    },
  });
  expect(notifyMobile).toHaveBeenCalledWith(db, 'pool', 'placed', undefined, undefined, true);
});
