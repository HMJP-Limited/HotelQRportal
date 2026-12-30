import { it, expect } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { calculateCycle } from './period-pay.js';
import { checkProof } from './station-proof.js';
import { quote } from './treasury-rehearsal.js';
import type { Entry } from './pay-engine.js';
it('verifies signatures and geofences for the signed-in employee', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const station = {
    stationKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    latitude: '6',
    longitude: '3',
    activation: 'Live',
    radius: '50',
  };
  const data = {
    captured: String(Date.now()),
    direction: 'IN',
    latitude: '6',
    longitude: '3',
    accuracy: '12',
    reference: 'event',
  };
  const proof = sign('sha256', Buffer.from(JSON.stringify(['e', ...Object.values(data)])), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64');
  const event = { ...data, proof };
  checkProof(station, event, 'e');
  expect(() => checkProof({ ...station, latitude: '8' }, event, 'e')).toThrow();
  expect(() => checkProof(station, event, 'other')).toThrow();
  expect(() => checkProof({ ...station, activation: 'Paused' }, event, 'e')).toThrow();
});
it.each([
  ['Daily', '01'],
  ['Weekly', '07'],
  ['Fortnightly', '14'],
  ['Monthly', '31'],
])('pays a split shift once per day for %s', (frequency, end) => {
  const rows: Entry[] = [
    {
      kind: 'Cycle',
      id: 'a',
      fields: { period: '2026-01', start: '2026-01-01', end: '2026-01-' + end, frequency },
    },
    { kind: 'Employee', id: 'b', fields: { number: 'QA' } },
    ...['08', '12'].map((hour, i) => ({
      id: hour,
      kind: 'Time',
      fields: {
        employee: 'b',
        arrival: '2026-01-01T' + hour + ':00',
        departure: '2026-01-01T' + (i ? '14' : '10') + ':00',
        breakMinutes: '0',
      },
    })),
  ];
  const v = {
    employee: 'b',
    cycleId: 'a',
    hourlyRate: '1000',
    amount: '100',
    otherDeductions: '50',
    payBasis: 'Worked days',
  };
  expect(calculateCycle(rows, v).details.net).toBe('1050.00');
  expect(calculateCycle(rows, { ...v, payBasis: 'Approved hours' }).details.net).toBe('4050.00');
  expect(() => calculateCycle([...rows, { id: 'c', kind: 'CyclePay', fields: v }], v)).toThrow();
});
it('charges per payable transfer and reports shortfall', () =>
  expect(quote([0, 10000, 20000], 100, 100, 30000)).toEqual({
    required: '305.00',
    fees: '5.00',
    shortfall: '5.00',
  }));
