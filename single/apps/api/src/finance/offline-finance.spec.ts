import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { offlineBatch } from './offline-finance.controller.js';

const now = Date.now();
const entry = {
  id: randomUUID(),
  at: now,
  order: null,
  request: randomUUID(),
  method: 'cash_on_delivery',
  amount: 12000,
  revision: 1,
  tendered: 13000,
  reference: null,
};
const shift = {
  id: randomUUID(),
  day: randomUUID(),
  date: '2026-12-21',
  shift: null,
  opened: now - 20000,
  closed: now + 20000,
  baseline: 0,
  opening: 0,
  counted: 12000,
  entries: [entry],
};
it('requires a valid day, a consistent starting float and unique in-shift bills', () => {
  expect(offlineBatch.safeParse(shift).success).toBe(true);
  for (const change of [
    { day: null },
    { baseline: 1 },
    { closed: now - 5 },
    { entries: [entry, { ...entry, id: randomUUID() }] },
    { entries: [entry, { ...entry, request: randomUUID() }] },
  ])
    expect(offlineBatch.safeParse({ ...shift, ...change }).success).toBe(false);
});
it('validates full cash tender, a single bill source and electronic evidence separately', () => {
  const allowed = (patch: Record<string, unknown>) =>
    offlineBatch.safeParse({ ...shift, entries: [{ ...entry, ...patch }] }).success;
  for (const patch of [
    { tendered: 11999 },
    { amount: 0 },
    { amount: 100.01 },
    { request: null },
    { order: randomUUID() },
    { method: 'manual_pos' },
    { method: 'manual_transfer', tendered: null },
    { reference: 'WIRE-01' },
    { locked: false },
  ])
    expect(allowed(patch)).toBe(false);
  expect(allowed({ tendered: null, method: 'manual_pos', reference: 'TILL-012' })).toBe(true);
});
