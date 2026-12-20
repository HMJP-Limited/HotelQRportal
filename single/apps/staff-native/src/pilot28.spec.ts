import { it, expect } from 'vitest';
import { translate } from './i18n';
import {
  balance,
  canCheck,
  jobLabel,
  serviceCopies,
  serviceReceipt,
  type TicketJob,
} from './pilot28';
const sample: TicketJob = {
  job: 'copy',
  requestId: 'ticket',
  original: false,
  ordinal: 2,
  team: 'bar',
  station: 'Front',
  created: '',
  state: 'submitted',
  canReview: true,
};
it('uses a single system document and validates the thermal copy count', () => {
  expect(serviceCopies(true, 3)).toBe(1);
  expect(serviceCopies(false, 3)).toBe(3);
  for (const n of [0, 1.5, 4, NaN]) expect(() => serviceCopies(false, n)).toThrow();
});
it('keeps legacy and non-department outcomes separate', () => {
  const r = { id: 'job', route: 'dept-bar', ref: 'ticket' };
  expect(serviceReceipt(r)).toEqual({});
  expect(serviceReceipt({ ...r, tracked: true })).toEqual({ request: 'ticket' });
  expect(serviceReceipt({ ...r, tracked: true, route: 'kitchen' })).toEqual({});
});
it('requires evidence and authorization for final reconciliation', () => {
  expect(canCheck(sample)).toBe(true);
  expect(jobLabel(sample)).toContain('Check paper');
  expect(canCheck({ ...sample, canReview: false })).toBe(false);
  for (const state of ['confirmed', 'missing']) expect(canCheck({ ...sample, state })).toBe(false);
});
it('deducts refunds and payouts, leaving PMS postings separate', () => {
  expect(
    balance({
      id: 'o',
      number: 'n',
      teams: 'bar',
      currency: 'NGN',
      services: '250',
      total: 1000,
      cash: '500',
      captured: '500',
      refunds: '80',
      payouts: '20',
      postings: 'posted 100',
    }),
  ).toEqual({ net: 900, difference: 100 });
});
it('localizes printer review and readiness prompts', () => {
  for (const l of ['pcm', 'fr', 'ar'] as const)
    for (const k of [
      'Print control centre',
      'Service ledger',
      'Offline readiness',
      'Paper confirmed',
      'Preview ticket',
    ])
      expect(translate(k, l)).not.toBe(k);
});
