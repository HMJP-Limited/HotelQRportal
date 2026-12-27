import { expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { saveTarget, checkTargets, targetView, acknowledgeTarget } from './outlet-targets.js';
import { outletSelect } from '../finance/pos-summary.js';

it('records a continuous breach once, clears on recovery, closes a day and honours pause', async () => {
  const db = new PrismaClient();
  const user = randomUUID();
  const site = await db.outlet.create({
    data: {
      property: { create: { name: 'QA targets', timeZone: 'Africa/Lagos', baseCurrency: 'NGN' } },
      type: 'restaurant',
      nameI18n: { en: 'QA' },
    },
    select: outletSelect,
  });
  const at = new Date('2026-12-20T11:00:00Z');
  const config = {
    outlet: site.id,
    cadence: 'day',
    metric: 'orders',
    goal: 2,
    tolerance: 0,
    grace: 0,
    revision: 0,
    enabled: true,
    reason: 'Launch target',
  } as const;
  const view = () => targetView(db, [site], [site.id]);
  try {
    await db.$transaction((tx) => saveTarget(tx, site, user, config, at));
    const alerts = (await view()).events as { id: string }[];
    expect(alerts).toHaveLength(1);
    const review = { id: alerts[0].id, note: 'Staff notified' };
    await expect(
      acknowledgeTarget(db, site.propertyId, [randomUUID()], user, review),
    ).rejects.toThrow();
    await db.$transaction((tx) => acknowledgeTarget(tx, site.propertyId, [site.id], user, review));
    await checkTargets(db, new Date(+at + 360000));
    expect((await view()).events).toMatchObject([{ ...review, cleared: null }]);
    await db.order.create({
      data: {
        propertyId: site.propertyId,
        outletId: site.id,
        number: 'QA',
        paymentMethod: 'manual_pos',
        placedAt: at,
        totalMinor: 1000,
        subtotalMinor: 1000,
        taxMinor: 0,
        serviceChargeMinor: 0,
      },
    });
    await checkTargets(db, new Date(+at + 720000));
    expect((await view()).events).toMatchObject([{ resolution: 'Recovered' }]);

    await db.$transaction((tx) =>
      saveTarget(
        tx,
        site,
        user,
        { ...config, revision: 1, enabled: false },
        new Date(+at + 86400001),
      ),
    );
    expect((await view()).closed).toMatchObject([
      { details: { actual: 1, status: 'behind', expected: 2 } },
    ]);
    expect((await view()).targets).toMatchObject([{ enabled: false, result: null, revision: 2 }]);
  } finally {
    for (const id of (await view()).targets as { id: string }[]) {
      await db.$executeRaw`delete from outlet_variances where target_id=${id.id}`;
      await db.$executeRaw`delete from outlet_target_periods where target_id=${id.id}`;
      await db.$executeRaw`delete from outlet_targets where id=${id.id}`;
    }
    await db.$disconnect();
  }
}, 30000);
