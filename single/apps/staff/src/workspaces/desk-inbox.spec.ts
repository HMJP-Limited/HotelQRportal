import { describe, it, expect } from 'vitest';
import type { DeskData, DeskRow } from '@hotelqr/contracts';
import { threads } from './desk-inbox.js';
import { section } from './navigation.js';
const data = { zone: 'Africa/Lagos' } as DeskData;
const rows = [
  'order:a:new',
  'order:b:new',
  'order:a:ready',
  'team:a:2',
  'report:x',
  'report:y',
].map((id, i) => ({
  id,
  kind: id.split(':')[0],
  at: new Date(Date.parse('2026-12-28T22:58Z') + i * 60000).toISOString(),
  outletId: i < 3 ? 'a' : undefined,
  href: i >= 4 ? '/reports?runId=1' : undefined,
})) as DeskRow[];
describe('Desk inbox', () => {
  it('keeps records distinct and shows latest updates first', () => {
    expect(threads(data, rows, 'Conversation').map(([, items]) => items.map((r) => r.id))).toEqual([
      ['report:y', 'report:x'],
      ['team:a:2'],
      ['order:a:ready', 'order:a:new'],
      ['order:b:new'],
    ]);
  });
  it('groups by local day, type or outlet and supports a flat inbox', () => {
    expect(threads(data, rows, 'Day').map(([, items]) => items.length)).toEqual([4, 2]);
    expect(threads(data, rows, 'Outlet')).toHaveLength(2);
    expect(threads(data, rows, 'Type')).toHaveLength(3);
    expect(threads(data, rows, 'None')).toHaveLength(6);
  });
  it('keeps personal shifts separate from approvals and team reports', () => {
    for (const f of [true, false]) {
      for (const v of ['my-shifts', 'shift-handover', 'my-balances'])
        expect(section(v, f)).toBe('My shift');
      for (const v of ['staff-shifts', 'approvals']) expect(section(v, f)).toBe('Shifts & team');
    }
  });
});
