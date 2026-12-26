import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { localToday } from '../reports/report-calendar.js';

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
  'identity',
  'financial',
  'close',
  'audit',
  'afterHours',
] as const;
export const exceptions = z.partialRecord(z.enum(capabilities), z.boolean());
const roles = z.enum(['front_desk', 'waiter', 'runner', 'cashier', 'manager', 'kitchen']);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const delegate = z.strictObject({
  assignment: z.string().uuid(),
  start: z.iso.date(),
  end: z.iso.date(),
  limit: z.int().min(1).max(11),
});
const rate = z.int().min(1).max(5000000);
export const breakfastPrices = z.strictObject({ delivery: rate, breakfast: rate, protein: rate });
export const standardPrices = { delivery: 100000, breakfast: 300000, protein: 100000 };
export const priceChange = z.strictObject({
  revision: z.int().nonnegative(),
  prices: breakfastPrices,
});
export const policy = z
  .strictObject({
    prices: breakfastPrices.optional(),
    start: time.default('00:00'),
    end: time.default('23:59'),
    extras: z.enum(['approval', 'automatic', 'blocked']).default('approval'),
    freeExtras: z.int().min(1).max(11).default(1),
    outlet: z.string().uuid().nullable().default(null),
    delivery: z.boolean().default(true),
    multiUnit: z.boolean().default(true),
    independentPayment: z.boolean().default(false),
    corrections: z.enum(['allowed', 'approval', 'blocked']).default('allowed'),
    requirePreparation: z.boolean().default(false),
    requireClaim: z.boolean().default(false),
    alertMinutes: z.int().min(1).max(120).default(10),
    exceptionsAllowed: z.array(z.enum(capabilities)).max(capabilities.length).default([]),
    blocked: z.array(z.enum(capabilities)).max(capabilities.length).default([]),
    roles: z.partialRecord(roles, exceptions).default({}),
    delegates: z.array(delegate).max(50).default([]),
  })
  .refine(
    (v) =>
      v.start <= v.end &&
      v.delegates.every((d) => d.start <= d.end) &&
      new Set(v.delegates.map((d) => d.assignment)).size === v.delegates.length,
    'Check hours, dates and duplicate delegates.',
  );
export type Policy = z.infer<typeof policy>;
export const policyEdit = z.strictObject({ revision: z.int().nonnegative(), settings: policy });
type Tx = Prisma.TransactionClient;
export async function getPolicy(tx: Tx, p: string) {
  const [row] = await tx.$queryRaw<
    { settings: unknown; revision: number }[]
  >`SELECT settings,revision FROM breakfast_policy WHERE "propertyId"=${p}`;
  return { settings: policy.parse(row?.settings ?? {}), revision: row?.revision ?? 0 };
}
export async function configure(
  tx: Tx,
  p: string,
  actor: string,
  edit?: z.infer<typeof policyEdit>,
) {
  if (edit) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(712833013)`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'breakfast:' + p}))`;
  }
  const before = await getPolicy(tx, p);
  const hotel = await tx.property.findUniqueOrThrow({
    where: { id: p },
    select: { name: true, timeZone: true },
  });
  const outlets = await tx.outlet.findMany({
    where: { propertyId: p, status: 'active', type: 'restaurant' },
    select: { id: true, nameI18n: true },
  });
  const assignments = await tx.roleAssignment.findMany({
    where: { propertyId: p, user: { status: 'active' } },
    select: { id: true, role: true, outletId: true, user: { select: { name: true } } },
    orderBy: { user: { name: 'asc' } },
  });
  if (edit) {
    if (edit.revision !== before.revision)
      throw new ConflictException('Settings changed. Reload before editing.');
    const s = { ...edit.settings, prices: before.settings.prices };
    if (s.outlet && !outlets.some((o) => o.id === s.outlet))
      throw new BadRequestException('Choose an active restaurant.');
    if (
      s.delegates.some(
        (d) =>
          !assignments.some(
            (a) =>
              a.id === d.assignment &&
              (!a.outletId ||
                a.outletId === s.outlet ||
                (!s.outlet && outlets.some((o) => o.id === a.outletId))),
          ),
      )
    )
      throw new BadRequestException('Choose an active assignment covering breakfast service.');
    await tx.$executeRaw`INSERT INTO breakfast_policy ("propertyId",revision,settings,"updatedBy") VALUES (${p},1,${JSON.stringify(s)}::jsonb,${actor}) ON CONFLICT ("propertyId") DO UPDATE SET settings=EXCLUDED.settings,revision=breakfast_policy.revision+1,"updatedBy"=EXCLUDED."updatedBy","updatedAt"=now()`;
    await tx.auditLog.create({
      data: {
        actorType: 'staff',
        actorId: actor,
        propertyId: p,
        targetType: 'property',
        targetId: p,
        action: 'admin.breakfast.policy',
        before,
        after: edit,
      },
    });
  }
  return {
    ...(edit ? await getPolicy(tx, p) : before),
    hotel,
    today: localToday(hotel.timeZone),
    outlets: outlets.map((o) => ({
      id: o.id,
      name: (o.nameI18n as { en?: string }).en || 'Restaurant',
    })),
    assignments,
  };
}
