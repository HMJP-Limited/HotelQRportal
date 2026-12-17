import { describe, it, expect } from 'vitest';
import { nextStep, canSend, type DeliveryDraft } from './delivery-drafts.js';
describe('Offline delivery changes', () => {
  const row = { id: 'a', status: 'ready', claimedByStaff: null, revision: 1 };
  const d: DeliveryDraft = { id: 'a', status: 'ready', revision: 1, step: 'claim', at: 10 };
  it('can only sync the original step for a current ticket', () => {
    expect(canSend(d, [row], 'runner', 11)).toBe(true);
    for (const edit of [
      { claimedByStaff: 'other' },
      { id: 'b' },
      { status: 'delivered' },
      { revision: 2 },
    ])
      expect(canSend(d, [{ ...row, ...edit }], 'runner', 11)).toBe(false);
    expect(canSend(d, [row], 'runner', 1800011)).toBe(false);
    expect(canSend(d, [row], 'runner', 9)).toBe(false);
    expect(canSend({ ...d, step: 'delivered' }, [row], 'runner', 11)).toBe(false);
  });
  it('requires ownership for departure and handoff', () => {
    const mine = { ...row, claimedByStaff: 'me' };
    expect(nextStep(mine, 'me')).toBe('out');
    expect(nextStep(mine, 'someone')).toBeUndefined();
    expect(nextStep({ ...mine, status: 'out_for_delivery' }, 'me')).toBe('delivered');
    expect(nextStep({ ...mine, status: 'completed' }, 'me')).toBeUndefined();
  });
});
