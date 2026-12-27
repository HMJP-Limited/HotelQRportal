import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { managementOnly, ORDER_TAKER_ROLES } from '@hotelqr/contracts';
import { MFA_ROLES } from '../auth/mfa-policy.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { assertGrantOwner } from './tasks.js';

type Scope = {
  role: string;
  outletId: string | null;
  outlet: string | null;
  tasks: string[];
  expiry: Record<string, string>;
};
type Person = {
  id: string;
  name: string;
  status: string;
  supervisor: boolean;
  enrolled: boolean;
  invitedUntil: Date | null;
  last: Date | null;
  scopes: Scope[];
};

export function assessPerson(person: Person, p: string, now: number) {
  const { id, name, status, enrolled, invitedUntil, last, scopes, supervisor } = person;
  const roles = scopes.map((s) => ({ role: s.role, propertyId: p, outletId: s.outletId }));
  const required = roles.some((r) => MFA_ROLES.has(r.role));
  const flags: string[] = [];
  const tasks = new Set(scopes.flatMap((s) => s.tasks));
  const expiry = scopes.flatMap((s) =>
    Object.entries(s.expiry).map(([task, until]) => ({
      task,
      until,
      scope: s.outlet || 'Property',
    })),
  );
  const admin = roles.some((r) => r.role === 'group_admin' && !r.outletId);
  if (status === 'invited') {
    if (!invitedUntil || +invitedUntil <= now) flags.push('Renew invitation');
  } else if (status === 'active') {
    if (!roles.length) flags.push('No assigned duty');
    if (required && !enrolled) flags.push('Check MFA enrolment');
    if (roles.some((r) => r.role === 'director') && roles.some((r) => r.role !== 'director'))
      flags.push('Director and operational duties');
    if (
      managementOnly({ roles, supervisor }, p) &&
      (tasks.has('orders.take') || roles.some((r) => ORDER_TAKER_ROLES.some((k) => k === r.role)))
    )
      flags.push('Order entry blocked by oversight');
    if (
      !admin &&
      roles.some((r) => r.role === 'accountant') &&
      roles.some((r) => ['manager', 'property_admin', 'cashier'].includes(r.role))
    )
      flags.push('Check collection and approval separation');
    if (!last || now - Number(last) > 30 * 86400000)
      flags.push(last ? 'Inactive for 30 days' : 'No sign-in');
    if (expiry.some((r) => Date.parse(r.until) <= now)) flags.push('Expired direct duty');
    if (expiry.some((r) => Date.parse(r.until) > now && Date.parse(r.until) <= now + 7 * 86400000))
      flags.push('Duty expires within 7 days');
  }
  return {
    id,
    name,
    status,
    enrolled,
    required,
    invitedUntil,
    last,
    flags,
    expiry,
    roles: scopes.map((s) => s.role + ' · ' + (s.outlet || 'Property')),
    additional: [...tasks].sort(),
  };
}

export async function accessHealth(tx: Prisma.TransactionClient, actor: StaffUserData, p: string) {
  await assertGrantOwner(tx, actor, p);
  if (!actor.mfaAt || actor.mcpGrantId)
    throw new ForbiddenException('Sign in with MFA for the access review.');
  // Only expose presence of a factor. Do not load credentials, token hashes or recovery details.
  const people = await tx.$queryRaw<Person[]>`
 select u.id,u.name,u.status,coalesce(u."jobTitle",'') ~* '\\msupervisor\\M' supervisor,
 coalesce(u."mfaSecret",'')<>'' enrolled,u."lastAuthenticatedAt" as last,
 (select max(t."expiresAt") from staff_credential_tokens t where t."userId"=u.id and t.purpose='invite' and t."consumedAt" is null and t."revokedAt" is null) "invitedUntil",
 coalesce((select jsonb_agg(jsonb_build_object('role',a.role,'outletId',a."outletId",'outlet',coalesce(o."nameI18n"->>'en',o.id),'tasks',coalesce(g.tasks,'{}'),'expiry',coalesce(e.task_expiry,'{}')) order by a.role,a.id)
 from role_assignments a left join outlets o on a."outletId"=o.id and o."propertyId"=a."propertyId"
 left join staff_effective_grants g on g.assignment_id=a.id and g.user_id=a."userId" and g.property_id=a."propertyId" and g.role=a.role and g.outlet_id is not distinct from a."outletId"
 left join staff_page_grants e on e.assignment_id=a.id and e.user_id=a."userId" and e.role=a.role and e.property_id=a."propertyId" and e.outlet_id is not distinct from a."outletId"
 where a."propertyId"=${p} and a."userId"=u.id and coalesce(a.scope,'')<>'unassigned' and (a."outletId" is null or o.status='active')),'[]') scopes
 from users u where u."propertyId"=${p} and u.status in ('active','invited') order by u.name,u.id`;
  const now = Date.now();
  return people.map((r) => assessPerson(r, p, now));
}
