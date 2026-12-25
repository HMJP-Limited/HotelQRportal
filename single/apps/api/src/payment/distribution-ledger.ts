import { type Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  calculate,
  requireValid,
  selectProfile,
  staticShares,
  type Plan,
  type Policy,
  type Sample,
  type Usage,
} from './distribution.js';
import { discountLabelCredits, orderDiscountLabels } from '../order/discount-labels.js';
import type { CollectionGateway } from './collection-gateway.js';
type Tx = Prisma.TransactionClient;
export type Version = {
  version: number;
  config: Policy;
  author: string;
  status: string;
  created: Date;
  reviewer: string | null;
};
export async function active(db: Tx, p: string) {
  const [v] = await db.$queryRaw<
    Version[]
  >`select * from ps_policies where property_id=${p} and status='active'`;
  return v;
}
export async function event(
  db: Tx,
  p: string,
  actor: string,
  action: string,
  subject: string,
  note: string,
) {
  await db.$executeRaw`insert into ps_events(property_id,actor,action,subject,note) values(${p},${actor},${action},${subject},${note})`;
}
export async function context(
  tx: Tx,
  p: string,
  id: string,
  amount: number,
  channel: Sample['channel'],
  surface: Sample['surface'],
) {
  const o = await tx.order.findFirstOrThrow({
    where: { id, propertyId: p, currency: 'NGN', isSynthetic: false },
    include: {
      property: { select: { timeZone: true } },
      managerActions: discountLabelCredits,
      items: {
        where: { status: { notIn: ['voided', 'cancelled'] } },
        include: {
          outletMenuItem: { select: { menuItem: { select: { id: true, categoryId: true } } } },
        },
      },
    },
  });
  const labels = orderDiscountLabels(o);
  const prorate = (n: number) =>
    Math.round((n * amount) / Math.max(1, o.totalMinor - labels.discountMinor));
  const customer = o.loyaltyAccountId
    ? (await tx.order.count({
        where: {
          propertyId: p,
          loyaltyAccountId: o.loyaltyAccountId,
          placedAt: { lt: o.placedAt },
          isSynthetic: false,
          payments: { some: { status: 'captured' } },
        },
      }))
      ? 'returning'
      : 'new'
    : 'unknown';
  const x: Sample = {
    amount,
    outlet: o.outletId,
    channel,
    surface,
    method: o.paymentMethod,
    category: o.items.flatMap((i) => i.outletMenuItem.menuItem.categoryId ?? []),
    item: o.items.map((i) => i.outletMenuItem.menuItem.id),
    customer,
    type: o.roomId ? 'room' : o.tableId ? 'table' : 'pickup',
    tax: prorate(o.taxMinor),
    service: prorate(o.serviceChargeMinor),
    tip: prorate(o.tipMinor ?? 0),
    delivery: o.idempotencyKey?.startsWith('breakfast:')
      ? amount
      : prorate(
          o.items.reduce(
            (s, i) =>
              s +
              ((i.menuItemSnapshot as { deliveryFee?: boolean } | null)?.deliveryFee
                ? i.linePriceMinor
                : 0),
            0,
          ),
        ),
    discount: prorate(labels.discountMinor + labels.promotionMinor),
    fee: 0,
    date: new Date().toISOString(),
  };
  return { x, tz: o.property.timeZone, revision: o.financialRevision };
}
export async function reserve(
  tx: Tx,
  p: string,
  id: string,
  ref: string,
  amount: number,
  channel: Sample['channel'],
  surface: Sample['surface'],
) {
  const existing = await active(tx, p);
  if (!existing?.config.enabled) return;
  await tx.$queryRaw`select 1 from properties where id=${p} for update`;
  const v = await active(tx, p);
  if (!v?.config.enabled) return;
  const { x, tz, revision } = await context(tx, p, id, amount, channel, surface);
  const profile = selectProfile(v.config, x.outlet);
  if (!profile) return;
  const usage: Usage = {};
  if (profile.rules.some((r) => r.cap) || v.config.members.some((m) => m.cap)) {
    const rows = await tx.$queryRaw<
      { k: string; n: number }[]
    >`select k,sum((e->>'amount')::int)::float8 n from ps_plans d cross join lateral jsonb_array_elements(d.plan->'entries') e cross join lateral (values(e->>'ruleKey'),(e->>'memberKey')) keys(k)
 where d.property_id=${p} and d.created>now()-interval '35 days' and (d.paid is not null or exists(select from collection_allocations a where a.ref=d.ref and a.state in ('active','starting','review')) or exists(select from payments t where t."providerRef"=d.ref and t.status<>'failed') or d.created>now()-interval '10 minutes') group by k`;
    for (const r of rows) if (r.k) usage[r.k] = r.n;
  }
  const calculated = calculate(v.config, profile, x, tz, usage);
  const relevant = Object.fromEntries(
    calculated.entries
      .flatMap((e) => [e.ruleKey, e.memberKey])
      .filter((k) => k && usage[k])
      .map((k) => [k, usage[k]]),
  );
  const plan = { ...calculated, usage: relevant, revision, tz };
  await tx.$executeRaw`insert into ps_plans(property_id,version,ref,order_id,outlet,channel,amount,plan) values(${p},${v.version},${ref},${id},${x.outlet},${channel},${amount},${JSON.stringify(plan)}::jsonb)`;
  return { plan, config: v.config, profile };
}
export function poolSignature(c: Policy, id: string) {
  const profile = c.profiles.find((v) => v.id === id)!;
  return JSON.stringify(staticShares(c, profile));
}
export async function splitCode(db: Tx, p: string, ref: string, gw: CollectionGateway) {
  const [d] = await db.$queryRaw<
    { plan: Plan }[]
  >`select plan from ps_plans where property_id=${p} and ref=${ref}`;
  if (d?.plan.route !== 'native') return;
  const { split_code } = z
    .object({ split_code: z.string().regex(/^SPL_[a-zA-Z0-9]+$/), active: z.literal(true) })
    .parse(await gw.call('split', { ...d.plan.split, currency: 'NGN', name: 'Hotel ' + ref }));
  await db.$executeRaw`update ps_plans set plan=plan||jsonb_build_object('code',${split_code}::text) where property_id=${p} and ref=${ref}`;
  return split_code;
}
export type Row = {
  ref: string;
  plan: Plan & { tz: string; revision: number };
  order_id: string;
  payment_id: string | null;
  fee: number | null;
  config: Policy;
  issue: string | null;
  amount: number;
  version: number;
};
export async function post(
  tx: Tx,
  p: string,
  ref: string,
  payment: string | null,
  fee: number | null,
  at: Date,
) {
  const [v] = await tx.$queryRaw<
    Row[]
  >`select d.*,v.config from ps_plans d join ps_policies v using(property_id,version) where d.property_id=${p} and d.ref=${ref} and (d.paid is null or (d.payment_id=${payment} and d.issue='Processing fee not verified' and ${fee}::int is not null)) for update of d`;
  if (!v) return;
  const old = v.plan;
  let plan = old,
    issue = v.issue === 'Processing fee not verified' ? null : v.issue;
  try {
    const profile = v.config.profiles.find((m) => m.id === old.profile)!;
    if (fee === null && old.route !== 'ledger') issue ??= 'Processing fee not verified';
    plan = {
      ...old,
      ...calculate(v.config, profile, { ...old.input, fee: fee ?? 0 }, old.tz, old.usage),
    };
  } catch {
    issue = 'Fee allocation requires review';
  }
  await tx.$executeRaw`update ps_plans set payment_id=${payment},fee=${fee},paid=${at},issue=${issue},plan=${JSON.stringify(plan)}::jsonb where property_id=${p} and ref=${ref}`;
  // Never show unverified shares as payable. A later verified result may complete posting.
  if (fee === null && old.route !== 'ledger') return;
  for (const [recipient, gross] of Object.entries(plan.amounts)) {
    const bank = plan.entries.find((e) => e.id === recipient)?.bank;
    const state =
      plan.route === 'ledger' || !bank ? 'internal' : plan.route === 'native' ? 'expected' : 'due';
    const amount = gross - plan.charges[recipient]!;
    await tx.$executeRaw`insert into ps_lines(ref,recipient,amount,state) values(${ref},${recipient},${amount},${amount ? state : 'internal'})`;
  }
}
export async function manual(
  tx: Tx,
  p: string,
  order: string,
  key: string,
  amount: number,
  surface: Sample['surface'],
  payment: string | null,
) {
  const ref = 'ledger-' + key;
  if (await reserve(tx, p, order, ref, amount, 'manual', surface))
    await post(tx, p, ref, payment, 0, new Date());
}
export async function catchUp(db: PrismaClient, p: string, gw: CollectionGateway) {
  const rows = await db.$queryRaw<
    {
      ref: string;
      id: string;
      paid: Date;
      provider_ref: string;
      amount: number;
      transaction_id: string;
    }[]
  >`select d.ref,t.id,coalesce(d.paid,t."paidAt",t."capturedAt") paid,t."providerRef" provider_ref,d.amount,t."providerTransactionId" transaction_id
     from ps_plans d join payments t on t."orderId"=d.order_id and
     ((d.channel='hosted' and d.paid is null and t."providerRef"=d.ref) or (d.payment_id=t.id and d.issue='Processing fee not verified'))
     where d.property_id=${p} and t.provider='paystack' and t.status='captured' and t."amountMinor"=d.amount
     and t."providerRef" is not null and t."providerTransactionId" is not null order by d.created desc limit 100`;
  for (const r of rows) {
    // A provider outage on one payment must not prevent refund holds or other reconciliation.
    const verified = await gw.verify(r.provider_ref).catch(() => null);
    if (!verified || verified.amount !== r.amount || verified.id !== r.transaction_id || !r.paid)
      continue;
    await db.$transaction((tx) => post(tx, p, r.ref, r.id, verified.fees ?? null, r.paid));
  }
  await db.$executeRaw`update ps_plans d set issue='Review refund, dispute or revised sale' from orders o left join payments t on t."orderId"=o.id where d.property_id=${p} and o.id=d.order_id and d.paid is not null and d.issue is null and d.recovered=0 and (o.status in ('refunded','cancelled','voided') or o."financialRevision"<>(d.plan->>'revision')::int or (t.id=d.payment_id and (t.status<>'captured' or coalesce(t."refundedAmountMinor",0)>0)))`;
}
