import { describe, expect, it } from 'vitest';
import { orderAlert, sortStaffAlerts } from './staff-alerts.js';
import { isHotelOwner, staffNavigation } from './staff-navigation.js';
describe('staff operational alerts', () => {
  it('prioritises attention over ready orders and never alerts on completed work', () => {
    const late = orderAlert(
      { id: 'late', number: '105', status: 'preparing', sla: 'breached', ageSeconds: 1800 },
      'Kitchen',
      '/manager',
    )!;
    const ready = orderAlert({ id: 'ready', number: '106', status: 'ready' }, 'Bar', '/runner')!;
    expect(sortStaffAlerts([ready, late, late]).map((a) => a.id)).toEqual([
      'order:late:attention',
      'order:ready:ready',
    ]);
    for (const status of ['delivered', 'completed', 'cancelled', 'rejected', 'voided'])
      expect(
        orderAlert(
          { id: 'closed', number: '107', status, sla: 'breached', ageSeconds: 5000 },
          'Kitchen',
          '/kds',
        ),
      ).toBeUndefined();
  });
  it('handles kitchen waiting times without inventing an SLA or a negative duration', () => {
    expect(
      orderAlert(
        { id: 'new', number: '1', status: 'accepted', placedAt: '2026-11-03T12:00:00Z' },
        'Kitchen',
        '/kds',
        Date.parse('2026-11-03T12:10:00Z'),
      ),
    ).toBeUndefined();
    const waiting = orderAlert(
      { id: 'waiting', number: '2', status: 'preparing', placedAt: '2026-11-03T11:00:00Z' },
      'Kitchen',
      '/kds',
      Date.parse('2026-11-03T12:00:00Z'),
    )!;
    expect(
      orderAlert(
        { id: 'on-track', number: '5', status: 'preparing', sla: 'on_track', ageSeconds: 3600 },
        'Kitchen',
        '/kds',
      ),
    ).toBeUndefined();
    expect(
      orderAlert(
        {
          id: 'scheduled',
          number: '6',
          status: 'preparing',
          ageSeconds: 3600,
          scheduledFor: '2026-11-04T12:00:00Z',
        },
        'Kitchen',
        '/kds',
        Date.parse('2026-11-03T12:00:00Z'),
      ),
    ).toBeUndefined();
    expect(waiting.title).toBe('Order #2 needs attention');
    expect(waiting.detail).toContain('60 min elapsed');
    expect(waiting.to).toBe('/kds');
    const future = orderAlert(
      { id: 'future', number: '3', status: 'ready', placedAt: '2026-11-04T00:00:00Z' },
      'Kitchen',
      '/kds',
      Date.parse('2026-11-03T12:00:00Z'),
    )!;
    expect(future.ageSeconds).toBe(0);
    expect(future.detail).not.toContain('min elapsed');
    expect(
      orderAlert(
        { id: 'incoming', number: '4', status: 'placed', ageSeconds: 20 },
        'Kitchen',
        '/kds',
      )?.title,
    ).toBe('Order #4 is waiting for acceptance');
  });
});
describe('staff navigation permissions', () => {
  const identity = (role: string, outletId?: string) => ({
    id: 'staff',
    name: 'Alex',
    email: 'alex@example.test',
    roles: [{ role, propertyId: 'hotel', outletId }],
  });
  it('limits each role to its workspace and personal security pages', () => {
    expect(staffNavigation(identity('runner')).map((i) => i.to)).toEqual([
      '/',
      '/runner',
      '/security',
      '/service-dispatch',
      '/my-shifts',
      '/shift-handover',
      '/notifications',
      '/stock-requests',
    ]);
    expect(staffNavigation(identity('kitchen')).map((i) => i.to)).toEqual([
      '/',
      '/kds',
      '/security',
      '/my-shifts',
      '/shift-handover',
      '/notifications',
      '/stock-requests',
    ]);
    expect(staffNavigation(identity('front_desk')).map((i) => i.to)).toEqual([
      '/',
      '/assisted-orders',
      '/assisted-orders/table-checks',
      '/greetings',
      '/security',
      '/reception',
      '/service-dispatch',
      '/my-shifts',
      '/shift-handover',
      '/notifications',
      '/stock-requests',
    ]);
    const manager = staffNavigation(identity('manager')).map((i) => i.to);
    expect(manager).toContain('/manager');
    expect(manager).not.toContain('/management/dishes');
  });
  it('keeps QR Admin administration out of staff navigation, including outlet-scoped owner grants', () => {
    const owner = identity('group_admin');
    expect(staffNavigation(owner).map((i) => i.to)).toContain('/management/qr-cards');
    expect(
      staffNavigation(owner).some(
        (i) =>
          i.to.startsWith('/settings') ||
          i.to.startsWith('/access') ||
          i.to.startsWith('/payments'),
      ),
    ).toBe(false);
    expect(isHotelOwner(identity('group_admin', 'outlet'))).toBe(false);
    expect(staffNavigation(identity('group_admin', 'outlet')).map((i) => i.to)).toEqual([
      '/',
      '/security',
    ]);
  });
});
