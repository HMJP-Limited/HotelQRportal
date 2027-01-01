import { it, expect, vi } from 'vitest';
import type { Job } from 'bullmq';
import { PrinterProcessor } from './printer.processor.js';
import { PrinterScheduler } from './printer.scheduler.js';

it('checks payments every half second and wakes the kitchen and gateway only on acceptance', async () => {
  const add = vi.fn();
  await new PrinterScheduler({ add } as never).onModuleInit();
  expect(add).toHaveBeenCalledWith(
    'accept-paid-kitchen',
    {},
    expect.objectContaining({ repeat: { every: 500 } }),
  );
  const emitOrderUpdated = vi.fn();
  const acceptPayments = vi.fn();
  const enqueueEligible = vi.fn().mockResolvedValue(1);
  const hasPendingPrint = vi.fn().mockResolvedValue(false);
  const dispatchPending = vi.fn();
  const worker = new PrinterProcessor(
    { acceptPayments, enqueueEligible, dispatchPending, hasPendingPrint } as never,
    { emitOrderUpdated } as never,
  );
  const job = { name: 'accept-paid-kitchen', data: {} } as Job;
  await worker.process(job);
  expect(enqueueEligible).not.toHaveBeenCalled();
  expect(dispatchPending).not.toHaveBeenCalled();
  acceptPayments.mockImplementationOnce((notify) => notify('restaurant', 'order'));
  await worker.process(job);
  expect(emitOrderUpdated).toHaveBeenCalledWith('restaurant', {
    id: 'order',
    outletId: 'restaurant',
  });
  expect(dispatchPending).toHaveBeenCalledTimes(1);
  hasPendingPrint.mockResolvedValueOnce(true);
  await worker.process(job);
  expect(dispatchPending).toHaveBeenCalledTimes(2);
  expect(enqueueEligible).toHaveBeenCalledTimes(1);
});
