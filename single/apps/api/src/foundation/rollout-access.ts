import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { reportingRoles } from '../manager/oversight-access.js';
import type { Tx } from './model.js';
import { counterOnly } from '../catalog/stores.js';

export async function rolloutAccess(tx: Tx, p: string, user: StaffUserData) {
  if (
    !(user.familyId || user.mcpGrantId) ||
    user.lockedStation ||
    user.roles.some((r) => r.role === 'director')
  )
    return null;
  const person = await tx.user.findUnique({
    where: { id: user.id },
    select: { status: true, isTestAccount: true },
  });
  if (!person || person.status !== 'active' || person.isTestAccount) return null;
  if (await counterOnly(tx, p, user.id)) return null;
  const { roles, config } = await reportingRoles(tx, user, p);
  const assigned = await tx.roleAssignment.findMany({
    where: { propertyId: p, userId: user.id, outletId: null },
    select: { role: true, scope: true },
  });
  const has = (role: string) =>
    roles.some((r) => r.role === role && !r.outletId) &&
    assigned.some((r) => r.role === role && r.scope !== 'unassigned');
  const owner = has('group_admin'),
    admin = owner || has('property_admin');
  const manage = admin || (has('manager') && config.profile !== 'supervisor');
  const accounts = admin || has('accountant'),
    stock = admin || has('stock_keeper');
  return manage || accounts || stock
    ? { owner, manage, accounts, stock, financial: manage || accounts }
    : null;
}
