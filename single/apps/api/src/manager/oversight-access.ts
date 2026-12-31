import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import type { StaffUserData as Actor } from '../common/decorators/request.decorators.js';
type Tx = Prisma.TransactionClient;
export const areas = ['transactions', 'god', 'tax', 'prepare', 'file', 'nrs', 'export'] as const;
export type Area = (typeof areas)[number];
export const settings = z.strictObject({
  profile: z.enum(['default', 'supervisor', 'director', 'custom']),
  grants: z.array(z.enum(areas)).max(7),
  revision: z.number().int().nonnegative(),
});
export type Settings = z.infer<typeof settings>;
export async function profile(tx: Tx, p: string, u: string) {
  const [r] = await tx.$queryRaw<
    { settings: Settings; revision: number }[]
  >`select settings,revision from oversight_access where property_id=${p} and user_id=${u}`;
  return r
    ? { ...r.settings, revision: r.revision }
    : { profile: 'default' as const, grants: [] as Area[], revision: 0 };
}
export function permits(role: string, config: Settings, area: Area) {
  if (role === 'director') return ['transactions', 'god', 'tax', 'export'].includes(area);
  if (role === 'group_admin') return true;
  if (config.grants.includes(area)) return true;
  if (config.profile === 'custom') return false;
  const kind = config.profile === 'default' ? role : config.profile;
  if (kind === 'hotel_manager') return area === 'transactions' || area === 'god';
  if (kind === 'supervisor' || kind === 'property_admin') return area === 'transactions';
  if (['director', 'manager', 'accountant'].includes(kind)) {
    if (area === 'prepare') return kind === 'accountant';
    return (
      ['transactions', 'god', 'export'].includes(area) ||
      (area === 'tax' && ['accountant', 'director'].includes(kind))
    );
  }
  return false;
}

export async function reportingRoles(db: Tx, a: Actor, p: string) {
  let roles = a.roles.filter((r) => r.propertyId === p);

  const config = await profile(db, p, a.id);
  // Historical manager assignments also represent supervisors. Titles can only narrow access.
  if (roles.some((r) => r.role === 'manager')) {
    const person = await db.user.findUnique({
      where: { id: a.id },
      select: { jobTitle: true },
    });
    if (/\bsupervisor\b/i.test(person?.jobTitle ?? ''))
      roles = roles.map((r) => (r.role === 'manager' ? { ...r, role: 'supervisor' } : r));
  }

  return { roles, config };
}
