import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  ConflictException,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { consumeAdminAction } from './super-admin-action.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import {
  audit,
  check,
  complete,
  eligible,
  latest,
  members,
  modules,
  permit,
  policyEdit,
  type Ticket,
} from './business-policy.js';
type Tx = Prisma.TransactionClient;
type Vote = {
  ticket: string;
  actor: string;
  step: string;
  choice: string;
  recorded: Date;
  reason: string;
};
const input = z.object({
  ticket: z.uuid(),
  step: z.string().max(80),
  choice: z.enum(['Cancel', 'Approve', 'Reject']),
  reason: z.string().trim().min(6).max(400),
});
async function context(tx: Tx, p: string, a: StaffUserData, write = false) {
  permit(
    a.familyId && !a.lockedStation && !a.mcpGrantId && a.roles.some((r) => r.propertyId === p),
  );
  if (write) await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${p},612))`;
  const staff = await members(tx, p),
    mine = staff.filter((r) => r.id === a.id);
  const exec = mine.some((m) => ['group_admin', 'director'].includes(m.role)) && !!a.mfaAt;
  if (write && exec) permit(consumeAdminAction(a));
  return { staff, mine, exec };
}
@Controller('api/v1/staff/business-approvals/:property')
@UseGuards(JwtAuthGuard)
export class BusinessApprovalsController {
  constructor(private db: PrismaClient) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  read(@Param('property', ParseUUIDPipe) p: string, @CurrentUser() a: StaffUserData) {
    return this.db.$transaction(async (tx) => {
      const { staff, mine, exec } = await context(tx, p, a);
      const history = exec
        ? await tx.$queryRaw`select revision,reason,recorded,author,rules from hotel_approval_policy where property_id=${p} order by revision desc limit 100`
        : [];
      const rows = await tx.$queryRaw<
        (Ticket & { name: string })[]
      >`select r.id,r.author,u.name,r.module,r.operation,r.details,r.state,r.policy,r.submitted,r.expires,r.revision from hotel_approval_requests r join users u on u.id=r.author where property_id=${p} and (expires>now() or submitted>now()-interval '30 days') order by (state='Pending' and expires>now()) desc,submitted desc limit 1000`;
      const votes = await tx.$queryRaw<
        Vote[]
      >`select ticket,actor,step,choice,recorded,reason from hotel_approval_votes where ticket=any(${rows.map((t) => t.id)}::text[]) order by recorded`;
      const tickets = rows.flatMap((t) => {
        const decisions = votes.filter((v) => v.ticket === t.id);
        const own = t.author === a.id;
        const steps = eligible(t, decisions, mine);
        if (!own && !exec && !steps.length && !decisions.some((v) => v.actor === a.id)) return [];
        if (['Pending', 'Approved'].includes(t.state) && t.expires <= new Date())
          t.state = 'Expired';
        return [
          {
            ...t,
            own,
            steps,
            decisions: decisions.map((v) => ({
              ...v,
              name: staff.find((s) => s.id === v.actor)?.name ?? v.actor,
            })),
          },
        ];
      });
      return {
        exec,
        staff: exec ? staff : [],
        history,
        tickets,
        modules,
        ...(exec ? await latest(tx, p) : { revision: 0, rules: [] }),
      };
    });
  }
  @Post('policy')
  configure(
    @Param('property', ParseUUIDPipe) p: string,
    @CurrentUser() a: StaffUserData,
    @Body() body: unknown,
  ) {
    const parsed = policyEdit.safeParse(body);
    if (!parsed.success) throw new ConflictException('Check rules, limits and reason.');
    const { revision, reason, rules } = parsed.data;
    return this.db.$transaction(async (tx) => {
      const { exec, staff } = await context(tx, p, a, true);
      permit(exec);
      if ((await latest(tx, p)).revision !== revision)
        throw new ConflictException('Rule version changed. Refresh before saving.');
      const keys = new Set<string>();
      for (const r of rules) {
        const key = r.module + '/' + r.operation;
        check(
          modules.some((m) => m === r.module) && !keys.has(key),
          'Duplicate or invalid module rule',
        );
        keys.add(key);
        const n = r.steps.length;
        check(
          n === new Set(r.steps).size &&
            r.steps.every((s) => staff.some((m) => s === m.id || s === m.role)),
          'Choose distinct, active approvers.',
        );
        check(
          ['None', 'Self', 'Executive'].includes(r.mode)
            ? !n
            : r.mode === 'Single'
              ? n === 1
              : r.mode === 'Minimum'
                ? n >= r.minimum
                : n > 0,
          'Check approval mode and number of signers.',
        );
        if (r.delegate)
          check(
            r.cover &&
              r.steps.includes(r.cover) &&
              r.until &&
              r.until >= new Date(Date.now() + 3600000).toISOString().slice(0, 10) &&
              staff.some((s) => s.id === r.delegate),
            'Check delegate, step and expiry.',
          );
      }
      await tx.$executeRaw`insert into hotel_approval_policy(property_id,revision,author,rules,reason) values(${p},${revision + 1},${a.id},${JSON.stringify(rules)}::jsonb,${reason})`;
      await audit(tx, p, a, p, 'policy.' + (revision + 1), reason);
      return { revision: revision + 1 };
    });
  }
  @Post('decision')
  decide(
    @Param('property', ParseUUIDPipe) p: string,
    @CurrentUser() a: StaffUserData,
    @Body() body: unknown,
  ) {
    const parsed = input.safeParse(body);
    if (!parsed.success) throw new ConflictException('Select a decision and provide a reason.');
    const { ticket, choice, step, reason } = parsed.data;
    return this.db.$transaction(async (tx) => {
      const { exec, mine } = await context(tx, p, a, true);
      const [t] = await tx.$queryRaw<
        Ticket[]
      >`select * from hotel_approval_requests where property_id=${p} and id=${ticket} and expires>now() for update`;
      if (!t || !['Pending', 'Approved'].includes(t.state))
        throw new ConflictException('Request expired or already handled.');
      let state: string;
      if (choice === 'Cancel') {
        permit(t.author === a.id);
        state = 'Cancelled';
      } else {
        const votes = await tx.$queryRaw<
          Vote[]
        >`select * from hotel_approval_votes where ticket=${ticket} order by recorded`;
        const direct = exec && step === 'Executive';
        permit(
          t.state === 'Pending' &&
            (direct || eligible(t, votes, mine).includes(step)) &&
            !votes.some((v) => v.actor === a.id),
        );
        await tx.$executeRaw`insert into hotel_approval_votes(ticket,actor,step,reason,choice) values(${ticket},${a.id},${step},${reason},${choice})`;
        state =
          choice === 'Reject'
            ? 'Rejected'
            : direct || complete(t.policy, votes.length + 1)
              ? 'Approved'
              : 'Pending';
      }
      await tx.$executeRaw`update hotel_approval_requests set state=${state} where id=${ticket} and property_id=${p}`;
      await audit(tx, p, a, ticket, choice, reason);
      return { state };
    });
  }
}
