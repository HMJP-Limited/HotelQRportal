import { allowPosting } from '../foundation/checkout.js';
import {
  creditAction,
  creditPanel,
  decideCredit,
  openCredit,
} from '../foundation/company-credit.js';
import { tender, paymentPanel, reconcile, type ReceiptResult } from './folio-payments.js';
import type { Verified } from '../payment/collection-gateway.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  entries,
  advances,
  append,
  allocate,
  lodging,
  schedule,
} from '../foundation/folio-ledger.js';
import { deskFolios } from '../foundation/desk.js';
import { bookings } from '../foundation/booking-lifecycle.js';
import { permit, requireThat, current, amount, type Ctx } from '../foundation/model.js';
import { rule } from '../foundation/registration-gate.js';

const booking = z.uuid(),
  id = z.uuid(),
  token = z.string().length(64);
const money = z.string().regex(/^\d{1,8}(\.\d{1,2})?$/);
const ref = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_./-]{2,59}$/);
export const folioInput = z.discriminatedUnion('op', [
  ...creditAction.options,
  ...tender.options,
  z.strictObject({ op: z.literal('list'), booking }),
  z.strictObject({
    op: z.literal('match'),
    booking,
    id,
    token,
    reference: ref,
    total: money,
    day: z.iso.date(),
  }),
  z.strictObject({
    op: z.literal('review'),
    booking,
    id,
    token,
    proposal: z.uuid(),
    accept: z.boolean(),
  }),
  z.strictObject({ op: z.literal('post'), booking, id, token }),
  z.strictObject({ op: z.literal('amount'), booking, id, token, total: money }),
  z.strictObject({
    op: z.literal('line'),
    booking,
    id,
    token,
    lines: z.array(z.number().int().nonnegative()).min(1).max(500),
  }),
]);
type Action = z.infer<typeof folioInput>;
type Bill = { first: number; second: number; source: number; lines?: number[] };
export type RecordRow = {
  created: Date;
  id: string;
  actor: string;
  request: Action;
  result: ReceiptResult & { bill?: Bill; basis?: string };
};
type Line = { label: string; value: number };
export function splitBalance(
  lines: Line[],
  paid: number,
  x: Extract<Action, { op: 'line' | 'amount' }>,
): Bill {
  const source = lines.reduce((n, l) => n + l.value, 0) - paid;
  const selected = x.op === 'line' ? x.lines : undefined;
  if (selected)
    requireThat(
      new Set(selected).size === selected.length && selected.every((i) => !!lines[i]),
      'Select each charge once.',
    );
  const first =
    x.op === 'amount' ? amount(x.total) : x.lines.reduce((n, i) => n + lines[i].value, 0);
  requireThat(
    Number.isSafeInteger(source) && first > 0 && first < source,
    'Both shares must have a positive balance. Advances credit the remaining share.',
  );
  return { source, first, second: source - first, ...(selected ? { lines: selected } : {}) };
}
export async function folioDesk(
  c: Ctx,
  r: { tasks: string[]; admin: boolean; finance: boolean },
  x: Action,
  online?: Verified,
) {
  const { tx, p, who } = c;
  const can = (k: string) => r.admin || r.tasks.includes('reception.ledger.' + k);
  const a = rule(c, 'advances'),
    f = rule(c, 'folios');
  const settings = rule(c, 'receipts');
  const credit = creditAction.safeParse(x);
  const debtors = rule(c, 'debtors');
  const payment = tender.safeParse(x);
  permit(
    can('view') &&
      (debtors.enabled ||
        settings.enabled ||
        x.op === 'dismiss' ||
        x.op === 'list' ||
        a.enabled ||
        a.importMatch ||
        f.enabled),
  );
  if (x.op !== 'list') await allowPosting(tx, p, x.booking);
  if (credit.success)
    permit(
      debtors.enabled &&
        (credit.data.op === 'reserve' ? can('reserve') : can('reserve') || can('underwrite')),
    );
  if (x.op !== 'list' && !payment.success && !credit.success)
    permit(
      x.op === 'match'
        ? a.importMatch && r.finance && can('match')
        : x.op === 'review'
          ? a.importMatch && r.finance && can('review')
          : x.op === 'post'
            ? f.enabled && can('post')
            : f.enabled && can('split') && (x.op === 'amount' ? f.byAmount : f.byLine),
    );
  const history = await tx.$queryRaw<
    RecordRow[]
  >`select id,actor,request,result,created from folio_actions where property_id=${p} and booking=${x.booking} order by created desc,id`;
  if (x.op !== 'list') {
    const prior = history.find((h) => h.id === x.id);
    if (prior) {
      current(
        prior.actor === who &&
          JSON.stringify(folioInput.parse(prior.request)) === JSON.stringify(x),
      );
      return prior.result;
    }
  }
  permit(
    debtors.enabled ||
      a.enabled ||
      a.importMatch ||
      f.enabled ||
      settings.enabled ||
      history.some((h) => h.request.op === 'claim'),
  );
  const b = (await bookings(c)).find((y) => y.id === x.booking);
  requireThat(
    b && ['Confirmed', 'In house'].includes(b.state),
    'Select a confirmed or occupied reservation.',
  );
  const active = b.state === 'In house';
  if (active)
    await tx.$queryRaw`select id from room_stays where coalesce("folioGroupId",id)=${b.id} order by id for update`;
  const folio = active ? (await deskFolios(c, b.id))[0] : undefined;
  const records = await entries(c, b.id);
  const { verified, applied } = advances(records),
    paid = Number(b.deposit),
    unmatched = paid - verified;
  requireThat(
    unmatched >= 0 &&
      (!active ||
        (folio &&
          folio.base.accommodation === b.total &&
          folio.base.paid === paid &&
          folio.base.currency === c.currency)),
    'Reconcile the booking and folio.',
  );
  const lines: Line[] = schedule(b).map((l) => ({ label: 'Room · ' + l.date, value: l.total }));
  if (folio?.base.other) lines.push({ label: 'Extras', value: folio.base.other });
  for (const order of folio?.charges ?? [])
    lines.push({ label: 'Outlet · ' + order.number, value: order.value });
  const due = folio?.due ?? b.total - paid;
  const company = folio?.company ?? 0;
  const reserved = folio?.holds.some((h) => h.state === 'reserved');
  const rows = debtors.enabled ? await openCredit(tx, p) : [];
  const creditInfo = await creditPanel(c, b, can, r.finance, rows);
  const split = history.find((h) => h.result.bill);
  const basis = createHash('sha256')
    .update(
      JSON.stringify([
        p,
        b.id,
        b.revision,
        active,
        folio?.base,
        folio?.holds,
        folio?.blocked,
        paid,
        verified,
        applied,
        lines,
        c.currency,
      ]),
    )
    .digest('hex');
  const version = createHash('sha256')
    .update(
      JSON.stringify([
        basis,
        split?.id,
        c.today,
        a,
        f,
        settings,
        c.controls
          .filter((t) => t.kind === 'GuestPolicy' && ['debtors', 'fiscal'].includes(t.code))
          .map((t) => [t.code, t.revision])
          .sort(),
      ]),
    )
    .digest('hex');
  const panel = paymentPanel(c, history, can, r.finance, version);
  const proposals = history.flatMap((h) => {
    const m = h.request;
    if (
      m.op !== 'match' ||
      history.some((j) => j.request.op === 'review' && j.request.proposal === h.id)
    )
      return [];
    return [
      {
        id: h.id,
        reference: m.reference,
        total: m.total,
        day: m.day,
        review: h.actor !== who && can('review') && r.finance && a.importMatch,
        valid: m.token === version,
      },
    ];
  });
  const settled = records
    .filter((e) => e.kind === 'lodging' || e.kind === 'reverse')
    .reduce((n, e) => n + e.amount, 0);
  const ready =
    active &&
    f.enabled &&
    !reserved &&
    !company &&
    !folio?.blocked &&
    !b.financePending &&
    !unmatched &&
    verified === applied;
  if (x.op === 'list')
    return {
      company,
      credit: creditInfo,
      payments: {
        ...panel,
        methods:
          reserved || b.financePending || unmatched || folio?.blocked || due <= 0
            ? []
            : panel.methods,
        posted: history
          .filter((h) => h.result.receipt)
          .map((h) => ({ method: h.result.method, reference: h.result.receipt })),
      },
      lines,
      token: version,
      currency: c.currency,
      paid,
      unmatched,
      verified,
      applied,
      settled,
      due,
      blocked: !!folio?.blocked || b.financePending,
      proposals,
      match: a.importMatch && can('match') && r.finance && unmatched > 0,
      post: active && f.enabled && can('post'),
      byAmount: ready && can('split') && f.byAmount,
      byLine: ready && can('split') && f.byLine,
      bill: split?.result.basis === basis ? split.result.bill : undefined,
      history: records.map((e) => ({
        day: e.day,
        kind: e.kind,
        value: e.amount,
        id: e.id,
        parent: e.parent,
      })),
    };
  current(x.token === version);
  let message: string, bill: Bill | undefined;
  let receipt: ReceiptResult | undefined;
  let change: object | undefined;
  if (credit.success) {
    requireThat(
      folio &&
        ((!b.financePending && !unmatched && !folio.blocked) ||
          (credit.data.op === 'creditReview' && !credit.data.approve)),
      'Resolve open payments and charge exceptions first.',
    );
    const decision = await decideCredit(
      c,
      b,
      credit.data,
      creditInfo,
      rows,
      {
        lodging: folio.base.accommodation,
        extras: folio.base.other,
        outlets: folio.charges.reduce((n, l) => n + l.value, 0),
      },
      due,
    );
    change = decision;
    message = decision.message;
  } else if (payment.success) {
    requireThat(!reserved || payment.data.op === 'dismiss', 'Resolve reserved credit first.');
    requireThat(
      x.op === 'dismiss' || (!unmatched && !folio?.blocked),
      'Resolve unmatched balances or outstanding charges first.',
    );
    receipt = await reconcile(c, b, payment.data, panel, due, online);
    message = receipt.message;
  } else if (x.op === 'match') {
    requireThat(
      !b.financePending &&
        x.day <= c.today &&
        x.day >= '1900-01-01' &&
        amount(x.total) > 0 &&
        amount(x.total) <= unmatched,
      'Check the original receipt date and unmatched balance.',
    );
    message = 'Awaiting independent receipt verification.';
  } else if (x.op === 'review') {
    const m = history.find((h) => h.id === x.proposal)?.request;
    const proposal = proposals.find((h) => h.id === x.proposal);
    requireThat(
      m?.op === 'match' && proposal?.review,
      'A different authorised reviewer is required.',
    );
    if (x.accept) {
      current(proposal.valid && !b.financePending);
      const n = amount(m.total);
      const source = 'reservation/' + m.reference.toLowerCase();
      const [prior] = await tx.$queryRaw<
        { amount: number; reference: string; credit: string }[]
      >`select amount::int,reference,credit from store_postings where property_id=${p} and event=${source}`;
      requireThat(
        !prior ||
          (prior.amount === n &&
            prior.credit === 'Guest advances' &&
            prior.reference === b.reference + ' · ' + m.reference),
        'Receipt conflicts with an existing posting.',
      );
      await append(c, b.id, 'import', n, source, m.day);
      if (active) await allocate(c, b.id, paid, true);
    }
    message = x.accept ? 'Matched without new cash.' : 'Match rejected.';
  } else if (x.op === 'post') {
    requireThat(active, 'Select an occupied room.');
    await lodging(c, b, 'run');
    message = 'Completed nights reconciled.';
  } else {
    requireThat(ready, 'Resolve unverified payments and outstanding postings first.');
    requireThat(x.op === 'line' || x.op === 'amount', 'Unknown folio action.');
    bill = splitBalance(lines, paid, x);
    current(bill.source === due);
    message = 'Split saved. No payment collected.';
  }
  const result = { message, ...change, ...receipt, ...(bill ? { bill, basis } : {}) };
  current(
    (await tx.$executeRaw`insert into folio_actions(property_id,booking,id,actor,request,result) values(${p},${b.id},${x.id},${who},${JSON.stringify(x)}::jsonb,${JSON.stringify(result)}::jsonb) on conflict do nothing`) ===
      1,
  );
  await tx.auditLog.create({
    data: {
      actorType: 'staff',
      actorId: who,
      propertyId: p,
      targetType: 'FolioAction',
      targetId: x.id,
      action: 'folio.' + x.op,
      after: { booking: b.id, ...result },
    },
  });
  return result;
}
