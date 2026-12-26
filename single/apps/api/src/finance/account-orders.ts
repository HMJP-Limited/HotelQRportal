import { reviewOrders } from '../finance/order-financials.js';
import { financials, activeLine } from './order-financials.js';
import { BadRequestException } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { auditChanges, modifiedOrders } from '../order/order-change-history.js';
import { requireAccountScope } from './account-dashboard.js';
import {
  billLocation,
  billDestination,
  billPayments,
  billPaymentState,
  dueOnBill,
  netCollected,
} from './bill-balance.js';

const input = z.object({
  propertyId: z.string().uuid(),
  outletId: z.string().uuid().optional(),
  view: z.enum(['all-orders', 'refund-requests', 'order-changes', 'counts']),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  history: z.enum(['0', '1', 'modified']).default('0'),
  q: z.string().trim().max(100).default(''),
});
type RequestRow = {
  id: string;
  orderId: string;
  kind: string;
  amount: number | null;
  reason: string;
  state: string;
  requested: string;
  by: string;
  decision: string | null;
  decided: string | null;
  open: boolean;
};
const size = 25;
export async function accountOrders(db: PrismaClient, actor: StaffUserData, query: unknown) {
  const parsed = input.safeParse(query);
  if (!parsed.success) throw new BadRequestException('Check your order filters.');
  const { propertyId: p, outletId, view, page, history, q } = parsed.data;
  await requireAccountScope(db, actor, p, outletId);
  const scope = Prisma.sql`o."propertyId"=${p} and not o."isSynthetic" ${outletId ? Prisma.sql`and o."outletId"=${outletId}` : Prisma.empty}`;
  const requests = Prisma.sql`
 select x.*,u.name as "by" from (
 select m.id,m."orderId",m.action::text kind,m."amountMinor" amount,m.reason,m.status::text state,
 m."requestedAt" requested,m."requestedBy" requester,m."approvalReason" decision,m."decidedAt" decided,
 m.status::text in ('pending','approved','executing','failed') as open
 from manager_action_requests m where m."propertyId"=${p}
 union all
 select t.id,t."orderId",t.action::text,t."amountMinor",t.payload->>'reason',t.status::text,t."createdAt",t."requestedBy",t.decision,t."decidedAt",t.status='pending'
 from transaction_reviews t join active_orders b on b.id=t."orderId" and b."outletId"=t."outletId" where b."propertyId"=${p}
 union all
 select s.id,s.order_id,s.kind,null,s.reason,s.state,s.created_at,s.requester_id,s.decision,s.decided_at,s.state='open'
 from staff_support_requests s where s.property_id=${p}
 ) x join active_orders o on o.id=x."orderId" left join users u on u.id=x.requester where ${scope}`;
  return db.$transaction(
    async (tx) => {
      if (view === 'counts') {
        const [counts] = await tx.$queryRaw<
          { refunds: number; changes: number }[]
        >`select count(*) filter(where kind='refund')::int refunds,count(*) filter(where kind<>'refund')::int changes from (${requests}) r where r.open`;
        return counts;
      }
      const checks = view === 'all-orders' ? await reviewOrders(tx, [p], outletId) : undefined;
      const hotel = await tx.property.findUniqueOrThrow({
        where: { id: p },
        select: { timeZone: true },
      });
      const modifiedOnly = view === 'order-changes' && history === 'modified';
      const all = view === 'all-orders' || modifiedOnly;
      const pattern = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
      const search = q
        ? Prisma.sql`and (o.number ilike ${pattern} or o."dailyNumber" ilike ${pattern} or l."nameI18n"->>'en' ilike ${pattern} or o.status::text ilike ${pattern} or
 exists(select from rooms where id=o."roomId" and ('Room '||number) ilike ${pattern}) or exists(select from tables where id=o."tableId" and ('Table '||label) ilike ${pattern}) or
 exists(select from order_items i where i."orderId"=o.id and i."menuItemSnapshot"->>'name' ilike ${pattern}))`
        : Prisma.empty;
      const from = Prisma.sql`from active_orders o join outlets l on l.id=o."outletId"
 ${all ? Prisma.empty : Prisma.sql`join (${requests}) r on r."orderId"=o.id`}
 where ${scope} ${search}
 ${modifiedOnly ? Prisma.sql`and o.id in (select "orderId" from (${auditChanges(null, p)}) changes)` : Prisma.empty} ${all ? Prisma.empty : Prisma.sql`and (r.kind='refund')=${view === 'refund-requests'} and (r.open or ${history === '1'})`}`;
      const [result] = await tx.$queryRaw<{ count: number }[]>`select count(*)::int count ${from}`;
      const entries = await tx.$queryRaw<
        (RequestRow & { outlet: string })[]
      >`select l."nameI18n"->>'en' outlet,${all ? Prisma.sql`o.id as "orderId"` : Prisma.sql`r.id,r."orderId",r.kind,r.reason,r.amount,r.state,r.requested,r."by",r.decision,r.decided,r.open`} ${from}
 order by ${all ? Prisma.sql`o."placedAt" desc,o.id` : Prisma.sql`r.requested desc,r.id`} limit ${size} offset ${(page - 1) * size}`;
      const ids = entries.map((r) => r.orderId);
      const orders = await tx.order.findMany({
        where: {
          id: { in: ids },
          propertyId: p,
          retiredBatchId: null,
          isSynthetic: false,
          outletId,
        },
        select: {
          ...billLocation,
          ...billPayments,
          id: true,
          number: true,
          dailyNumber: true,
          status: true,
          paymentMethod: true,
          totalMinor: true,
          currency: true,
          placedAt: true,
          taxMinor: true,
          serviceChargeMinor: true,
          items: {
            select: { menuItemSnapshot: true, quantity: true, linePriceMinor: true, status: true },
          },
        },
      });
      const figures = await financials(tx, orders);
      const modified = await modifiedOrders(tx, p, ids);
      return {
        ...hotel,
        checks,
        page,
        size,
        count: result!.count,
        rows: entries.map(({ outlet, ...request }) => {
          const o = orders.find((o) => o.id === request.orderId)!;
          const state = billPaymentState(o);
          const f = figures.get(o.id);
          return {
            id: all ? o.id : request.id,
            number: o.number,
            record: o.dailyNumber,
            at: o.placedAt,
            outlet,
            destination: billDestination(o),
            status: o.status,
            method: o.paymentMethod,
            total: f?.netTotalMinor ?? o.totalMinor,
            originalTotal: f?.originalTotalMinor,
            voided: f?.voidMinor,
            discount: f?.discountMinor,
            currency: o.currency,
            tax: f?.taxMinor ?? o.taxMinor,
            service: f?.serviceChargeMinor ?? o.serviceChargeMinor,
            paid: netCollected(o),
            due: state === 'pending' || state === 'partial' ? dueOnBill(o) : 0,
            state,
            modified: modified.has(o.id),
            items: o.items.filter(activeLine).map((i) => ({
              name: (i.menuItemSnapshot as { name?: string })?.name ?? 'Item',
              quantity: i.quantity,
              amount: i.linePriceMinor,
              status: i.status,
            })),
            request: all ? undefined : request,
          };
        }),
      };
    },
    { isolationLevel: 'RepeatableRead' },
  );
}
