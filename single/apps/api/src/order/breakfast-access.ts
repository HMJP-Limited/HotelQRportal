import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';

export const capabilities = [
  'view',
  'occupancy',
  'guests',
  'approve',
  'requests',
  'prepare',
  'delivery',
  'payment',
  'correct',
  'reports',
] as const;
export const exceptions = z.partialRecord(z.enum(capabilities), z.boolean());
export const permissionEdit = z
  .object({
    revision: z.int().nonnegative(),
    assignments: z.array(z.string().uuid()).min(1),
    overrides: exceptions,
  })
  .strict();
type Overrides = z.infer<typeof exceptions>;
export type Rights = Record<(typeof capabilities)[number], boolean>;
type Grant = { role: string; propertyId: string; outletId?: string | null };
export async function breakfastAccess(
  db: Prisma.TransactionClient,
  propertyId: string,
  userId: string,
  roles: Grant[],
) {
  const grants = roles.filter((r) => r.propertyId === propertyId);
  if (!grants.length) throw new ForbiddenException('A staff role at this hotel is required.');
  const outlets = await db.outlet.findMany({
    where: { propertyId, status: 'active', type: { in: ['restaurant', 'in_room_dining'] } },
    select: { id: true, type: true, isAcceptingOrders: true },
  });
  const rooms = outlets.filter((o) => o.type === 'in_room_dining');
  const roomOutlet = rooms.length === 1 ? rooms[0] : undefined;
  const has = (...names: string[]) =>
    grants.some(
      (r) => names.includes(r.role) && (!r.outletId || outlets.some((o) => o.id === r.outletId)),
    );
  const coversRooms = (...names: string[]) =>
    grants.some((r) => names.includes(r.role) && (!r.outletId || r.outletId === roomOutlet?.id));
  const supervisor = grants.some(
    (r) => !r.outletId && ['manager', 'property_admin', 'group_admin'].includes(r.role),
  );
  const reception = supervisor || has('front_desk');
  const service = reception || has('waiter', 'runner', 'cashier', 'manager');
  const kitchen = service || has('kitchen');
  const defaults: Rights = {
    view: kitchen,
    occupancy: reception,
    guests: reception,
    approve: supervisor,
    requests: service,
    prepare: kitchen,
    delivery:
      service &&
      coversRooms(
        'front_desk',
        'waiter',
        'runner',
        'cashier',
        'manager',
        'property_admin',
        'group_admin',
      ),
    payment: coversRooms('cashier'),
    correct: supervisor,
    reports: kitchen,
  };
  const [saved] = await db.$queryRaw<
    { revision: number; overrides: Overrides }[]
  >`SELECT revision,overrides FROM breakfast_permissions WHERE "propertyId"=${propertyId} AND "userId"=${userId}`;
  const overrides = exceptions.parse(saved?.overrides ?? {});
  const rights = { ...defaults, ...overrides };
  rights.view = overrides.view ?? (defaults.view || Object.values(overrides).includes(true));
  if (!rights.view) for (const key of capabilities) rights[key] = false;
  return { rights, defaults, overrides, revision: saved?.revision ?? 0, roomOutlet };
}
