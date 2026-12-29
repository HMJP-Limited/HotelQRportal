import { it, expect } from 'vitest';
import { rehearsal, outcomes } from './treasury-rehearsal.js';
const lines = [{ number: '001', employee: 'e', details: { net: '125' } }];
it.each(['Paystack', 'Monnify', 'CoralPay', 'Flutterwave'])(
  'isolates %s scenario outcomes',
  (gateway) => {
    const fields = { gateway, reference: 'test', value: '200', budget: '150', scenario: 'Cleared' };
    const verified = new Set(['e']);
    for (const scenario of outcomes) {
      const [r] = rehearsal({ ...fields, scenario }, lines, verified);
      expect(r.debited).toBe(
        ['Cleared', 'Duplicate callback'].includes(scenario) ? '125.00' : '0.00',
      );
      expect(r.reserved).toBe(['Timeout', 'Delayed'].includes(scenario) ? '125.00' : '0.00');
    }
    expect(rehearsal(fields, lines, new Set())[0].debited).toBe('0.00');
    expect(rehearsal({ ...fields, value: '124' }, lines, verified)[0].result).toBe(
      'Insufficient funds',
    );
    expect(() => rehearsal(fields, [...lines, ...lines], verified)).toThrow();
  },
);
