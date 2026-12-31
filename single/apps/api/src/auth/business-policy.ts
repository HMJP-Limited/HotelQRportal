import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  type ExecutionContext,
  type NestInterceptor,
  type CallHandler,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomUUID, createHash } from 'node:crypto';
import { PrismaClient, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { RolesGuard } from './guards/roles.guard.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { hasActionProof } from './super-admin-action.js';

const routes = [
  ['Payroll', /payroll|pay-run|remittance|settlement-desk/i],
  ['People', /hotel-controls\/:propertyId\/people|\/people\b|personnel|attendance|leave|workforce/],
  ['Purchasing', /purchas|suppliers|procurement|tender|requisition|\/sku\/vendor/],
  ['Stores', /\/sku\b|store-operations|stock-|inventory-onboarding/],
  ['Expenses', /expenses|budgets/],
  ['Finance', /finance|business-days|statements|cashbook|accounting|financial-archives|\/firs\//],
  ['Reception', /reception|booking|room-stays|reservation|folios?|check-in|check-out/],
  ['Shifts', /shift|staff-duty|retirement|duties/],
  [
    'Payments',
    /collection|payment|settlement|till|transactions|pos-days|pos-summary|service-charges|checkout-methods/,
  ],
  ['Orders', /orders|manager-actions|pos-operations|breakfast|tables|kitchen|split-sales/],
  ['Housekeeping', /housekeeping|cleaning|maintenance|service-requests|departments|laundry/],
  ['Rooms', /rooms|room-stock/],
  ['Catalogue', /menu|products|product-workspace|allergen-policy|categories|pricing|catalog/],
  ['Marketing', /promotions|loyalty|greetings|campaigns/],
  ['Reports', /reports|oversight|analytics/],
  ['Printing', /printing|print-management|printers|receipts|\/qr\b/],
  [
    'Hotel operations',
    /hotel-controls|hotel-operations|desks|outlets|hotel-information|guest-information|guest-experience|currency-display|brand|outlet-menu/,
  ],
] as const;
export const modules = routes.map(([name]) => name);
export function moduleFor(path: string, b: Record<string, unknown> = {}) {
  if (
    !/^\/api\/v1\/(?:staff|admin|orders|reports|greetings)(?:\/|$)/.test(path) ||
    /\/(?:stocktaking|business-approvals|mcp|auth|credentials|users|integrations|webhooks|staff-ai|notifications|resources|vault|secrets|recovery|tokens|uploads|device|session|appearance)(?:\/|$)/.test(
      path,
    )
  )
    return;
  const kind = String(b.kind ?? b.action ?? b.op ?? '');
  if (
    path.endsWith('/people') &&
    /^(Run|Salary|Pay|Supplement|Grade|Deduction|Benefit|Settlement|Remittance|VarianceSignoff|OpeningTrial|LedgerCheck|OffCycle|Filing|Allowance|Wage|Pension|Bank|Disbursement)/i.test(
      kind,
    )
  )
    return 'Payroll';
  if (
    path.endsWith('/stores') &&
    /^(Purchase|Order|Tender|Supplier|Procure|Bid|Vendor|Invoice|Payment|InviteBids|Quote|Requisition)/.test(
      kind,
    )
  )
    return 'Purchasing';
  return routes.find(([, r]) => r.test(path))?.[0];
}
const step = z.string().trim().min(1).max(80);
export const policyEdit = z.object({
  revision: z.int().nonnegative(),
  reason: z.string().trim().min(6).max(400),
  rules: z
    .array(
      z.object({
        module: step,
        operation: z.string().trim().max(80).default(''),
        mode: z.enum([
          'Self',
          'None',
          'Single',
          'Any',
          'Sequential',
          'Parallel',
          'Minimum',
          'Executive',
        ]),
        steps: z.array(step).max(8),
        minimum: z.int().min(1).max(8).default(1),
        delegate: z.uuid().optional(),
        cover: step.optional(),
        until: z.iso.date().optional(),
      }),
    )
    .max(150),
});
type Rule = z.infer<typeof policyEdit>['rules'][number];
type Tx = Prisma.TransactionClient;
export type Ticket = {
  id: string;
  author: string;
  module: string;
  operation: string;
  details: Record<string, string>;
  state: string;
  policy: Rule;
  submitted: Date;
  expires: Date;
  revision: number;
};
type Staff = { id: string; role: string; name: string; scope: string | null };
export async function members(db: Tx, p: string) {
  return db.$queryRaw<
    Staff[]
  >`select distinct u.id,u.name,a.role,a.scope from role_assignments a join users u on u.id=a."userId" where a."propertyId"=${p} and a."outletId" is null and coalesce(a.scope,'')<>'unassigned' and u.status='active' and not u."isTestAccount" and (a.role<>'director' or a.scope='property') order by u.name`;
}
export function executive(a: StaffUserData, p: string) {
  return (
    !!a.familyId &&
    !a.mcpGrantId &&
    !a.lockedStation &&
    !!a.mfaAt &&
    a.roles.some(
      (r) =>
        !r.outletId &&
        r.propertyId === p &&
        (r.role === 'group_admin' ||
          (r.role === 'director' &&
            a.roles.some((x) => x.propertyId === p && !x.outletId && x.role === 'property_admin'))),
    )
  );
}
const approvals = new WeakMap<StaffUserData, string>();
const basis = new WeakMap<StaffUserData, string>();
export const authority = (a: StaffUserData, p: string) =>
  executive(a, p) && hasActionProof(a)
    ? 'Executive MFA'
    : approvals.get(a) === p
      ? basis.get(a)
      : undefined;
export async function evidence(
  tx: Tx,
  p: string,
  actor: string,
  target: string,
  ref: string,
  authorization?: string,
) {
  if (!authorization) throw new ForbiddenException('An independent reviewer is required.');
  const id = randomUUID();
  await tx.$executeRaw`insert into hotel_direct_decisions(id,property_id,actor,target,reference,basis) values(${id},${p},${actor},${target},${ref},${authorization})`;
  await tx.$queryRaw`select set_config(${'hotelqr.decision_' + target},${id},true)`;
}
export async function configured(db: Tx, p: string, modules: string[]) {
  const policy = await latest(db, p);
  return policy.rules.some((r) => modules.includes(r.module) && r.mode !== 'Executive');
}

export const permit = (ok: unknown) => {
  if (!ok) throw new ForbiddenException('This approval requires an active hotel assignment.');
};
export const check = (ok: unknown, text: string) => {
  if (!ok) throw new BadRequestException(text);
};
export async function latest(db: Tx, p: string) {
  const [row] = await db.$queryRaw<
    { revision: number; rules: Rule[] }[]
  >`select revision,rules from hotel_approval_policy where property_id=${p} order by revision desc limit 1`;
  return row ?? { revision: 0, rules: [] };
}
export async function audit(
  db: Tx,
  p: string,
  a: StaffUserData,
  id: string,
  action: string,
  reason: string,
) {
  await db.auditLog.create({
    data: {
      actorId: a.id,
      actorType: 'staff',
      propertyId: p,
      targetType: 'business_approval',
      targetId: id,
      action: 'approval.' + action,
      reason,
    },
  });
}
export function eligible(t: Ticket, votes: { actor: string; step: string }[], mine: Staff[]) {
  const remaining = t.policy.steps.filter((step) => !votes.some((v) => v.step === step));
  const id = mine[0]?.id;
  if (!id || t.author === id || votes.some((v) => v.actor === id) || t.policy.mode === 'Executive')
    return [];
  return remaining.filter(
    (s, i) =>
      (t.policy.mode !== 'Sequential' || i === 0) &&
      (s === id ||
        mine.some((m) => m.role === s) ||
        (t.policy.cover === s &&
          t.policy.delegate === id &&
          String(t.policy.until) >= new Date(Date.now() + 3600000).toISOString().slice(0, 10))),
  );
}
export function complete(r: Rule, n: number) {
  if (r.mode === 'Executive' || !r.steps.length) return false;
  return (
    n >=
    (['Single', 'Any'].includes(r.mode) ? 1 : r.mode === 'Minimum' ? r.minimum : r.steps.length)
  );
}
function details(b: Record<string, unknown>, params: Record<string, string>) {
  const result: Record<string, string> = {};
  const f = b.fields as Record<string, unknown> | undefined;
  if (typeof f?.id === 'string') result.record = f.id.slice(0, 60);
  if (typeof f?.ticket === 'string') result.ticket = f.ticket.slice(0, 60);
  for (const [key, v] of Object.entries({ ...b, ...params })) {
    if (
      !/^(id|order|orderId|expenseId|propertyId|outletId|amount|amountMinor|quantity|currency|qty|kind|action|op|decision|revision|page|type|reference|document|status|roomId)$/.test(
        key,
      )
    )
      continue;
    if (typeof v === 'number' || typeof v === 'string') result[key] = String(v).slice(0, 90);
  }
  return result;
}
type Request = {
  method: string;
  routeOptions?: { url: string };
  params: Record<string, string>;
  body?: Record<string, unknown>;
  query?: Record<string, string>;
  user?: StaffUserData;
};
@Injectable()
export class BusinessInterceptor implements NestInterceptor {
  constructor(
    private db: PrismaClient,
    private reflector: Reflector,
  ) {}
  async intercept(
    ctx: ExecutionContext,
    next: CallHandler,
  ): Promise<ReturnType<CallHandler['handle']>> {
    if (ctx.getType() === 'http') await this.guard(ctx.switchToHttp().getRequest());
    return next.handle();
  }
  async guard(req: Request) {
    const a = req.user,
      path = req.routeOptions?.url ?? '';
    if (!a?.roles?.length || !['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) return;
    const b = req.body ?? {},
      params = req.params ?? {};
    let module = moduleFor(path, b);
    if (!module) return;
    const properties = [...new Set(a.roles.map((r) => r.propertyId))];
    const configured = await this.db.$queryRaw<
      { p: string }[]
    >`select distinct property_id p from hotel_approval_policy where property_id=any(${properties}::text[])`;
    if (!configured.length) return;
    const bound =
      params.propertyId ||
      params.property ||
      (path.includes('/admin/properties/:id') || path.includes('/staff/property/:id')
        ? params.id
        : undefined);
    let p = bound || (properties.length === 1 ? properties[0] : undefined);
    if (!p) p = (await new RolesGuard(this.reflector, this.db).resolveScope(req))?.propertyId;
    if (!p || !properties.includes(p)) {
      if (configured.length)
        throw new ForbiddenException('Select the hotel before requesting approval.');
      return;
    }
    if (executive(a, p) && hasActionProof(a)) return;
    if (!configured.some((r) => r.p === p)) return;
    const terminal = path.split('/').at(-1) ?? req.method;
    const op = String(
      path.endsWith('/people')
        ? b.kind
        : path.endsWith('/stores')
          ? b.action
          : path.endsWith('/decision')
            ? b.decision
            : path.includes('/reception/')
              ? (b.op ?? terminal)
              : path.includes('/hotel-controls/')
                ? (b.kind ?? terminal)
                : (params.page ?? terminal),
    ).slice(0, 80);
    // Resolve decision targets from the stored record, never from a claimed job title.
    if (module === 'People' && ['Approve', 'Decline'].includes(op)) {
      const id = (b.fields as { id?: string })?.id;
      if (typeof id === 'string') {
        const [target] = await this.db.$queryRaw<
          { kind: string }[]
        >`select kind from workforce_records where property_id=${p} and id=${id}`;
        if (target) module = moduleFor(path, { kind: target.kind }) ?? module;
      }
    }
    if (module === 'Stores' && typeof b.id === 'string') {
      const [target] = await this.db.$queryRaw<
        { kind: string }[]
      >`select kind from store_documents where property_id=${p} and id=${b.id}`;
      if (target) module = moduleFor(path, { kind: target.kind }) ?? module;
    }
    if (module === 'Hotel operations' && path.includes('/hotel-controls/')) {
      const ticket = (b.fields as Record<string, unknown>)?.ticket;
      let type = op;
      if (typeof ticket === 'string' && ['Approve', 'Reject', 'Withdraw'].includes(op)) {
        const [target] = await this.db.$queryRaw<
          { kind: string }[]
        >`select kind from hotel_requests where property_id=${p} and id=${ticket}`;
        type = target?.kind ?? op;
      }
      if (/^(Salary|Payroll|Grade|Deduction|Pay|Bonus|Wage)/i.test(type)) module = 'Payroll';
      else if (/^(Leave|Staff|Attendance|Duty|Employee)/i.test(type)) module = 'People';
      else if (/^Expense/.test(type)) module = 'Expenses';
      else if (
        /^(CertifyMonth|Period|Journal|Ledger|Accrual|Finance|Bank|Petty|Budget)/i.test(type)
      )
        module = 'Finance';
      else if (/^(Clean|Inspect|Repair|Maintenance)/i.test(type)) module = 'Housekeeping';
      else if (/^(Night|Arrival|Departure|Booking|Reservation|Guest|Deposit|Room|Stay)/i.test(type))
        module = 'Reception';
    }
    if (a.lockedStation || a.mcpGrantId || !a.familyId) {
      const { rules } = await latest(this.db, p);
      if (rules.some((r) => r.module === module))
        throw new ForbiddenException(
          'Use an authenticated staff session to complete this controlled operation.',
        );
      return;
    }
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([req.method, path, params, req.query ?? {}, b]))
      .digest('hex');
    const outcome = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${p},612))`;
      const now = new Date();
      const [prior] = await tx.$queryRaw<
        Ticket[]
      >`select * from hotel_approval_requests where property_id=${p} and author=${a.id} and fingerprint=${fingerprint} and state in ('Pending','Approved') for update`;
      if (prior && prior.expires <= now)
        await tx.$executeRaw`update hotel_approval_requests set state='Expired' where id=${prior.id}`;
      else if (prior) {
        if (prior.state === 'Pending') return prior.id;
        const votes = await tx.$queryRaw<
          { actor: string; step: string }[]
        >`select actor,step from hotel_approval_votes where ticket=${prior.id} and choice='Approve' order by recorded`;
        const staff = await members(tx, p);
        const approved = votes.some(
          (v) =>
            v.step === 'Executive' &&
            staff.some((m) => m.id === v.actor && ['director', 'group_admin'].includes(m.role)),
        );
        if (!approved) {
          permit(complete(prior.policy, votes.length));
          for (const [i, v] of votes.entries())
            permit(
              eligible(
                prior,
                votes.slice(0, i),
                staff.filter((m) => m.id === v.actor),
              ).includes(v.step),
            );
        }
        await tx.$executeRaw`update hotel_approval_requests set state='Consumed' where id=${prior.id}`;
        await audit(tx, p, a, prior.id, 'consumed', module + ' ' + op);
        basis.set(a, 'Ticket ' + prior.id);
        return true;
      }
      const { rules, revision } = await latest(tx, p);
      const rule =
        rules.find((r) => r.module === module && r.operation === op) ??
        rules.find((r) => r.module === module && !r.operation);
      if (!rule) return false;
      if (['None', 'Self'].includes(rule.mode)) {
        basis.set(a, 'Rule ' + revision + ' ' + module + ' ' + op + ' ' + rule.mode);
        await audit(tx, p, a, fingerprint, rule.mode, module + ' ' + op + ' policy ' + revision);
        return true;
      }
      const id = randomUUID();
      await tx.$executeRaw`insert into hotel_approval_requests(id,property_id,revision,author,fingerprint,module,operation,details,policy,state) values(${id},${p},${revision},${a.id},${fingerprint},${module},${op},${JSON.stringify(details(b, params))}::jsonb,${JSON.stringify(rule)}::jsonb,'Pending')`;
      await audit(tx, p, a, id, 'submitted', module + ' ' + op);
      return id;
    });
    if (outcome === true) approvals.set(a, p);
    if (typeof outcome === 'string')
      throw new ConflictException({
        error: {
          code: 'BUSINESS_REVIEW',
          message: 'Approval requested. Open Business approvals before retrying this exact action.',
          details: { id: outcome, property: p },
        },
      });
  }
}
