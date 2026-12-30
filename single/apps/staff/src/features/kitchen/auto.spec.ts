import { describe, it, expect } from 'vitest';
import { eligible } from './auto.js';
import type { Ticket } from './types.js';
describe('Kitchen copies', () => {
  const t = {
    status: 'placed',
    placedAt: '2026-12-30T06:00:00Z',
    items: [{ outletMenuItem: { kitchenStation: 'hot' } }],
  } as Ticket;
  it('excludes backlog, completed, bar-only and routed jobs', () => {
    expect(eligible(t, 0)).toBe(true);
    expect(eligible(t, Date.parse(t.placedAt) + 1)).toBe(false);
    expect(eligible({ ...t, status: 'ready' }, 0)).toBe(false);
    expect(eligible({ ...t, printJob: { status: 'pending' } as Ticket['printJob'] }, 0)).toBe(
      false,
    );
    expect(
      eligible(
        { ...t, items: [{ outletMenuItem: { kitchenStation: 'bar' } } as Ticket['items'][number]] },
        0,
      ),
    ).toBe(false);
  });
  it('uses the release clock for scheduled meals', () =>
    expect(eligible({ ...t, releaseAt: '2026-12-30T07:00:00Z' }, Date.parse(t.placedAt) + 1)).toBe(
      true,
    ));
});
