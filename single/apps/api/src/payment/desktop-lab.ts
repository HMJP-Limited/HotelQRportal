import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { terminalPolicy } from '../auth/terminal.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { scenarios, simulate } from './paystack-lab.js';

const command = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('create'),
      id: z.uuid(),
      item: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9 .&()'-]{1,36}$/),
      quantity: z.int().min(1).max(99),
      unit: z.int().min(100).max(1000000000),
      source: z.enum(['sandbox', 'simulation']),
    })
    .strict(),
  z.object({ type: z.literal('simulate'), id: z.uuid(), scenario: z.enum(scenarios) }).strict(),
]);

async function authorised(
  tx: Prisma.TransactionClient,
  p: string,
  outlet: string,
  user: StaffUserData,
) {
  if (!user.familyId || user.lockedStation) return;
  // JWT guard has already bound this refresh family to the signed-in device cookie.
  const session = await tx.staffRefreshSession.findFirst({
    where: { id: user.familyId, userId: user.id, revokedAt: null, mobilePlatform: 'windows' },
    select: { mobileDeviceId: true },
  });
  if (!session?.mobileDeviceId) return;
  const [d] = await tx.$queryRaw<
    { id: string; terminal: unknown }[]
  >`select d.id,d.terminal from staff_devices d join ps_lab_terminals t on t.device=d.id and t.property_id=d."propertyId" where d.id=${session.mobileDeviceId} and d.platform='windows' and d.status='approved' and t.property_id=${p} for share of t,d`;
  const policy = terminalPolicy.safeParse(d?.terminal);
  if (d && policy.success && (!policy.data.outletId || policy.data.outletId === outlet))
    return d.id;
}

export async function desktopLab(
  db: PrismaClient,
  p: string,
  outlet: string,
  user: StaffUserData,
  input?: unknown,
) {
  return db.$transaction(async (tx) => {
    const device = await authorised(tx, p, outlet, user);
    if (!device) {
      if (input !== undefined)
        throw new ForbiddenException('Enable testing on this approved terminal in QR Admin.');
      return { enabled: false };
    }
    const actor = user.id;
    let message: string | undefined;
    if (input !== undefined) {
      const parsed = command.safeParse(input);
      if (!parsed.success)
        throw new BadRequestException('Check the test item, quantity and price.');
      const b = parsed.data;
      if (b.type === 'create') {
        const total = b.unit * b.quantity;
        if (total > 1000000000)
          throw new BadRequestException('Test amount exceeds NGN 10,000,000.');
        const [existing] = await tx.$queryRaw<
          { same: boolean }[]
        >`select device=${device} and actor=${actor} and outlet=${outlet} and property_id=${p} and item=${b.item} and quantity=${b.quantity} and amount=${total} and (account is null)=${b.source === 'simulation'} as same from ps_lab_orders where id=${b.id}`;
        if (existing && !existing.same) throw new ConflictException('Start a new test order.');
        if (!existing) {
          let account: string | null = null;
          if (b.source === 'sandbox') {
            const [a] = await tx.$queryRaw<
              { id: string }[]
            >`select a.id from ps_lab_accounts a join ps_compliance g using(property_id) where a.property_id=${p} and a.generation=g.test_revision and g.test_secret is not null and a.state='ready' and a.unused and a.expected=${total} and a.created>now()-interval '29 minutes' order by a.created for share of g for update of a skip locked limit 1`;
            if (!a)
              throw new ConflictException(
                'Create a fresh Test Bank account for this exact total in QR Admin. Each account is used once.',
              );
            account = a.id;
            await tx.$executeRaw`update ps_lab_accounts set unused=false where property_id=${p} and id=${account}`;
          }
          await tx.$executeRaw`insert into ps_lab_orders(id,property_id,device,actor,outlet,item,quantity,amount,account,expires) values(${b.id},${p},${device},${actor},${outlet},${b.item},${b.quantity},${total},${account},coalesce((select created from ps_lab_accounts where property_id=${p} and id=${account}),now())+interval '30 minutes')`;
        }
      } else {
        const [order] = await tx.$queryRaw<
          { amount: number }[]
        >`select amount from ps_lab_orders where id=${b.id} and property_id=${p} and device=${device} and actor=${actor} and outlet=${outlet} and account is null and paid is null and expires>now() for update`;
        if (!order) throw new ConflictException('Select an open simulator order.');
        message = await simulate(tx, p, order.amount, b.scenario, undefined, b.id);
      }
    }
    const orders =
      await tx.$queryRaw`select o.id,o.item,o.quantity,o.amount,o.created,o.expires,o.paid,o.reference,a.number,
 case when o.paid is not null then 'paid' when a.generation<>g.test_revision then 'inactive' when o.expires<=now() then 'expired' else 'open' end as state,
 (select result from ps_lab_events e where e.lab_order=o.id order by e.created desc limit 1) as result
 from ps_lab_orders o join ps_compliance g using(property_id) left join ps_lab_accounts a on a.property_id=o.property_id and a.id=o.account
 where o.property_id=${p} and o.device=${device} and o.actor=${actor} and o.outlet=${outlet} order by o.created desc limit 30`;
    return { enabled: true, message, orders };
  });
}
