import { drawerEntry } from '../foundation/drawers.js';
import { z } from 'zod';
import { amount, current, permit, requireThat, type Ctx } from '../foundation/model.js';
import { postDeposit } from '../foundation/rooms.js';
import { rule } from '../foundation/registration-gate.js';
import type { Booking } from '../foundation/booking-lifecycle.js';
import type { Verified } from '../payment/collection-gateway.js';
import type { RecordRow } from './folio-desk.js';

const methods = ['cash', 'pos', 'transfer', 'paystack'] as const;
const fields = { booking: z.uuid(), id: z.uuid(), token: z.string().length(64) };
const review = { ...fields, claim: z.uuid() };
const evidence = z.string().trim().min(3).max(80);
const total = z.string().regex(/^\d{1,8}(\.\d{1,2})?$/);
const reference = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{2,59}$/);
export const tender = z.discriminatedUnion('op', [
  z.strictObject({ ...fields, op: z.literal('claim'), method: z.enum(methods), total, reference }),
  z.strictObject({ ...review, op: z.literal('approveCash') }),
  z.strictObject({ ...review, op: z.literal('collectCash'), approval: z.uuid() }),
  z.strictObject({ ...review, op: z.literal('dismiss'), evidence }),
  z.strictObject({
    ...review,
    op: z.literal('verify'),
    merchant: evidence,
    reference,
    total,
    currency: z.string().length(3),
    evidence,
  }),
  z.strictObject({ ...review, op: z.literal('checkOnline') }),
]);
type Tender = z.infer<typeof tender>;
export type ReceiptResult = {
  message: string;
  receipt?: string;
  method?: string;
  transaction?: string;
};
export function paymentPanel(
  c: Ctx,
  history: RecordRow[],
  can: (k: string) => boolean,
  finance: boolean,
  token: string,
) {
  const policy = rule(c, 'receipts');
  const row = history.find(
    (h) =>
      h.request.op === 'claim' &&
      !history.some(
        (d) =>
          'claim' in d.request &&
          d.request.claim === h.id &&
          (d.request.op === 'dismiss' || d.result.receipt),
      ),
  );
  const x = row?.request;
  const list = methods.filter((m) => policy.enabled && policy[m] && can('claim'));
  if (!row || x?.op !== 'claim') return { methods: list };
  const decisions = history.filter((h) => 'claim' in h.request && h.request.claim === row.id);
  const a = decisions.find((h) => h.request.op === 'approveCash');
  const valid = x.token === token && policy.enabled && policy[x.method];
  const independent = row.actor !== c.who;
  const cash = x.method === 'cash';
  const supervise = independent && can('supervise');
  const verify = independent && can('verify') && finance;
  const approved = a && Date.now() < a.created.getTime() + policy.validMinutes * 60000;
  return {
    methods: [],
    pending: {
      id: row.id,
      method: x.method,
      reference: x.reference,
      total: x.total,
      status: !valid
        ? 'Changed terms. Dismiss and resubmit.'
        : a && !approved
          ? 'Approval expired. Supervisor must reapprove.'
          : (decisions[0]?.result.message ?? 'Pending review'),
      approve: valid && cash && supervise && !approved,
      collect:
        valid && cash && approved && a.actor === c.who && supervise && can('collect')
          ? a.id
          : undefined,
      verify: valid && !cash && verify,
      dismiss: cash ? supervise : verify,
    },
  };
}
export async function reconcile(
  c: Ctx,
  b: Booking,
  x: Tender,
  panel: ReturnType<typeof paymentPanel>,
  due: number,
  online?: Verified,
): Promise<ReceiptResult> {
  const { tx, p } = c;
  const policy = rule(c, 'receipts');
  const q = panel.pending;
  if (x.op === 'dismiss') {
    permit(q?.dismiss && q.id === x.claim);
    return { message: 'Claim dismissed without posting.' };
  }
  requireThat(
    policy.enabled && c.currency === 'NGN',
    'Enable reception receipts for an NGN property.',
  );
  const [blocked] =
    (await tx.$queryRaw`select 1 from reception_allocations where property_id=${p} and booking=${b.id}
 union all select 1 from hotel_requests where property_id=${p} and kind='Deposit' and state in ('Pending','Endorsed') and data->>'booking'=${b.id}
 union all select 1 from folio_incidents where property_id=${p} and booking=${b.id}`) as unknown[];
  requireThat(!blocked, 'Resolve offline custody or finance exceptions first.');
  if (x.op === 'claim') {
    permit(!q && panel.methods.includes(x.method));
    const n = amount(x.total);
    requireThat(
      n > 0 && n <= due && n <= policy.limit * 100,
      'Check the balance and receipt limit.',
    );
    const [used] =
      (await tx.$queryRaw`select 1 from folio_entries where property_id=${p} and source=${'reservation/' + x.reference.toLowerCase()}
 union all select 1 from store_postings where property_id=${p} and event in (${'reservation/' + x.reference.toLowerCase()},${'departure/' + x.reference.toLowerCase() + '/payment'})
 union all select 1 from folio_pending fp join folio_actions a using(property_id,booking,id) where fp.property_id=${p} and lower(a.request->>'reference')=lower(${x.reference})`) as unknown[];
    requireThat(!used, 'Receipt already submitted.');
    await drawerEntry(c, 'claim/' + x.id, 'pending', n, x.reference);
    return {
      message:
        x.method === 'cash'
          ? 'Supervisor approval requested. Do not collect yet.'
          : 'Pending independent verification.',
    };
  }
  requireThat(q && q.id === x.claim, 'Refresh the pending receipt.');
  if (x.op === 'approveCash') {
    permit(q.approve);
    return { message: 'Cash approved. Awaiting collection by the approving supervisor.' };
  }
  const n = amount(q.total);
  current(n > 0 && n <= due && n <= policy.limit * 100);
  const mismatch = {
    message: 'Pending accounts review. Evidence missing or mismatched. No payment posted.',
  };
  if (x.op === 'collectCash') permit(q.collect === x.approval);
  else {
    permit(q.verify);
    if (x.op === 'verify') {
      permit(q.method === 'pos' || q.method === 'transfer');
      if (
        x.merchant !== policy.merchant ||
        x.reference !== q.reference ||
        amount(x.total) !== n ||
        x.currency !== c.currency
      )
        return mismatch;
    } else {
      permit(q.method === 'paystack');
      if (
        !online ||
        online.channel !== 'card' ||
        online.reference !== q.reference ||
        online.currency !== c.currency ||
        online.amount !== n ||
        online.status !== 'success'
      )
        return mismatch;
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${q.reference},0))`;
      if (
        (await tx.payment.count({
          where: {
            OR: [
              { providerRef: q.reference },
              { provider: 'paystack', providerTransactionId: online.id },
            ],
          },
        })) ||
        (await tx.collectionAllocation.count({ where: { ref: q.reference } }))
      )
        return mismatch;
      const [issue] =
        (await tx.$queryRaw`select 1 from ps_incidents where property_id=${p} and ref=${q.reference}`) as unknown[];
      if (issue) return mismatch;
      const inserted = await tx.collectionCredit.createMany({
        skipDuplicates: true,
        data: [
          {
            propertyId: p,
            ref: q.reference,
            transactionId: online.id,
            amount: n,
            channel: online.channel,
            paidAt: new Date(online.paid_at),
            fee: online.fees,
            state: 'folio',
            reason: 'folio/' + b.id,
          },
        ],
      });
      if (!inserted.count) return mismatch;
    }
  }
  await postDeposit(
    c,
    b,
    {
      reference: q.reference,
      tenderMethod:
        q.method === 'transfer' ? 'bank' : q.method === 'paystack' ? 'online' : q.method,
      account: q.method === 'cash' ? 'Cash' : 'Bank',
    },
    n,
    false,
    Number(b.deposit) + due,
  );
  return {
    message: 'Verified receipt posted.',
    receipt: q.reference,
    method: q.method,
    transaction: online?.id,
  };
}
