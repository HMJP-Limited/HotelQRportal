import { project, series, safeChanges } from './executive.js';
import { costReview } from './insights.js';
import { describe, it, expect, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { owned, check, type Viewer } from './access.js';
import { dateRange } from './dashboard.js';
import { validateClient } from './push.js';

describe('Hotel View', () => {
  const now = new Date('2026-12-20T23:30:00Z');
  const owner = {
    roles: [
      { role: 'group_admin', propertyId: 'a' },
      { role: 'waiter', propertyId: 'b' },
    ],
  } as Viewer;
  const db = {
    property: { findMany: vi.fn(async () => []) },
    $queryRaw: vi.fn(async () => [{ settings: { enabled: false } }]),
  } as unknown as PrismaClient;
  it('compares matching portions of local days', () => {
    const r = dateRange('Africa/Lagos', undefined, undefined, now);
    expect(r.today).toBe('2026-12-21');
    expect(r.priorEnd.toISOString()).toBe('2026-12-19T23:30:00.000Z');
  });
  it('uses complete prior days for closed windows', () => {
    const r = dateRange('Africa/Lagos', '2026-12-17', '2026-12-18', now);
    expect(r.priorStart.toISOString()).toBe('2026-12-14T23:00:00.000Z');
    expect(r.priorEnd).toEqual(r.start);
    expect(() => dateRange('Africa/Lagos', '2026-12-22', '2026-12-22', now)).toThrow();
  });
  it('never grants owner access through unrelated roles', async () => {
    expect(await owned(db, owner)).toEqual(['a']);
    await expect(check(db, owner, 'b', true)).rejects.toThrow();
    await expect(
      owned(db, { ...owner, roles: [{ role: 'group_admin', propertyId: 'a', outletId: 'o' }] }),
    ).rejects.toThrow();
  });
  it('can restore access in QR Admin after disabling native reads', async () => {
    await expect(check(db, owner, 'a')).rejects.toThrow();
    expect((await check(db, owner, 'a', true)).enabled).toBe(false);
  });
  it('limits push configuration to the server project and sender', () => {
    const input = {
      appId: '1:123456:android:abc123',
      senderId: '123456',
      projectId: 'test',
      apiKey: 'AIza' + 'x'.repeat(35),
    };
    expect(validateClient(input, 'test')).toEqual(input);
    expect(() => validateClient(input, 'other')).toThrow();
    expect(() => validateClient({ ...input, senderId: '112233' }, 'test')).toThrow();
    expect(() => validateClient({ ...input, private_key: 'invalid' }, 'test')).toThrow();
  });
});

describe('Profitability coverage', () => {
  it('separates collected amounts from costed revenue and expenses', () => {
    expect(costReview(12500, 1000, 1200, 300, 1000, 6000, 4, 0)).toMatchObject({
      netRevenueMinor: 10000,
      grossProfitMinor: 4000,
      operatingEstimateMinor: 3000,
      marginRate: 0.3,
      coverageRate: 1,
    });
  });
  it('withholds estimates for missing costs and no sales', () => {
    for (const [lines, missing] of [
      [3, 1],
      [0, 0],
    ]) {
      expect(costReview(12000, 0, 0, 0, 0, 4500, lines, missing)).toMatchObject({
        grossProfitMinor: null,
        operatingEstimateMinor: null,
        marginRate: null,
      });
    }
  });
});

describe('executive reports', () => {
  it('retains zero-sales dates and requires observed weekdays for projections', () => {
    const row = { day: '2026-12-14', salesMinor: 600, orders: 1 };
    expect(series('2026-12-13', '2026-12-15', [row]).map((d) => d.salesMinor)).toEqual([0, 600, 0]);
    expect(project([row], '2026-12-20')[0]?.estimateMinor).toBeNull();
    const week = project(
      [row, { ...row, day: '2026-12-07' }, { ...row, day: '2026-11-30' }],
      '2026-12-20',
    );
    expect(week).toHaveLength(7);
    expect(week[0]).toEqual({
      day: '2026-12-21',
      samples: 3,
      estimateMinor: 600,
      observedLowMinor: 600,
      observedHighMinor: 600,
      historyCoverage: 'Limited',
    });
  });
  it('limits audit comparisons to approved scalar fields', () => {
    const event = safeChanges({
      action: 'order.edit',
      createdAt: new Date(),
      before: { status: 'new', token: 'private' },
      after: { email: 'private', units: 2, role: { secret: true } },
    });
    expect(event.before).toEqual({ status: 'new' });
    expect(event.after).toEqual({ units: 2 });
  });
});
