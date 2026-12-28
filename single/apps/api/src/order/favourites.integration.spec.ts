import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect } from 'vitest';
import { AssistedOrderController } from './assisted.controller.js';

it('ranks by units credited to this operator and outlet, excluding invalid sales', async () => {
  const db = new PrismaClient();
  const rollback = new Error('rollback');
  try {
    await db.$transaction(async (tx) => {
      const propertyId = randomUUID(),
        outletId = randomUUID();
      await tx.property.create({ data: { id: propertyId, name: 'Favourites QA' } });
      await tx.outlet.create({
        data: { propertyId, id: outletId, nameI18n: { en: 'Bar' }, type: 'restaurant' },
      });
      const actor = {
        id: randomUUID(),
        email: 'test@example.invalid',
        name: 'Test',
        propertyId,
        roles: [{ role: 'cashier', propertyId, outletId }],
      };
      async function item() {
        const menuItem = await tx.menuItem.create({
          data: {
            propertyId,
            sku: randomUUID(),
            baseNameI18n: { en: 'Test' },
            baseDescI18n: {},
            allergenTags: [],
            dietaryTags: [],
          },
        });
        return (
          await tx.outletMenuItem.create({
            data: {
              outletId,
              menuItemId: menuItem.id,
              priceMinor: 1000,
              currency: 'NGN',
              availabilityWindows: ['all_day'],
            },
          })
        ).id;
      }
      const first = await item(),
        second = await item(),
        other = await item();
      async function sale(
        outletMenuItemId: string,
        quantity: number,
        actorId = actor.id,
        status = 'placed',
        isSynthetic = false,
      ) {
        return tx.order.create({
          data: {
            propertyId,
            outletId,
            number: randomUUID(),
            paymentMethod: 'manual_pos',
            status,
            isSynthetic,
            subtotalMinor: quantity * 1000,
            totalMinor: quantity * 1000,
            serviceChargeMinor: 0,
            taxMinor: 0,
            items: {
              create: {
                outletMenuItemId,
                quantity,
                unitPriceMinor: 1000,
                linePriceMinor: quantity * 1000,
                menuItemSnapshot: {},
              },
            },
            events: { create: { actorId, actorType: 'staff', revision: 1, toStatus: 'placed' } },
          },
        });
      }
      const b = { ...actor, id: randomUUID() };
      await sale(second, 2);
      await sale(first, 1);
      await sale(first, 3);
      await sale(other, 40, b.id);
      await sale(other, 60, actor.id, 'cancelled');
      await sale(other, 80, actor.id, 'placed', true);
      const ctrl = new AssistedOrderController(
        tx as PrismaClient,
        undefined!,
        undefined!,
        undefined!,
        undefined!,
        undefined!,
        undefined!,
      );
      expect(await ctrl.favourites(actor, outletId)).toEqual([first, second]);
      expect(await ctrl.favourites(b, outletId)).toEqual([other]);
      await expect(ctrl.favourites(actor, randomUUID())).rejects.toMatchObject({ status: 404 });
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await db.$disconnect();
  }
});
