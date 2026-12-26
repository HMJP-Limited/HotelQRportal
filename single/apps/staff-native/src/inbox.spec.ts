import { describe, expect, it } from 'vitest';
import { destinations, mergeInbox, readEntries, sources, tokenFromCard } from './inbox';
const o = { id: 'a', propertyId: 'hotel', nameI18n: { en: 'Pool' }, isAcceptingOrders: true };
const who = (role: string, outletId: string | null = 'a') => ({
  name: 'Tester',
  email: 'qa@example.invalid',
  id: 'A',
  roles: [{ role, outletId, propertyId: 'hotel' }],
});
describe('Inbox access', () => {
  for (const [role, kinds] of Object.entries({
    group_admin: ['placed', 'ready', 'payment'],
    property_admin: ['placed'],
    manager: ['placed', 'ready'],
    kitchen: ['placed'],
    bar: ['placed'],
    runner: ['ready'],
    waiter: ['placed', 'ready'],
    cashier: ['payment'],
    front_desk: [],
    accountant: [],
  })) {
    it(role, () => {
      const staff = who(role, role === 'group_admin' || role === 'property_admin' ? null : 'a');
      expect(sources(staff, o).map((s) => s.type)).toEqual(kinds);
      if (staff.roles[0]?.outletId) expect(sources(staff, { ...o, id: 'b' })).toEqual([]);
    });
  }
  it('does not combine permissions across assignments', () => {
    const user = who('waiter');
    user.roles.push(...who('cashier', 'b').roles);
    expect(sources(user, o).map((r) => r.path)).toEqual([
      '/staff/outlet/a/waiter-board',
      '/staff/outlet/a/ready-queue',
    ]);
    expect(sources(user, { ...o, id: 'b' }).map((r) => r.path)).toEqual([
      '/staff/outlets/b/manual-payments',
    ]);
  });
});
describe('Inbox state', () => {
  const a = { number: 'TEST-102', id: 'q', status: 'placed' };
  it('deduplicates first load and preserves reads across refresh', () => {
    const first = mergeInbox([], 'placed', [a, a, { ...a, id: 'z', status: 'accepted' }], 1);
    expect(first.entries).toHaveLength(1);
    const old = readEntries(first.entries, first.entries[0]!.id);
    const next = mergeInbox(old, 'placed', [a, { ...a, id: 'b' }], 2);
    expect(next.fresh).toHaveLength(1);
    expect(next.entries.filter((v) => !v.read)).toHaveLength(1);
    expect(readEntries(next.entries).some((v) => !v.read)).toBe(false);
  });
  it('resolves old work without masking a ready alert for the same order', () => {
    const orders = mergeInbox([], 'placed', [a], 1);
    const ready = mergeInbox(orders.entries, 'ready', [{ ...a, status: 'ready' }], 2);
    const updated = mergeInbox(ready.entries, 'placed', [], 3);
    expect(updated.entries.filter((v) => !v.read).map((e) => e.type)).toEqual(['ready']);
    expect(updated.entries.find((e) => e.type === 'placed')?.resolved).toBe(true);
  });
  it('keeps active counts above 99 and bounds the history', () => {
    const rows = Array.from({ length: 115 }, (_, i) => ({ ...a, id: String(i) }));
    const next = mergeInbox([], 'placed', rows, 1);
    expect(next.entries.length).toBe(115);
    const done = mergeInbox(next.entries, 'placed', [], 2);
    expect(done.entries.length).toBe(50);
    expect(mergeInbox(done.entries, 'placed', [], 9 * 3600000).entries).toEqual([]);
  });
  it('tracks manual payments without requiring a ticket state', () => {
    expect(mergeInbox([], 'payment', [{ number: '123', id: 'x' }], 100).entries[0]?.read).toBe(
      false,
    );
  });
});
describe('Hotel codes', () => {
  const token = 'v1.' + 'a'.repeat(24) + '.' + 'b'.repeat(43);
  it('extracts only the opaque token for server verification', () => {
    expect(tokenFromCard('https://order.example/r/' + token + '/?lang=en')).toBe(token);
    for (const s of [
      'http://order.example/r/' + token,
      'https://order.example/badge/' + token,
      'javascript:alert(1)',
      token,
      'https://order.example/r/' + token + '/bad',
    ])
      expect(tokenFromCard(s)).toBeUndefined();
  });
  it('matches exact outlet menu IDs and preserves table numbers', () => {
    expect(
      destinations({
        tables: [{ id: 'a', label: 'Table 04' }],
        rooms: [{ id: 'b', number: '103' }],
      }),
    ).toEqual([
      { id: 'pickup', name: 'Pickup' },
      { id: 'table/a', name: 'Table 04' },
      { id: 'room/b', name: 'Room 103' },
    ]);
  });
});
