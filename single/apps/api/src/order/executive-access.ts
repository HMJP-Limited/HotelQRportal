import type { Prisma } from '@prisma/client';
import type { StaffUserData as Actor } from '../common/decorators/request.decorators.js';
type Tx = Prisma.TransactionClient;
export type Policy = {
  revision: number;
  perOrder: number;
  daily: number;
  directors: string[];
  disabled: string[];
  removed: string[];
};
export const supervisor = ['manager', 'property_admin', 'group_admin'];
export const finance = ['accountant', 'property_admin', 'group_admin'];
export function role(a: Actor, p: string, roles: readonly string[], o?: string) {
  return a.roles.some(
    (r) =>
      r.propertyId === p &&
      roles.includes(r.role) &&
      (!r.outletId || (r.outletId === o && r.role !== 'group_admin')),
  );
}
export async function policy(tx: Tx, p: string) {
  const [row] = await tx.$queryRaw<
    Policy[]
  >`SELECT revision,per_order AS "perOrder",daily,directors,disabled_accounts as disabled, removed_accounts as removed FROM owner_order_policy WHERE property_id=${p}`;
  return row ?? { revision: 0, perOrder: 0, daily: 0, directors: [], disabled: [], removed: [] };
}
// Some older supervisor accounts share the manager role. A title may narrow that role only.
export async function transferRoles(tx: Tx, p: string, a: Actor) {
  const elevated = ['group_admin', 'property_admin', 'director'];
  if (!a.roles.some((r) => r.propertyId === p && r.role === 'manager')) return elevated;
  const person = await tx.user.findUniqueOrThrow({
    where: { id: a.id },
    select: { jobTitle: true },
  });
  return /\bsupervisor\b/i.test(person.jobTitle ?? '') ? elevated : supervisor;
}
