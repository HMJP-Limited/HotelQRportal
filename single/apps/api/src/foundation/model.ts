import { authority, configured } from '../auth/business-policy.js';
import { BadRequestException, ForbiddenException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export type Tx = Prisma.TransactionClient;
export type Data = Record<string, string>;
export type Control = { id: string; kind: string; code: string; revision: number; data: Data };
export const duties = ['HR', 'Payroll', 'Housekeeping', 'Inspector', 'Auditor'] as const;
export const input = z.strictObject({
  id: z.string().uuid(),
  kind: z.string().max(32),
  reason: z.string().trim().min(5).max(300),
  fields: z
    .record(z.string().regex(/^[a-zA-Z]+$/), z.string().trim().max(12000))
    .refine((d) => Object.keys(d).length <= 20),
});
export type Input = z.infer<typeof input>;
export function requireThat(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new BadRequestException(msg);
}
export function permit(ok: unknown): asserts ok {
  if (!ok) throw new ForbiddenException('Outside your hotel duties');
}
export function current(ok: unknown): asserts ok {
  if (!ok) throw new ConflictException('The record changed. Refresh and review it again.');
}
export function amount(x: string, signed = false) {
  requireThat(
    (signed ? /^-?\d{1,12}(\.\d{1,2})?$/ : /^\d{1,12}(\.\d{1,2})?$/).test(x),
    'Use a monetary amount with at most two decimals',
  );
  return Math.round(Number(x) * 100);
}
export function days(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / 86400000;
}
export function dayOffset(day: string, n: number) {
  return new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10);
}
export type Member = {
  id: string;
  name: string;
  role: string;
  assignment: string;
  outlet: string | null;
  duty: string | null;
};
export async function members(tx: Tx, p: string) {
  return tx.$queryRaw<
    Member[]
  >`select u.id,u.name,r.role,r.id assignment,r."outletId" outlet,h.duty from role_assignments r join users u on u.id=r."userId" left join hotel_duties h on h.assignment=r.id and h.property_id=r."propertyId" where r."propertyId"=${p} and u.status='active' and coalesce(r.scope,'')<>'unassigned' order by u.name,r.id`;
}
export async function context(tx: Tx, p: string, user: StaffUserData) {
  permit(
    (user.familyId || user.mcpGrantId) &&
      !user.lockedStation &&
      user.roles.some((r) => r.propertyId === p),
  );
  const staff = await members(tx, p);
  const mine = staff.filter(
    (s) =>
      s.id === user.id &&
      user.roles.some(
        (r) => r.propertyId === p && r.role === s.role && (r.outletId ?? null) === s.outlet,
      ),
  );
  const has = (role: string) => mine.some((s) => !s.outlet && s.role === role);
  const duty = (name: string) => mine.some((s) => s.duty === name && !s.outlet);
  const owner =
      has('group_admin') ||
      (has('director') &&
        !user.mcpGrantId &&
        user.roles.some((r) => r.role === 'property_admin' && r.propertyId === p && !r.outletId)),
    admin = owner || has('property_admin'),
    finance = admin || has('accountant');
  const repairs = await tx.$queryRaw<{ assignment: string; task: string }[]>`
  select g.assignment_id assignment,t.task from staff_effective_grants g join role_assignments a on a.id=g.assignment_id and a."userId"=g.user_id and a.role=g.role and a."propertyId"=g.property_id
  cross join lateral unnest(g.tasks) t(task) where g.property_id=${p} and g.outlet_id is null and a."outletId" is null and (t.task like 'repair.%' or t.task like 'drawer.%' or t.task like 'night.%' or t.task like 'report.%' or t.task like 'pilot.%') and coalesce(a.scope,'')<>'unassigned'`;
  const canRepair = (key: string) =>
    owner ||
    repairs.some(
      (g) => g.task === 'repair.' + key && mine.some((s) => s.assignment === g.assignment),
    );
  const drawerGrants = repairs.filter((g) => g.task.startsWith('drawer.'));
  const canDrawer = (key: string) =>
    owner ||
    drawerGrants.some(
      (g) => g.task === 'drawer.' + key && mine.some((s) => s.assignment === g.assignment),
    );
  const reportRight = (key: string) =>
    owner ||
    repairs.some(
      (g) => g.task === 'report.' + key && mine.some((s) => s.assignment === g.assignment),
    );
  const access = {
    reportView: reportRight('view'),
    reportExport: reportRight('export'),
    reportPrepare: reportRight('prepare'),
    drawerOpen: canDrawer('open'),
    drawerMove: canDrawer('move'),
    drawerClose: canDrawer('close'),
    drawerAccept: canDrawer('accept'),
    drawerReview: canDrawer('review'),
    repairBlock: canRepair('block'),
    repairManage: canRepair('manage'),
    repairComplete: canRepair('complete'),
    repairVerify: canRepair('verify'),
    repairClear: canRepair('clear'),
    owner,
    admin,
    finance,
    hr: owner || duty('HR'),
    pay: owner || duty('Payroll'),
    front: admin || has('front_desk'),
    inspector: admin || duty('Inspector'),
    cleaner: owner || duty('Housekeeping'),
    audit: owner || duty('Auditor'),
  };
  permit(Object.entries(access).some(([key, allowed]) => key !== 'reportExport' && allowed));
  const [hotel] = await tx.$queryRaw<
    { today: string; currency: string; zone: string }[]
  >`select (now() at time zone "timeZone")::date::text today, "baseCurrency" currency,"timeZone" zone from properties where id=${p} and status='active'`;
  permit(hotel);
  const controls = await tx.$queryRaw<
    Control[]
  >`select kind,id,data,revision,code from hotel_controls where property_id=${p} order by updated desc`;
  return {
    tx,
    p,
    staff,
    repairs,
    drawerGrants,
    nightGrants: repairs.filter((g) => g.task.startsWith('night.')),
    who: user.id,
    authorization: authority(user, p),
    approvalConfigured: await configured(tx, p, ['Hotel operations', 'Reception', 'Finance']),
    access,
    controls,
    ...hotel,
  };
}
export type Ctx = Awaited<ReturnType<typeof context>> & {
  admission?: import('./admission.js').AdmissionChoice;
};
export function lookup(c: Pick<Ctx, 'controls'>, kind: string, code: string) {
  return c.controls.find((x) => x.kind === kind && x.code === code);
}
export async function save(
  c: Pick<Ctx, 'tx' | 'p' | 'who' | 'controls'>,
  kind: string,
  code: string,
  data: Data,
  id: string,
) {
  const old = lookup(c, kind, code);
  await c.tx
    .$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${c.p},${id},${kind},${code},${JSON.stringify(data)}::jsonb,${c.who})
 on conflict(property_id,kind,code) do update set data=excluded.data,revision=hotel_controls.revision+1,author=excluded.author,updated=now()`;
  return { before: old?.data ?? null, after: data };
}
