import { evidence } from '../auth/business-policy.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  amount,
  current,
  dayOffset,
  permit,
  requireThat,
  save,
  type Ctx,
  type Tx,
} from './model.js';
import { invoices } from './management-accounts.js';
import { rule } from './registration-gate.js';
import { money } from './pay-engine.js';
import { issueInvoice } from './company-fiscal.js';
import type { Booking } from './booking-lifecycle.js';

const services = ['lodging', 'extras', 'outlets'] as const;
type Service = (typeof services)[number];
const base = {
  booking: z.uuid(),
  id: z.uuid(),
  token: z.string().length(64),
  evidence: z.string().trim().min(3).max(100),
};
export const creditAction = z.discriminatedUnion('op', [
  z.strictObject({
    ...base,
    op: z.literal('reserve'),
    company: z.string().max(20),
    service: z.enum(services),
    total: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/),
  }),
  z.strictObject({
    ...base,
    op: z.literal('creditReview'),
    reservation: z.uuid(),
    approve: z.boolean(),
  }),
]);
type Row = {
  id: string;
  booking: string;
  company: string;
  guest: string;
  service: Service;
  amount: number;
  requester: string;
  reviewer: string | null;
  state: 'reserved' | 'approved';
  exception: boolean;
};
type Profile = ReturnType<typeof rule<'debtors'>>['profiles'][number];
export function openCredit(tx: Tx, p: string) {
  return tx.$queryRaw<
    Row[]
  >`select id,booking,company,guest,service,amount,requester,reviewer,state,exception from reception_credit where property_id=${p} and state in ('approved','reserved') order by id`;
}
const sum = (rows: Row[]) => rows.reduce((n, row) => n + row.amount, 0);
function exposure(c: Ctx, rows: Row[], company: string) {
  const bills = invoices(c.controls, c.today).filter(
    (b) => b.side === 'Receivable' && b.party.toUpperCase() === company,
  );
  return {
    used:
      sum(rows.filter((h) => h.company === company)) +
      bills.reduce((n, b) => n + amount(b.outstanding), 0),
    overdue: bills.some((b) => b.status === 'Overdue'),
  };
}
async function lead(c: Ctx, b: string) {
  const [row] = await c.tx.$queryRaw<
    { guest_id: string }[]
  >`select guest_id from guest_register where property_id=${c.p} and booking=${b} and role='Lead' and arrived is not null and departed is null and cardinality(candidates)=0`;
  return row?.guest_id;
}
type Limits = Record<Service, number>;
function check(
  c: Ctx,
  rows: Row[],
  profile: Profile,
  limits: Limits,
  b: string,
  service: Service,
  n: number,
) {
  const risk = exposure(c, rows, profile.code);
  const active = rows.filter((r) => r.booking === b && r.service === service);
  requireThat(
    n > 0 && profile.services.includes(service) && n + sum(active) <= limits[service],
    'Check the authorised service and remaining charge.',
  );
  requireThat(
    !risk.overdue && risk.used + n <= (profile.ceiling + profile.extraLimit) * 100,
    'Resolve overdue invoices or insufficient company credit.',
  );
  return risk.used + n > profile.ceiling * 100;
}
export async function creditPanel(
  c: Ctx,
  b: Booking,
  can: (k: string) => boolean,
  finance: boolean,
  rows: Row[],
) {
  const policy = rule(c, 'debtors');
  if (!policy.enabled || b.state !== 'In house' || !['reserve', 'underwrite'].some(can)) return;
  const guest = await lead(c, b.id);
  const profiles = policy.profiles.filter((t) => t.travellers.includes(guest));
  return {
    guest,
    options: !can('reserve')
      ? []
      : profiles.map((t) => {
          const e = exposure(c, rows, t.code);
          return {
            code: t.code,
            name: t.name,
            services: t.services,
            available: Math.max(0, t.ceiling * 100 - e.used),
            overdue: e.overdue,
          };
        }),
    holds: rows
      .filter((r) => r.booking === b.id)
      .map((r) => {
        const nominated =
          c.authorization === 'Executive MFA' ||
          profiles.some((t) => t.code === r.company && t.approvers.includes(c.who));
        const reviewer =
          finance &&
          can('underwrite') &&
          (c.access.owner || c.approvalConfigured || r.requester !== c.who);
        return {
          id: r.id,
          company: r.company,
          service: r.service,
          amount: r.amount,
          state: r.state,
          exception: r.exception,
          approve:
            reviewer && nominated && r.state === 'reserved' && (!r.exception || can('exception')),
          release:
            (reviewer && (nominated || c.access.owner)) ||
            (r.state === 'reserved' && r.requester === c.who && can('reserve')),
        };
      }),
  };
}
export async function decideCredit(
  c: Ctx,
  b: Booking,
  x: z.infer<typeof creditAction>,
  panel: Awaited<ReturnType<typeof creditPanel>>,
  rows: Row[],
  limits: Limits,
  due: number,
) {
  const { tx, p, who } = c;
  permit(panel && c.currency === 'NGN');
  const policy = rule(c, 'debtors');
  if (x.op === 'reserve') {
    const t = policy.profiles.find((r) => r.code === x.company);
    permit(panel.guest && t && panel.options.some((r) => r.code === x.company));
    const n = amount(x.total);
    const fiscal = rule(c, 'fiscal');
    requireThat(
      fiscal.evidence && fiscal.effective <= c.today,
      'Publish effective invoice rules first.',
    );
    requireThat(
      n <= due - sum(rows.filter((r) => r.booking === b.id && r.state === 'reserved')),
      'Credit exceeds the guest balance.',
    );
    const exception = check(c, rows, t, limits, b.id, x.service, n);
    await tx.$executeRaw`insert into reception_credit(property_id,booking,id,company,guest,service,amount,requester,state,exception,terms) values(${p},${b.id},${x.id},${x.company},${panel.guest},${x.service},${n},${who},'reserved',${exception},${JSON.stringify(t)}::jsonb)`;
    return { message: 'Credit reserved for independent review.', before: 0, after: n };
  }
  const row = rows.find((r) => r.id === x.reservation && r.booking === b.id);
  const item = panel.holds.find((h) => h.id === x.reservation);
  permit(row && item && (x.approve ? item.approve : item.release));
  if (x.approve) {
    const t = policy.profiles.find((r) => r.code === row.company);
    requireThat(
      t && row.guest === panel.guest && row.amount <= due,
      'Recheck guest eligibility and balance.',
    );
    check(
      c,
      rows.filter((r) => r.id !== row.id),
      t,
      limits,
      b.id,
      row.service,
      row.amount,
    );
    if (!row.exception)
      current(
        !check(
          c,
          rows.filter((r) => r.id !== row.id && !r.exception),
          t,
          limits,
          b.id,
          row.service,
          row.amount,
        ),
      );
  }
  if (x.approve && (who === row.requester || c.authorization === 'Executive MFA'))
    await evidence(tx, p, who, 'reception_credit', row.id, c.authorization);
  const state = x.approve ? 'approved' : 'released';
  current(
    await tx.$executeRaw`update reception_credit set state=${state},reviewer=${!x.approve && who === row.requester ? null : who} where property_id=${p} and id=${row.id} and state=${row.state}`,
  );
  return { message: 'Credit ' + state + '.', before: row.state, after: state, amount: row.amount };
}
export async function billCompanies(c: Ctx, b: Booking, rows: Row[], limits: Limits) {
  const result: string[] = [];
  if (!rows.length) return result;
  const guest = await lead(c, b.id);
  const all = await openCredit(c.tx, c.p);
  const [closed] = await c.tx.$queryRaw<
    { found: number }[]
  >`select 1 as found from store_periods22 where property_id=${c.p} and opened_by is null and through_day>=${c.today}::date`;
  requireThat(!closed, 'Posting period closed');
  const policy = rule(c, 'debtors');
  const offset = { lodging: 0, extras: 0, outlets: 0 };
  for (const r of rows) {
    const t = policy.profiles.find((t) => t.code === r.company);
    requireThat(
      policy.enabled &&
        t &&
        r.state === 'approved' &&
        r.reviewer &&
        (t.approvers.includes(r.reviewer) ||
          (
            await c.tx.$queryRaw<
              { id: string }[]
            >`select id from hotel_direct_decisions where property_id=${c.p} and target='reception_credit' and reference=${r.id} and actor=${r.reviewer} and basis='Executive MFA'`
          ).length > 0) &&
        guest === r.guest &&
        t.travellers.includes(guest),
      'Resolve company approval or eligibility before checkout.',
    );
    check(
      c,
      all.filter((x) => x.id !== r.id),
      t,
      limits,
      b.id,
      r.service,
      r.amount,
    );
    if (!r.exception)
      current(
        !check(
          c,
          all.filter((x) => x.id !== r.id && !x.exception),
          t,
          limits,
          b.id,
          r.service,
          r.amount,
        ),
      );
    const number = await issueInvoice(c, b, r.id, r.service, r.amount, offset[r.service], {
      company: r.company,
      agreement: t.agreement,
      reviewer: r.reviewer,
    });
    offset[r.service] += r.amount;
    await save(
      c,
      'TradeBill',
      number,
      {
        code: number,
        party: r.company,
        side: 'Receivable',
        ledger:
          r.service === 'lodging'
            ? 'Accommodation'
            : r.service === 'extras'
              ? 'Stay extras'
              : 'Sales',
        location: 'shared',
        issued: c.today,
        day: dayOffset(c.today, t.term),
        total: money(r.amount),
        reference: number,
        booking: b.id,
      },
      randomUUID(),
    );
    current(
      await c.tx
        .$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${c.p},'shared',${'company/' + r.id},${number},'Company receivables','Room receivables',${r.amount}) on conflict do nothing`,
    );
    current(
      await c.tx
        .$executeRaw`update reception_credit set state='issued' where property_id=${c.p} and id=${r.id} and state='approved'`,
    );
    result.push(number);
  }
  return result;
}
