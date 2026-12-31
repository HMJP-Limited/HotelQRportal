import { executive, authority, evidence } from '../auth/business-policy.js';
import { randomUUID } from 'node:crypto';
import {
  Controller,
  UseGuards,
  Get,
  Post,
  Param,
  Headers,
  Header,
  Body,
  ParseUUIDPipe,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { assertGrantOwner, myTasks } from '../staff/tasks.js';
import { lock } from '../foundation/finance.js';
import { current, permit, requireThat, save, type Tx, type Control } from '../foundation/model.js';
import { calculate, tariff, type Price } from '../foundation/pricing.js';
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{0,19}$/);
const reason = z.string().trim().min(5).max(300);
const revision = z.number().int().nonnegative();
export const pricingInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('publish'), code, type: code, revision, tariff, reason }),
  z.strictObject({
    action: z.literal('preview'),
    tariff,
    start: z.iso.date(),
    end: z.iso.date(),
    guests: z.number().int().min(1).max(100),
  }),
  z.strictObject({
    action: z.literal('request'),
    reasonCode: code.optional(),
    booking: z.string().uuid(),
    revision,
    discount: z.number().int().min(0).max(10000),
    evidence: z
      .string()
      .trim()
      .regex(/^[A-Za-z][\w./-]{1,63}$/),
    reason,
  }),
  z.strictObject({ action: z.enum(['Approve', 'Reject']), id: z.string().uuid(), reason }),
]);
type Input = z.infer<typeof pricingInput>;
type Proposal = {
  reasonCode?: string;
  price: Price;
  discount: number;
  evidence: string;
  exception: boolean;
};
type Review = {
  id: string;
  booking: string;
  revision: number;
  proposal: Proposal;
  requester: string;
  reason: string;
};
async function rights(tx: Tx, p: string, user: StaffUserData) {
  permit(
    !user.lockedStation &&
      !!(await tx.user.findFirst({
        where: { id: user.id, status: 'active' },
        select: { id: true },
      })),
  );
  const owner =
    executive(user, p) ||
    user.roles.some((r) => r.propertyId === p && r.role === 'group_admin' && !r.outletId);
  if (owner && !executive(user, p)) await assertGrantOwner(tx, user, p);
  const grants = (await myTasks(tx, user))
    .filter((g) => g.propertyId === p && !g.outletId)
    .flatMap((g) => g.tasks);
  permit(owner || grants.includes('pricing.view'));
  const property = await tx.property.findFirst({
    where: { id: p, status: 'active' },
    select: { baseCurrency: true },
  });
  requireThat(property?.baseCurrency === 'NGN', 'This rate editor requires an NGN property.');
  return {
    publish: owner || grants.includes('pricing.publish'),
    request: owner || grants.includes('pricing.request'),
    approve: owner || grants.includes('pricing.approve'),
    exception: owner || grants.includes('pricing.exception'),
  };
}
async function plans(tx: Tx, p: string) {
  return tx.$queryRaw<
    Control[]
  >`select id,kind,code,revision,data from hotel_controls where property_id=${p} and kind='Rate' order by code`;
}
async function enquiries(tx: Tx, p: string) {
  return tx.$queryRaw<
    {
      id: string;
      reference: string;
      revision: number;
      plan: string;
      start: string;
      end: string;
      guests: number;
      price: Price | null;
    }[]
  >`
 select id,reference,revision,plan,arrival::text as start,departure::text as "end",party_size as guests,price_snapshot as price from hotel_bookings where property_id=${p} and state='Enquiry' order by arrival`;
}
async function pending(tx: Tx, p: string) {
  return tx.$queryRaw<
    Review[]
  >`select r.id,r.booking,r.revision,r.proposal,r.requester,r.reason from booking_concessions r join hotel_bookings b on b.property_id=r.property_id and b.id=r.booking and b.revision=r.revision and b.state='Enquiry' where r.property_id=${p} and r.decision is null order by r.created`;
}
export async function pricingSnapshot(tx: Tx, p: string, user: StaffUserData) {
  const access = await rights(tx, p, user);
  return {
    access,
    actor: user.id,
    plans: await plans(tx, p),
    types: await tx.$queryRaw<
      { code: string }[]
    >`select distinct data->>'type' as code from hotel_controls where property_id=${p} and kind='RoomType' order by code`,
    enquiries: await enquiries(tx, p),
    pending: await pending(tx, p),
    history: await tx.auditLog.findMany({
      where: { propertyId: p, targetType: 'BookingPrice' },
      take: 40,
      orderBy: { createdAt: 'desc' },
      select: { actorId: true, action: true, createdAt: true, reason: true, targetId: true },
    }),
  };
}
export async function pricingAction(tx: Tx, p: string, user: StaffUserData, input: Input) {
  if (input.action !== 'preview') await lock(tx, p);
  const access = await rights(tx, p, user);
  if (input.action === 'preview') {
    const price = calculate(
      {
        id: '',
        kind: 'Rate',
        code: 'Preview',
        revision: 0,
        data: { tariff: JSON.stringify(input.tariff) },
      },
      input.start,
      input.end,
      input.guests,
    );
    requireThat(price, 'No complete price for these dates and guests.');
    return { price };
  }
  const controls = await plans(tx, p);
  async function audit(targetId: string, before: unknown, after: unknown) {
    await tx.auditLog.create({
      data: {
        targetId,
        propertyId: p,
        targetType: 'BookingPrice',
        actorId: user.id,
        actorType: 'staff',
        action: 'booking.price.' + input.action,
        reason: 'reason' in input ? input.reason : '',
        before: JSON.parse(JSON.stringify(before)),
        after: JSON.parse(JSON.stringify(after)),
      },
    });
  }
  if (input.action === 'publish') {
    permit(access.publish);
    const old = controls.find((r) => r.code === input.code);
    current((old?.revision ?? 0) === input.revision);
    requireThat(!old || old.data.type === input.type, 'Use a new code to change category.');
    requireThat(
      (
        await tx.$queryRaw<
          unknown[]
        >`select 1 from hotel_controls where property_id=${p} and kind='RoomType' and data->>'type'=${input.type} limit 1`
      ).length,
      'Select a registered room type.',
    );
    const bands = input.tariff.bands;
    const data = {
      code: input.code,
      type: input.type,
      tariff: JSON.stringify(input.tariff),
      start: bands.map((b) => b.start).sort()[0],
      end: bands
        .map((b) => b.end)
        .sort()
        .reverse()[0],
      nightly: bands[0].nightly,
    };
    const result = await save(
      { tx, p, who: user.id, controls },
      'Rate',
      input.code,
      data,
      randomUUID(),
    );
    await audit(input.code, old ?? {}, { revision: input.revision + 1, ...result.after });
    return { revision: input.revision + 1 };
  }
  const queue = await pending(tx, p);
  const review = input.action === 'request' ? undefined : queue.find((x) => x.id === input.id);
  const id = input.action === 'request' ? input.booking : review?.booking;
  const b = (await enquiries(tx, p)).find((e) => e.id === id);
  if (!b || !b.price) return requireThat(false, 'Choose a current priced enquiry.');
  const plan = controls.find((x) => x.code === b.plan);
  if (input.action === 'request') {
    permit(access.request);
    current(
      b.revision === input.revision &&
        plan?.revision === b.price.revision &&
        !queue.some((x) => x.booking === b.id),
    );
    requireThat(plan && !b.price.approval, 'Amend the enquiry for a fresh quotation.');
    const policy = plan.data.tariff ? JSON.parse(plan.data.tariff) : undefined;
    requireThat(
      !policy?.reasons || policy.reasons.split(',').includes(input.reasonCode),
      'Select a configured reason code.',
    );
    const price = calculate(plan, b.start, b.end, b.guests, input.discount);
    requireThat(price, 'The proposed price falls below the floor or has no valid coverage.');
    const proposal: Proposal = {
      price,
      discount: input.discount,
      reasonCode: input.reasonCode,
      evidence: input.evidence,
      exception: input.discount > (policy?.maxDiscount ?? 0),
    };
    const key = randomUUID();
    await tx.$executeRaw`insert into booking_concessions(id,property_id,booking,revision,proposal,reason,requester) values(${key},${p},${b.id},${b.revision},${JSON.stringify(proposal)}::jsonb,${input.reason},${user.id})`;
    await audit(b.id, b.price, { key, proposal });
    return { id: key };
  }
  requireThat(review, 'Review no longer pending.');
  permit(access.approve);
  if (review.requester === user.id)
    await evidence(tx, p, user.id, 'booking_concessions', review.id, authority(user, p));
  if (input.action === 'Approve') {
    permit(!review.proposal.exception || access.exception);
    current(plan?.revision === review.proposal.price.revision);
    const approved = { ...review.proposal.price, approval: review.id };
    current(
      await tx.$executeRaw`update hotel_bookings set price_snapshot=${JSON.stringify(approved)}::jsonb,nightly=${approved.lines[0].total},revision=revision+1 where property_id=${p} and id=${b.id} and revision=${b.revision} and state='Enquiry'`,
    );
  }
  current(
    await tx.$executeRaw`update booking_concessions set decision=${input.action},reviewer=${user.id},review_reason=${input.reason},reviewed=now() where id=${review.id} and property_id=${p} and decision is null`,
  );
  await audit(b.id, b.price, { review, decision: input.action });
  return { id: review.id };
}
@Controller('api/v1/admin/booking-pricing/:propertyId')
@UseGuards(JwtAuthGuard)
export class BookingPricingController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  show(@CurrentUser() user: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.db.$transaction((tx) => pricingSnapshot(tx, p, user), {
      isolationLevel: 'RepeatableRead',
    });
  }
  @Post()
  change(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(pricingInput)) input: Input,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (input.action !== 'preview' && !this.auth.verifyStepUp(step, user.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to change the pricing settings.',
        },
      });
    return this.db.$transaction((tx) => pricingAction(tx, p, user, input), { timeout: 30000 });
  }
}
