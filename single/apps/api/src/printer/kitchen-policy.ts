import { printRule } from '@hotelqr/contracts';
import type { PrismaClient } from '@prisma/client';
import { readRoutes } from './routes.js';
import { profiles, outletRules, automatic } from './profiles.js';
export async function kitchenPolicy(db: PrismaClient, outletId: string) {
  const o = await db.outlet.findUnique({
    where: { id: outletId },
    select: {
      propertyId: true,
      printRoutes: true,
      property: { select: { integrationConfig: { select: { printerProvider: true } } } },
    },
  });
  if (!o || (o.property.integrationConfig?.printerProvider ?? 'none') !== 'none') return false;
  const route = readRoutes(o.printRoutes);
  if (!route.enabled || !route.desktopKitchen) return false;
  const settings = await profiles(db, o.propertyId),
    rule = printRule(outletRules(settings, outletId), 'kot', 'automatic');
  return rule ? rule.copies > 0 : automatic(settings).kitchen;
}
