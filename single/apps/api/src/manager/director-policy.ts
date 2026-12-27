import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

type Tx = Prisma.TransactionClient;
export const rights = [
  'approve',
  'register',
  'review',
  'ai',
  'email',
  'statement',
  'customise',
  'finance',
  'ranking',
  'inventory',
  'rooms',
  'exceptions',
] as const;
export const frequencies = ['daily', 'weekly', 'monthly'] as const;
export const directorPolicy = z.strictObject({
  director: z.literal(true),
  revision: z.number().int().nonnegative(),
  // Historical records supplied placeholder grant lists when the role was bundled.
  granular: z.boolean().optional(),
  grants: z
    .array(z.enum(rights))
    .max(rights.length)
    .default([...rights]),
  schedules: z.array(z.enum(frequencies)).max(3),
  hour: z.number().int().min(0).max(23),
  target: z.number().int().min(0).max(10000000000000),
});
export type DirectorPolicy = z.infer<typeof directorPolicy>;
export type DirectorScope = Awaited<ReturnType<typeof directorScope>>;
export async function directorScope(
  tx: Tx,
  p: string,
  u: string,
  lock = false,
  allowOwner = false,
) {
  const roles = await tx.roleAssignment.findMany({
    where: { propertyId: p, userId: u },
    select: { id: true, role: true, outletId: true },
    orderBy: { id: 'asc' },
  });
  if (
    !(allowOwner && roles.some((r) => r.role === 'group_admin' && !r.outletId)) &&
    (!roles.length || roles.some((r) => r.role !== 'director'))
  )
    throw new ForbiddenException('Director assignment required.');
  const assignments = roles.map((r) => r.id + ':' + (r.outletId ?? '*'));
  const [row] = await tx.$queryRaw<
    { revision: number; config: DirectorPolicy & { address?: string }; assignments: string[] }[]
  >`
 select revision,config,assignments from director_settings where property_id=${p} and user_id=${u} ${lock ? Prisma.sql`for share` : Prisma.empty}`;
  const current = row && JSON.stringify(row.assignments) === JSON.stringify(assignments);
  const config: DirectorPolicy = current
    ? directorPolicy.parse(
        Object.fromEntries(Object.entries(row.config).filter(([key]) => key !== 'address')),
      )
    : {
        director: true,
        revision: row?.revision ?? 0,
        grants: [...rights],
        hour: 8,
        schedules: [],
        target: 0,
      };
  if (!config.granular) config.grants = [...rights];
  return {
    config,
    assignments,
    address: current ? row.config.address : undefined,
    full: roles.some((r) => !r.outletId),
    ids: roles.flatMap((r) => r.outletId ?? []),
    reset: !!row && !current,
  };
}
export async function directorAdmin(tx: Tx, p: string, u: string) {
  const { config, reset } = await directorScope(tx, p, u);
  const recent = await tx.$queryRaw<
    { frequency: string; state: string; period: Date }[]
  >`select frequency,state,period from director_digest where property_id=${p} and user_id=${u} order by updated desc limit 5`;
  const channel = await tx.reportEmailChannel.findUnique({ where: { propertyId: p } });
  const person = await tx.user.findUniqueOrThrow({ where: { id: u }, select: { email: true } });
  const hotel = await tx.property.findUniqueOrThrow({
    where: { id: p },
    select: { baseCurrency: true },
  });
  return {
    config,
    reset,
    recent,
    email: person.email,
    currency: hotel.baseCurrency,
    ready: !!(channel?.enabled && channel.testedAt && channel.revision === channel.testedRevision),
  };
}
export async function saveDirector(
  tx: Tx,
  p: string,
  u: string,
  actorId: string,
  b: DirectorPolicy,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(712833013)`;
  const { config: before, assignments } = await directorScope(tx, p, u);
  if (before.revision !== b.revision)
    throw new ConflictException('Settings changed. Refresh before saving.');
  const person = await tx.user.findUniqueOrThrow({ where: { id: u }, select: { email: true } });
  const settings = {
    ...b,
    revision: b.revision + 1,
    granular: b.granular ?? before.granular,
    grants:
      b.granular === true
        ? [...new Set(b.grants)]
        : before.granular && b.granular !== false
          ? before.grants
          : [...rights],
    schedules: [...new Set(b.schedules)],
  };
  if (!settings.grants.includes('email')) settings.schedules = [];
  const value = { ...settings, address: settings.schedules.length ? person.email : undefined };
  const saved =
    await tx.$executeRaw`insert into director_settings(property_id,user_id,assignments,revision,config) values(${p},${u},${assignments}::text[],${settings.revision},${JSON.stringify(value)}::jsonb)
 on conflict(property_id,user_id) do update set config=excluded.config,revision=excluded.revision,assignments=excluded.assignments,changed=now() where director_settings.revision=${before.revision}`;
  if (!saved) throw new ConflictException();
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorId,
      actorType: 'staff',
      targetType: 'user',
      targetId: u,
      action: 'director.permissions',
      before,
      after: settings,
    },
  });
  return directorAdmin(tx, p, u);
}
