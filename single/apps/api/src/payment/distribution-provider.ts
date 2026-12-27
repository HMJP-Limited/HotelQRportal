import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { type CollectionGateway } from './collection-gateway.js';
import { active, catchUp, event } from './distribution-ledger.js';
import { requireValid, type Policy, staticShares } from './distribution.js';
const acct = z.object({
  subaccount_code: z.string().regex(/^ACCT_[a-zA-Z0-9]+$/),
  account_number: z.string().regex(/^\d{10}$/),
  settlement_bank: z.string(),
  active: z.literal(true),
  is_verified: z.boolean(),
  currency: z.literal('NGN').optional(),
  id: z.number().int(),
});
const fingerprint = (s: string) => createHash('sha256').update(s).digest('hex');
export type Bank = {
  name: string;
  bank: string;
  bankCode: string;
  last: string;
  hash: string;
  recipient: string;
  provider: number;
  verified: boolean;
};
export async function register(
  db: PrismaClient,
  gw: CollectionGateway,
  p: string,
  actor: string,
  bank: string,
  code?: string,
  number?: string,
  name?: string,
) {
  const resolve = async (n: string) =>
    z
      .object({ account_name: z.string().trim().min(1), account_number: z.literal(n) })
      .parse(await gw.call('bank/resolve?account_number=' + n + '&bank_code=' + bank));
  if (!code) {
    requireValid(number && name, 'Enter a bank account and business name');
    await resolve(number);
  }
  const a = acct.parse(
    code
      ? await gw.call('subaccount/' + code)
      : await gw.call('subaccount', {
          business_name: name,
          settlement_bank: bank,
          account_number: number,
          percentage_charge: 0,
        }),
  );
  const resolved = await resolve(a.account_number);
  const banks = z
    .array(z.object({ code: z.string(), name: z.string() }))
    .parse(await gw.call('bank?country=nigeria&perPage=100'));
  requireValid(
    banks.some((b) => b.code === bank && b.name.toLowerCase() === a.settlement_bank.toLowerCase()),
    'Confirm the selected bank matches the subaccount.',
  );
  const key = a.subaccount_code;
  requireValid(
    (!code || key === code) && (!number || number === a.account_number),
    'Bank mismatch',
  );
  const recipient = z
    .object({
      recipient_code: z.string().regex(/^RCP_[a-zA-Z0-9]+$/),
      active: z.literal(true),
      details: z.object({
        account_number: z.literal(a.account_number),
        bank_code: z.literal(bank),
      }),
    })
    .parse(
      await gw.call('transferrecipient', {
        type: 'nuban',
        name: resolved.account_name,
        account_number: a.account_number,
        bank_code: bank,
        currency: 'NGN',
      }),
    );
  const details: Bank = {
    name: resolved.account_name,
    bank: a.settlement_bank,
    bankCode: bank,
    hash: fingerprint(bank + ':' + a.account_number),
    last: a.account_number.slice(-4),
    recipient: recipient.recipient_code,
    provider: a.id,
    verified: a.is_verified,
  };
  await db.$transaction(async (tx) => {
    const wrote =
      await tx.$executeRaw`insert into ps_banks(property_id,code,details) values(${p},${key},${JSON.stringify(details)}::jsonb) on conflict(code) do update set details=excluded.details where ps_banks.property_id=excluded.property_id and ps_banks.details-'verified'=excluded.details-'verified'`;
    requireValid(wrote, 'Bank details changed. Register a new destination.');
    await event(tx, p, actor, 'bank', key, 'Registered •••• ' + details.last);
  });
  return { code: key };
}
export async function verifyBank(gw: CollectionGateway, code: string, b: Bank) {
  const a = acct.parse(await gw.call('subaccount/' + code));
  requireValid(
    b.verified &&
      a.is_verified &&
      a.subaccount_code === code &&
      a.id === b.provider &&
      a.settlement_bank === b.bank &&
      fingerprint(b.bankCode + ':' + a.account_number) === b.hash,
    'Beneficiary changed or unverified. Review bank details.',
  );
}
export async function verifyPool(db: PrismaClient, gw: CollectionGateway, p: string, c: Policy) {
  const verified = new Set<string>();
  for (const a of c.pools) {
    const account = await db.collectionAccount.findFirstOrThrow({
      where: { id: a.account, propertyId: p, memberId: null },
    });
    const data = z
      .object({
        active: z.literal(true),
        assigned: z.literal(true),
        account_number: z.literal(account.number),
        split_config: z.unknown(),
      })
      .parse(await gw.call('dedicated_account/' + encodeURIComponent(account.providerId)));
    const config =
      typeof data.split_config === 'string' ? JSON.parse(data.split_config) : data.split_config;
    requireValid(
      config?.split_code === a.code,
      'The Paystack DVA must already have this fixed split code.',
    );
    const shares = staticShares(
      c,
      c.profiles.find((q) => q.id === a.profile)!,
    );
    const key = a.code + JSON.stringify(shares);
    if (verified.has(key)) continue;
    let found: { id: number } | undefined;
    for (let page = 1; page <= 100; page++) {
      const list = z
        .array(z.object({ split_code: z.string(), id: z.number() }))
        .parse(await gw.call('split?perPage=100&page=' + page));
      found = list.find((v) => v.split_code === a.code);
      if (found || list.length < 100) break;
    }
    requireValid(found, 'Cannot verify this split code.');
    const check = z
      .object({
        split_code: z.literal(a.code),
        currency: z.literal('NGN'),
        active: z.literal(true),
        bearer_type: z.literal('account'),
        type: z.literal('percentage'),
        subaccounts: z.array(
          z.object({ share: z.number(), subaccount: z.object({ subaccount_code: z.string() }) }),
        ),
      })
      .parse(await gw.call('split/' + found.id));
    requireValid(
      check.subaccounts.length === shares.length &&
        shares.every((s) =>
          check.subaccounts.some(
            (t) => t.subaccount.subaccount_code === s.subaccount && s.share === t.share,
          ),
        ),
      'Dedicated account percentages do not match this profile.',
    );
    verified.add(key);
  }
}
const result = z.object({
  reference: z.string(),
  status: z.string(),
  amount: z.number(),
  currency: z.literal('NGN'),
  recipient: z.union([z.string(), z.object({ recipient_code: z.string() })]),
  fees: z.int().optional(),
});
export async function checkTransfer(
  db: PrismaClient,
  gw: CollectionGateway,
  p: string,
  ref: string,
) {
  const [line] = await db.$queryRaw<
    { recipient: string; amount: number; code: string }[]
  >`select l.recipient,l.amount,b.details->>'recipient' code from ps_lines l join ps_plans d using(ref) join ps_banks b on b.property_id=d.property_id and b.code=(select e->>'bank' from jsonb_array_elements(d.plan->'entries') e where e->>'id'=l.recipient limit 1) where d.property_id=${p} and l.transfer_ref=${ref}`;
  if (!line) return;
  const r = result.parse(await gw.call('transfer/verify/' + encodeURIComponent(ref)));
  requireValid(
    r.reference === ref &&
      r.amount === line.amount &&
      (typeof r.recipient === 'string' ? r.recipient : r.recipient.recipient_code) === line.code,
    'Transfer mismatch, review manually',
  );
  const status =
    r.status === 'success'
      ? 'paid'
      : ['reversed', 'failed', 'abandoned'].includes(r.status)
        ? 'failed'
        : 'processing';
  await db.$executeRaw`update ps_lines set state=${status},updated=now(),transfer_fee=${r.fees ?? null},evidence=${r.status} where transfer_ref=${ref} and (state='processing' or (state='paid' and ${r.status}='reversed'))`;
}
export async function payout(
  db: PrismaClient,
  gw: CollectionGateway,
  p: string,
  actor: string,
  ref: string,
  to: string,
  note: string,
  authorisedVersion?: number,
  scheduled = false,
) {
  const transfer = 'ps-' + randomUUID();
  const { amount, details, code } = await db.$transaction(async (tx) => {
    await tx.$queryRaw`select 1 from properties where id=${p} for update`;
    const v = await active(tx, p);
    requireValid(v?.config.enabled, 'Distribution is paused');
    requireValid(
      authorisedVersion === undefined || v.version === authorisedVersion,
      'Configuration changed. Refresh approvals.',
    );
    const [l] = await tx.$queryRaw<
      { amount: number; details: Bank; code: string; version: number }[]
    >`select l.amount,b.details,b.code,d.version from ps_lines l join ps_plans d using(ref) join payments t on t.id=d.payment_id join orders o on o.id=d.order_id join ps_banks b on b.property_id=d.property_id and b.code=(select e->>'bank' from jsonb_array_elements(d.plan->'entries') e where e->>'id'=l.recipient limit 1)
 where d.property_id=${p} and d.ref=${ref} and l.recipient=${to} and l.state=${scheduled ? 'scheduled' : 'requested'} and l.maker<>${actor} and d.issue is null and d.recovered=0 and d.plan->>'route'='central' and t.status='captured' and t.provider='paystack' and t."amountMinor"=d.amount and t.currency='NGN' and t."orderId"=o.id and coalesce(t."refundedAmountMinor",0)=0 and o.status not in ('cancelled','voided','refunded') and o."financialRevision"=(d.plan->>'revision')::int and not exists(select from manager_action_requests m where m."orderId"=o.id and m.status in ('approved','pending','executing')) for update of l,d,t,o`;
    requireValid(
      l && v.config.members.some((m) => m.id === to && m.bank === l.code && m.status === 'active'),
      'Check the payment, beneficiary and independent approver.',
    );
    if (scheduled) {
      const allowed = await tx.user.count({
        where: {
          id: actor,
          status: 'active',
          roleAssignments: {
            some: {
              propertyId: p,
              outletId: null,
              role: {
                in: v.config.approvers.includes(actor)
                  ? ['group_admin', 'property_admin', 'accountant']
                  : ['group_admin'],
              },
            },
          },
        },
      });
      requireValid(allowed === 1, 'Payout authority changed');
      const n =
        await tx.$executeRaw`update ps_payout_queue set state='submitted',updated=now() where property_id=${p} and ref=${ref} and recipient=${to} and actor=${actor} and version=${v.version} and due<=now() and state='scheduled'`;
      requireValid(n === 1, 'Schedule no longer active');
    }
    await tx.$executeRaw`update ps_lines set state='processing',checker=${actor},transfer_ref=${transfer},updated=now() where ref=${ref} and recipient=${to}`;
    await event(tx, p, actor, 'transfer authorised', ref, to + ' ' + transfer + ' ' + note);
    return l;
  });
  try {
    await verifyBank(gw, code, details);
    const target = z
      .object({
        active: z.literal(true),
        recipient_code: z.literal(details.recipient),
        details: z.object({ account_number: z.string(), bank_code: z.literal(details.bankCode) }),
      })
      .parse(await gw.call('transferrecipient/' + details.recipient));
    requireValid(
      fingerprint(details.bankCode + ':' + target.details.account_number) === details.hash,
      'Recipient changed',
    );
  } catch {
    await db.$executeRaw`update ps_lines set state='failed',evidence='Recipient check failed before submission' where transfer_ref=${transfer}`;
    throw new Error('Recipient not verified');
  }
  // Never resend an uncertain transfer. Only query the original unique reference.
  const response = await gw.call('transfer', {
    source: 'balance',
    amount,
    recipient: details.recipient,
    reference: transfer,
    currency: 'NGN',
    reason: 'Hotel distribution ' + ref,
  });
  if ((response as { status?: string })?.status === 'otp') {
    await db.$executeRaw`update ps_lines set evidence='Provider OTP approval required. Complete on Paystack.' where transfer_ref=${transfer} and state='processing'`;
    return;
  }
  await checkTransfer(db, gw, p, transfer);
}
export async function sync(db: PrismaClient, p: string, gw: CollectionGateway) {
  await catchUp(db, p, gw);
  const queue = await db.$queryRaw<
    { actor: string; ref: string; recipient: string; version: number; due: Date }[]
  >`select * from ps_payout_queue where property_id=${p} and state='scheduled' and due<=now() order by due limit 50`;
  for (const item of queue)
    try {
      requireValid(Date.now() - +item.due < 3600000, 'Schedule expired');
      await payout(
        db,
        gw,
        p,
        item.actor,
        item.ref,
        item.recipient,
        'Scheduled transfer',
        item.version,
        true,
      );
    } catch {
      await db.$executeRaw`update ps_payout_queue set state='blocked',updated=now() where property_id=${p} and ref=${item.ref} and recipient=${item.recipient} and state='scheduled' and due<=now()`;
    }
  const v = await active(db, p);
  if (v?.config.enabled && v.config.pools.length) {
    for (const entry of v.config.pools) {
      try {
        await verifyPool(db, gw, p, { ...v.config, pools: [entry] });
      } catch {
        const changed = await db.collectionAccount.updateMany({
          where: { propertyId: p, id: entry.account, status: 'active' },
          data: { status: 'suspended' },
        });
        if (changed.count)
          await event(
            db,
            p,
            'system',
            'pool suspended',
            entry.account,
            'Paystack binding could not be verified',
          );
      }
    }
  }
  const pending = await db.$queryRaw<
    { transfer_ref: string }[]
  >`select transfer_ref from ps_lines join ps_plans using(ref) where property_id=${p} and state='processing' order by updated limit 100`;
  for (const row of pending)
    try {
      await checkTransfer(db, gw, p, row.transfer_ref);
    } catch {
      await db.$executeRaw`update ps_lines set evidence=coalesce(evidence,'Awaiting provider verification'),updated=now() where transfer_ref=${row.transfer_ref} and state='processing'`;
    }
  const list = await db.$queryRaw<
    { code: string; details: Bank }[]
  >`select * from ps_banks where property_id=${p}`;
  for (const b of list) {
    const due = await db.$queryRaw<
      { ref: string; providerRef: string; amount: number; recipient: string }[]
    >`select l.ref,t."providerRef",l.amount,l.recipient from ps_plans d join ps_lines l using(ref) join payments t on t.id=d.payment_id where d.property_id=${p} and l.state='expected' and exists(select from jsonb_array_elements(d.plan->'entries') e where e->>'id'=l.recipient and e->>'bank'=${b.code})`;
    if (!due.length) continue;
    for (let batchPage = 1; batchPage <= 100; batchPage++) {
      const batches = z
        .array(
          z.object({
            id: z.number(),
            status: z.string(),
            currency: z.string(),
            total_amount: z.int().optional(),
            effective_amount: z.int().optional(),
          }),
        )
        .parse(
          await gw.call(
            'settlement?status=success&perPage=100&subaccount=' +
              b.details.provider +
              '&page=' +
              batchPage,
          ),
        );
      for (const batch of batches.filter((s) => s.currency === 'NGN' && s.status === 'success')) {
        const refs = new Set<string>();
        for (let page = 1; page <= 100; page++) {
          const rows = z
            .array(z.object({ reference: z.string(), status: z.string(), currency: z.string() }))
            .parse(
              await gw.call('settlement/' + batch.id + '/transactions?perPage=100&page=' + page),
            );
          for (const r of rows)
            if (r.status === 'success' && r.currency === 'NGN') refs.add(r.reference);
          if (rows.length < 100) break;
          requireValid(page < 100, 'Batch incomplete');
        }
        const lines = due.filter((d) => refs.has(d.providerRef));
        const match =
          lines.length === refs.size &&
          lines.reduce((s, r) => s + r.amount, 0) === batch.effective_amount;
        for (const l of lines)
          await db.$executeRaw`update ps_lines set state=${match ? 'settled' : 'variance'},evidence=${'Settlement ' + batch.id + ' • net ' + (batch.effective_amount ?? 'unavailable')},updated=now() where ref=${l.ref} and recipient=${l.recipient} and state='expected'`;
      }
      if (batches.length < 100) break;
      requireValid(batchPage < 100, 'Settlement history incomplete');
    }
  }
}
