import { it, expect } from 'vitest';
import { orderClock, ticketClock } from './bill-balance.js';
const early = new Date('2026-12-29T22:45:00Z'),
  late = new Date('2026-12-30T01:01:01Z');
const order = {
  currency: 'NGN',
  totalMinor: 500,
  status: 'delivered',
  paymentMethod: 'manual_pos',
  payments: [],
  cashCollections: [],
  cashPayouts: [],
  managerActions: [],
  pmsPostings: [],
};
const payment = {
  currency: 'NGN',
  amountMinor: 300,
  refundedAmountMinor: 0,
  paidAt: early,
  capturedAt: late,
  provider: 'hotel_manual',
  createdAt: late,
};
it('does not turn a room posting into an actual payment', () => {
  expect(orderClock(order)).toMatchObject({ paidAt: null, clockState: 'Not paid' });
  expect(
    orderClock({ ...order, pmsPostings: [{ amountMinor: 500, updatedAt: late }] }),
  ).toMatchObject({ postedAt: late, paidAt: null });
});
it('shows partial until settled and uses actual last payment across tenders', () => {
  expect(orderClock({ ...order, payments: [payment] })).toMatchObject({
    paidAt: early,
    clockState: 'Partial',
  });
  const result = ticketClock({
    ...order,
    payments: [payment],
    cashCollections: [{ amountMinor: 200, collectedAt: late }],
  });
  expect(result).toMatchObject({ paidAt: late, clockState: 'Paid' });
  expect(result).not.toHaveProperty('payments');
  expect(result).not.toHaveProperty('cashCollections');
});
it('ignores other currencies and does not infer provider payment from checkout creation', () => {
  expect(orderClock({ ...order, payments: [{ ...payment, currency: 'USD' }] })).toMatchObject({
    paidAt: null,
    clockState: 'Not paid',
  });
  expect(
    orderClock({
      ...order,
      payments: [{ ...payment, provider: 'paystack', paidAt: null, capturedAt: null }],
    }).paidAt,
  ).toBeNull();
  expect(orderClock({ ...order, payments: [{ ...payment, paidAt: null }] }).paidAt).toEqual(late);
});
