import { requireRelease, unlocked } from './paystack-compliance.js';
import { sync as syncDistribution } from './distribution-provider.js';
import { reserve, post, splitCode, poolSignature } from './distribution-ledger.js';
import { syncSettlements } from './collection-settlements.js';
import {
  Injectable,
  Optional,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import {
  PrismaClient,
  Prisma,
  type CollectionAllocation,
  type CollectionCredit,
} from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { billPayments, dueOnBill, assertNoPendingCorrection } from '../finance/bill-balance.js';
import { IntegrationKeys, deploymentGatewayFields } from '../integrations/integration-keys.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import {
  validityFor,
  policyOf,
  mismatch,
  available,
  minute,
  releaseAt,
  type Policy,
  type Attempt,
  type Surface,
} from './collections-policy.js';
import { CollectionGateway, bankAccount, type Verified } from './collection-gateway.js';

type Tx = Prisma.TransactionClient;
const open = ['starting', 'active'];
const included = {
  ...billPayments,
  property: { select: { checkoutMethods: true, collectionPolicy: true } },
} as const;
type Bill = Prisma.OrderGetPayload<{ include: typeof included }>;
const invalid = (o: Bill) =>
  o.currency !== 'NGN' ||
  o.isSynthetic ||
  !!o.retiredBatchId ||
  ['owner_internal', 'room_charge'].includes(o.paymentMethod) ||
  ['refunded', 'expired', 'voided', 'cancelled'].includes(o.status) ||
  dueOnBill(o) <= 0;
function changed(a: CollectionAllocation, o: Bill) {
  return (
    invalid(o) ||
    o.outletId !== a.outletId ||
    o.financialRevision !== a.revision ||
    dueOnBill(o) !== a.amount
  );
}
export async function audit(
  tx: Tx,
  propertyId: string,
  actorId: string | null,
  action: string,
  targetId: string,
  after: Prisma.InputJsonObject = {},
) {
  await tx.auditLog.create({
    data: {
      propertyId,
      actorType: actorId ? 'staff' : 'system',
      actorId,
      action: 'paystack.' + action,
      targetId,
      targetType: 'collection',
      after,
    },
  });
}
async function lockBill(tx: Tx, p: string, id: string) {
  await tx.$queryRaw`SELECT id FROM orders WHERE id=${id} AND "propertyId"=${p} FOR UPDATE`;
  const o = await tx.order.findFirst({ where: { id, propertyId: p }, include: included });
  if (!o) throw new NotFoundException();
  return o;
}
async function close(tx: Tx, a: CollectionAllocation, p: Policy, state: string) {
  const closedAt = new Date();
  const done = await tx.collectionAllocation.updateMany({
    where: { id: a.id, state: { in: open } },
    data: { state, closedAt },
  });
  if (!done.count) return;
  if (a.accountId) {
    const at = releaseAt(p, closedAt, state === 'paid');
    await tx.collectionAccount.updateMany({
      where: { id: a.accountId, propertyId: a.propertyId, availableAt: { lt: at } },
      data: { availableAt: at },
    });
  }
  if (a.mode === 'terminal')
    await tx.$executeRaw`update ps_delivery set status=${state},updated=now() where property_id=${a.propertyId} and ref=${a.ref}`;
  await audit(tx, a.propertyId, null, 'allocation.' + state, a.id, { order: a.orderId });
}
export async function invalidateAllocation(tx: Tx, orderId: string) {
  const a = await tx.collectionAllocation.findFirst({ where: { orderId, state: { in: open } } });
  if (a) {
    const hotel = await tx.property.findUniqueOrThrow({
      where: { id: a.propertyId },
      select: { collectionPolicy: true },
    });
    await close(tx, a, policyOf(hotel.collectionPolicy), 'superseded');
  }
}
const view = (a: CollectionAllocation) => ({
  mode: a.mode,
  state: a.state,
  amount: a.amount,
  ref: a.ref,
  expires: a.expires,
  details: a.state === 'active' ? a.details : null,
});
export const profileSelect = { collectionPolicy: true, checkoutMethods: true } as const;

async function allocate(
  tx: Tx,
  o: Bill,
  cfg: Policy,
  mode: string,
  actor: string | undefined,
  optional: boolean,
  surface: Surface,
) {
  const p = o.propertyId,
    id = o.id,
    now = new Date();
  const amount = dueOnBill(o);
  const expires = new Date(+now + validityFor(cfg, o, surface) * minute);
  const ref = 'HQ' + randomBytes(9).toString('hex').toUpperCase();
  let accountId: string | undefined, details: Prisma.InputJsonObject | undefined;
  const distribution = await reserve(
    tx,
    p,
    id,
    ref,
    amount,
    mode as 'pool' | 'instant' | 'ussd' | 'terminal',
    surface,
  );
  if (mode === 'pool') {
    const dedicated = distribution?.plan.route === 'native' ? distribution : null;
    const pool =
      dedicated?.config.pools
        .filter((a) => a.profile === dedicated.profile.id)
        .map((a) => a.account) ?? [];
    const signature = dedicated ? poolSignature(dedicated.config, dedicated.profile.id) : '';
    const [health] = await tx.$queryRaw<
      { failed: boolean }[]
    >`SELECT failed OR last_verified < now() - interval '35 minutes' AS failed FROM collection_health WHERE property_id=${p}`;
    if (health?.failed && optional) {
      if (distribution)
        await tx.$executeRaw`delete from ps_plans where property_id=${p} and ref=${ref}`;
      return null;
    }
    if (health?.failed)
      throw new ConflictException('Pool paused pending successful reconciliation.');
    const cutoff = new Date(+now - cfg.same * minute);
    const [account] = await tx.$queryRaw<
      { id: string; name: string; bank: string; number: string }[]
    >`
 SELECT c.id,c.name,c.bank,c.number FROM collection_accounts c
 WHERE c."propertyId"=${p}
 AND (CASE WHEN ${!!dedicated} THEN c.id=any(${pool}::text[]) and exists(select from ps_bindings b where b.property_id=${p} and b.account_id=c.id and b.signature=${signature})
 ELSE not exists(select from ps_bindings b where b.account_id=c.id) END)
 AND c.status='active' AND c."memberId" IS NULL AND c."availableAt"<=${now}
 AND NOT EXISTS(SELECT 1 FROM collection_allocations a WHERE a."accountId"=c.id AND (a.state IN ('active','starting') OR (a.amount=${amount} AND a."closedAt">=${cutoff})))
 ORDER BY c."availableAt",c.id FOR UPDATE SKIP LOCKED LIMIT 1`;
    if (!account && optional) {
      if (distribution)
        await tx.$executeRaw`delete from ps_plans where property_id=${p} and ref=${ref}`;
      return null;
    }
    if (!account)
      throw new ConflictException(
        'No safe account is available. Try again later or ask the cashier.',
      );
    accountId = account.id;
    details = {
      accountNumber: account.number,
      accountName: account.name,
      bankName: account.bank,
    };
  }
  const allocation = await tx.collectionAllocation.create({
    data: {
      propertyId: p,
      orderId: id,
      outletId: o.outletId,
      mode,
      ref,
      accountId,
      amount,
      revision: o.financialRevision,
      state: accountId ? 'active' : 'starting',
      expires,
      details,
    },
  });
  await audit(tx, p, actor ?? null, 'allocated', allocation.id, {
    order: id,
    mode,
    amount,
  });

  return allocation;
}

// New orders are already locked by the surrounding transaction. Never make a network call here.
export async function assignAtPlacement(
  tx: Tx,
  order: {
    id: string;
    propertyId: string;
    outletId: string;
    paymentMethod: string;
    directChannel: string | null;
    isSynthetic: boolean;
  },
  hotel: { collectionPolicy: unknown; checkoutMethods: string[] },
  surface: Surface,
  actor?: string,
) {
  if (!hotel.collectionPolicy || order.isSynthetic) return;
  const cfg = policyOf(hotel.collectionPolicy);
  if (
    !cfg.enabled ||
    cfg.mode !== 'pool' ||
    !cfg.autoAssign ||
    !available(hotel, order.outletId, surface).includes('transfer')
  )
    return;
  if (
    order.directChannel !== 'transfer' &&
    !['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(order.paymentMethod)
  )
    return;
  if (!(await unlocked(tx, order.propertyId))) return;
  const bill = await lockBill(tx, order.propertyId, order.id);
  if (
    invalid(bill) ||
    (await tx.collectionAllocation.count({ where: { orderId: order.id, state: { in: open } } }))
  )
    return;
  const created = await allocate(tx, bill, cfg, 'pool', actor, true, surface);
  if (!created)
    await audit(tx, order.propertyId, actor ?? null, 'allocation.unavailable', order.id);
}
export async function receiptTransfers(
  db: Tx,
  p: string,
  id: string,
  policy: unknown,
  payments?: Array<{
    provider: string;
    reference?: string | null;
    customerReference?: string;
    sender?: string;
    transferReference?: string;
  }>,
) {
  if (!payments?.some((entry) => entry.provider === 'paystack')) return;
  const cfg = policyOf(policy);
  const rows = await db.$queryRaw<
    { lookup: string; ref: string; bank: string | null; last_four: string | null }[]
  >`
 SELECT c.ref,s.bank,s.last_four,c.ref AS lookup FROM collection_credits c LEFT JOIN collection_sender_evidence s ON c.id=s.credit_id
 WHERE c."propertyId"=${p} AND c."orderId"=${id} AND c.state='applied' AND c.channel IN ('bank_transfer','dedicated_nuban')
 UNION ALL SELECT c.ref,s.bank,s.last_four,t."providerRef" FROM collection_credits c join ps_cases x on x.credit=c.id join ps_applications a on a.case_id=x.id join payments t on t.id=a.payment_id LEFT JOIN collection_sender_evidence s ON c.id=s.credit_id where c."propertyId"=${p} and a.order_id=${id}`;
  for (const entry of payments) {
    const row = rows.find((r) => r.lookup === entry.reference);
    if (!row || entry.provider !== 'paystack') continue;
    entry.customerReference = undefined;
    if (cfg.printReference) entry.transferReference = row.ref;
    if (cfg.printSender)
      entry.sender =
        [row.bank, row.last_four ? '******' + row.last_four : null].filter(Boolean).join(' · ') ||
        undefined;
  }
}
@Injectable()
export class CollectionsService {
  constructor(
    readonly db: PrismaClient,
    private keys: IntegrationKeys,
    private config: ConfigService,
    @Optional() private realtime?: RealtimeGateway,
  ) {}
  private log = new Logger('Collections');
  async folioGateway(p: string) {
    // Only the approved property credential may establish the receiving merchant.
    const saved = await this.keys.credentials(p, 'paystack');
    if (!saved?.secretKey?.startsWith('sk_live_')) return;
    return new CollectionGateway(saved);
  }
  async gateway(p: string) {
    const saved = await this.keys.credentials(p, 'paystack');
    return new CollectionGateway(saved ?? deploymentGatewayFields(this.config, 'paystack'));
  }
  async options(p: string, outlet: string, surface: Surface) {
    const hotel = await this.db.property.findUniqueOrThrow({
      where: { id: p },
      select: profileSelect,
    });
    const policy = policyOf(hotel.collectionPolicy);
    const [preferred] = policy.terminals.length
      ? await this.db.$queryRaw<
          { terminal: string }[]
        >`select terminal from ps_preferences where property_id=${p} and outlet=${outlet} and station='*'`
      : [];
    return {
      preferred: preferred?.terminal,
      methods: available(hotel, outlet, surface),
      mode: policy.enabled ? policy.mode : 'off',
      terminals: policy.terminals.filter((t) => t.outlet === outlet).map((t) => t.terminal),
    };
  }
  async start(
    p: string,
    id: string,
    surface: Surface,
    input: Attempt,
    owner: { actor?: string; session?: string; outlet: string },
  ) {
    const gw = await this.gateway(p);
    const a = await this.db.$transaction(async (tx) => {
      await requireRelease(tx, p);
      const o = await lockBill(tx, p, id);
      if (
        o.outletId !== owner.outlet ||
        (!owner.actor &&
          (!owner.session ||
            o.guestSessionId !== owner.session ||
            o.directChannel !== input.channel ||
            o.status !== 'cart_pending'))
      )
        throw new ForbiddenException();
      const cfg = policyOf(o.property.collectionPolicy);
      if (owner.actor && o.status === 'cart_pending')
        throw new ConflictException('Use the guest payment instructions.');
      if (
        await tx.collectionCredit.count({
          where: {
            propertyId: p,
            state: { in: ['review', 'proposed', 'refund_pending', 'refund_failed'] },
            allocationId: {
              in: (
                await tx.collectionAllocation.findMany({
                  where: { orderId: id, propertyId: p, state: 'review' },
                  select: { id: true },
                })
              ).map((a) => a.id),
            },
          },
        })
      )
        throw new ConflictException('Review the previous credit before collecting again.');
      if (!cfg.enabled || !available(o.property, o.outletId, surface).includes(input.channel))
        throw new ForbiddenException('Collection channel disabled');
      if (invalid(o)) throw new ConflictException('This order has no payable balance.');
      await assertNoPendingCorrection(tx, id);
      if (
        await tx.payment.count({
          where: { orderId: id, status: { in: ['initializing', 'pending', 'authorised'] } },
        })
      )
        throw new ConflictException('Resolve the other payment first.');
      const now = new Date();
      const current = await tx.collectionAllocation.findFirst({
        where: { propertyId: p, orderId: id, state: { in: open } },
      });
      if (input.renewRef) {
        if (
          !owner.actor ||
          input.channel !== 'transfer' ||
          input.replacePoolRef ||
          cfg.mode !== 'pool' ||
          current?.ref !== input.renewRef ||
          current.mode !== 'pool' ||
          current.state !== 'active'
        )
          throw new ConflictException('Refresh this payment instruction.');
        await close(tx, current, cfg, 'superseded');
        const next = await allocate(tx, o, cfg, 'pool', owner.actor, false, surface);
        if (!next) throw new ConflictException('No replacement available');
        return { allocation: next, fresh: false };
      }
      if (
        input.replacePoolRef &&
        (!owner.actor ||
          current?.mode !== 'pool' ||
          current.ref !== input.replacePoolRef ||
          input.channel === 'transfer')
      )
        throw new ConflictException('Refresh the active instruction.');
      if (current) {
        if (input.replacePoolRef) await close(tx, current, cfg, 'superseded');
        else if (current.expires > now && !changed(current, o)) {
          if (
            (current.mode === 'pool' || current.mode === 'instant' ? 'transfer' : current.mode) !==
            input.channel
          )
            throw new ConflictException('Another payment is in progress.');
          return { allocation: current, fresh: false };
        } else await close(tx, current, cfg, 'expired');
      }
      const mode = input.channel === 'transfer' ? cfg.mode : input.channel;
      if (
        mode === 'terminal' &&
        !cfg.terminals.some((t) => t.terminal === input.terminal && t.outlet === o.outletId)
      )
        throw new ForbiddenException();
      if (mode !== 'pool' && !input.email)
        throw new BadRequestException('A customer email is required.');
      const allocation = await allocate(tx, o, cfg, mode, owner.actor, false, surface);
      if (allocation && mode === 'terminal')
        await tx.$executeRaw`insert into ps_delivery(property_id,ref,actor,terminal,status) values(${p},${allocation.ref},${owner.actor},${input.terminal!},'starting')`;
      if (!allocation) throw new ConflictException('Account unavailable.');
      return { allocation, fresh: true };
    });
    const row = a.allocation;
    if (!a.fresh || row.accountId) return view(row);
    // A timeout is an unknown outcome. Keep the reservation, never send a second push.
    const split = await splitCode(this.db, p, row.ref, gw);
    const details = await gw.open(
      input,
      row.ref,
      row.amount,
      row.expires,
      async (invoice) => {
        // Persist the invoice first so a lost push response can still be reconciled.
        await this.db.$transaction(async (tx) => {
          const bill = await lockBill(tx, p, id);
          if (changed(row, bill) || row.expires <= new Date())
            throw new ConflictException('The order has changed.');
          const result = await tx.collectionAllocation.updateMany({
            where: { id: row.id, propertyId: p, state: 'starting' },
            data: { details: invoice },
          });
          if (!result.count) throw new ConflictException('The payment is no longer active.');
        });
      },
      split,
    );
    if (row.mode === 'terminal')
      await this.db
        .$executeRaw`update ps_delivery set status='sent',updated=now() where property_id=${p} and ref=${row.ref} and status='starting'`;
    const expiry = 'expiry' in details && details.expiry ? new Date(details.expiry) : row.expires;
    const updated = await this.db.collectionAllocation.updateMany({
      where: { id: row.id, propertyId: p, state: 'starting' },
      data: { details: JSON.parse(JSON.stringify(details)), state: 'active', expires: expiry },
    });
    if (!updated.count) return this.status(p, id);
    return view({
      ...row,
      expires: expiry,
      state: 'active',
      details: JSON.parse(JSON.stringify(details)),
    });
  }
  async status(p: string, id: string) {
    const o = await this.db.order.findFirstOrThrow({
      where: { propertyId: p, id },
      include: included,
    });
    const a = await this.db.collectionAllocation.findFirst({
      where: { propertyId: p, orderId: id },
      orderBy: { createdAt: 'desc' },
    });
    if (
      ['voided', 'cancelled', 'expired', 'refunded'].includes(o.status) ||
      o.paymentMethod === 'owner_internal'
    )
      return { state: 'closed' };
    if (!dueOnBill(o)) return { state: 'paid' };
    if (!a) return { state: 'none' };
    if (a.state === 'review') return { state: 'review' };
    if (a.expires <= new Date() || changed(a, o)) return { state: 'expired' };
    if (
      a.accountId &&
      !(await this.db.collectionAccount.count({ where: { id: a.accountId, status: 'active' } }))
    )
      return { state: 'review' };
    return view(a);
  }
  async expire() {
    const found = await this.db.collectionAllocation.findMany({
      where: { state: { in: open } },
      select: { id: true, orderId: true, propertyId: true },
    });
    for (const r of found)
      await this.db.$transaction(async (tx) => {
        const o = await lockBill(tx, r.propertyId, r.orderId);
        const a = await tx.collectionAllocation.findFirst({
          where: { id: r.id, state: { in: open } },
        });
        if (a && (changed(a, o) || a.expires <= new Date()))
          await close(
            tx,
            a,
            policyOf(o.property.collectionPolicy),
            changed(a, o) ? 'changed' : 'expired',
          );
      });
  }

  private async capture(tx: Tx, o: Bill, c: CollectionCredit) {
    if (invalid(o) || dueOnBill(o) !== c.amount)
      throw new ConflictException('Balance changed. Review the credit.');
    await assertNoPendingCorrection(tx, o.id);
    if (
      await tx.payment.count({
        where: { orderId: o.id, status: { in: ['initializing', 'pending', 'authorised'] } },
      })
    )
      throw new ConflictException('Another payment is in progress.');
    const payment = await tx.payment.create({
      data: {
        orderId: o.id,
        provider: 'paystack',
        method: c.channel === 'pos' ? 'card' : c.channel === 'ussd' ? 'ussd' : 'bank_transfer',
        amountMinor: c.amount,
        currency: 'NGN',
        status: 'captured',
        paidAt: c.paidAt,
        capturedAt: new Date(),
        providerRef: c.ref,
        providerTransactionId: c.transactionId,
        idempotencyKey: 'paystack-collection:' + c.transactionId,
      },
    });
    if (c.allocationId) {
      const allocation = await tx.collectionAllocation.findFirst({
        where: { id: c.allocationId, propertyId: o.propertyId, orderId: o.id, amount: c.amount },
      });
      if (allocation) await post(tx, o.propertyId, allocation.ref, payment.id, c.fee, c.paidAt);
    }
    const next = o.status === 'cart_pending' ? 'placed' : o.status;
    await tx.order.update({
      where: { id: o.id },
      data: { revision: { increment: 1 }, status: next },
    });
    await tx.orderEvent.create({
      data: {
        orderId: o.id,
        revision: o.revision + 1,
        actorType: 'system',
        note: 'Paystack collection verified',
        fromStatus: o.status,
        toStatus: next,
      },
    });
    await audit(tx, o.propertyId, null, 'captured', o.id, {
      payment: payment.id,
      credit: c.id,
      amount: c.amount,
    });
    return { id: o.id, outlet: o.outletId, placed: o.status === 'cart_pending' };
  }
  async notify(result?: { id: string; outlet: string; placed: boolean }) {
    if (!result || !this.realtime) return;
    try {
      if (result.placed) await this.realtime.publishPlacedOrder(result.id);
      this.realtime.emitOrderUpdated(result.outlet, { orderId: result.id, payment: 'captured' });
    } catch {
      this.log.warn('Payment posted. Realtime refresh unavailable.');
    }
  }
  private signalCollection(p: string, outlet?: string) {
    // An unavailable socket must never turn a committed credit into a failed callback.
    try {
      this.realtime?.collectionsChanged(p, outlet);
    } catch {
      this.log.warn('Payment saved. Collection monitor will refresh on the next poll.');
    }
  }
  async receive(p: string, v: Verified, invoiceId?: string) {
    const paidAt = new Date(v.paid_at);
    const result = await this.db.$transaction(
      async (tx) => {
        // Serialise duplicate webhooks and manual rechecks before testing balances.
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${v.reference},0))`;
        if (
          (await tx.collectionCredit.count({
            where: { OR: [{ ref: v.reference }, { transactionId: v.id }] },
          })) ||
          (await tx.payment.count({ where: { providerRef: v.reference } }))
        )
          return;
        const dest = v.authorization?.receiver_bank_account_number;
        const acct =
          dest && v.channel === 'dedicated_nuban'
            ? await tx.collectionAccount.findFirst({ where: { number: dest, propertyId: p } })
            : null;
        // Bank transfers can arrive before a generated DVA joins the local pool.
        // Only claim a pre-import credit with evidence from this property's issuance.
        const beforeImport = !acct || paidAt < acct.createdAt;
        const customer = v.customer?.customer_code;
        const [issued] =
          beforeImport &&
          v.channel === 'dedicated_nuban' &&
          customer &&
          dest &&
          /^\d{10}$/.test(dest)
            ? await tx.$queryRaw<{ reference: string }[]>`
                SELECT reference FROM ps_pool_issues
                WHERE property_id=${p} AND state='verified' AND customer=${customer}
                  AND last_four=${dest.slice(-4)} AND created <= ${paidAt}
                  AND provider_id IS NOT NULL
                UNION ALL
                SELECT 'provider '||provider_id FROM ps_inventory
                WHERE property_id=${p} AND customer=${customer} AND confirmed_at IS NOT NULL
                  AND last_four=${dest.slice(-4)} AND confirmed_at<=${paidAt} LIMIT 1`
            : [];
        const candidates = await tx.collectionAllocation.findMany({
          take: 2,
          where: {
            propertyId: p,
            ...(invoiceId
              ? { mode: 'terminal', details: { path: ['invoiceId'], equals: invoiceId } }
              : { ref: v.reference }),
          },
        });
        const exact = candidates.length === 1 ? candidates[0] : undefined;
        if (acct && beforeImport && !issued) return;
        if (!acct && !exact && !['pos', 'dedicated_nuban'].includes(v.channel)) return;
        if (
          !exact &&
          v.channel === 'pos' &&
          !invoiceId &&
          Date.now() - paidAt.getTime() < 120000 &&
          (await tx.collectionAllocation.count({
            where: { propertyId: p, state: { in: open }, mode: 'terminal' },
          }))
        )
          return;
        if (
          !issued &&
          !acct &&
          !exact &&
          !(await tx.collectionAllocation.count({
            where: {
              propertyId: p,
              createdAt: { lte: paidAt },
              mode: v.channel === 'pos' ? 'terminal' : 'pool',
            },
          }))
        )
          return;
        const a = issued
          ? null
          : acct
            ? await tx.collectionAllocation.findFirst({
                where: { propertyId: p, accountId: acct.id, state: { in: open } },
              })
            : exact;
        const o = a ? await lockBill(tx, p, a.orderId) : null;
        const cfg = policyOf(
          (await tx.property.findUniqueOrThrow({ where: { id: p }, select: profileSelect }))
            .collectionPolicy,
        );
        const accountId = issued ? undefined : (acct?.id ?? a?.accountId);
        if (accountId)
          await tx.$queryRaw`SELECT id FROM collection_accounts WHERE id=${accountId} AND "propertyId"=${p} FOR UPDATE`;
        const active =
          acct &&
          acct.customer === v.customer?.customer_code &&
          (await tx.collectionAccount.count({
            where: { id: acct.id, status: 'active', propertyId: p },
          }));
        const conflict = candidates.length > 1 || (acct && exact && exact.id !== a?.id);
        const wallet =
          !conflict &&
          active &&
          acct?.memberId &&
          paidAt >= acct.createdAt &&
          paidAt <= new Date(Date.now() + 60000) &&
          cfg.wallets &&
          (await tx.loyaltyAccount.count({
            where: { id: acct.memberId, propertyId: p, status: 'active' },
          }));
        let reason = '';
        if (!wallet) {
          if (conflict) reason = 'Conflicting payment instructions';
          else if (issued) reason = 'Transfer before DVA import · ' + issued.reference;
          else if (!a || !o) reason = 'No matching active instruction';
          else if (
            !(await tx.collectionAllocation.count({ where: { id: a.id, state: { in: open } } })) ||
            paidAt < a.createdAt ||
            paidAt > a.expires ||
            a.expires <= new Date() ||
            paidAt > new Date(Date.now() + 60000)
          )
            reason = 'Late or inactive instruction';
          else if (changed(a, o)) reason = 'Bill changed or settled';
          else if (a.amount !== v.amount)
            reason = mismatch(a.amount, v.amount, cfg.largeExcessPercent);
          else if (a.mode === 'pool') {
            if (!active || !acct || acct.id !== a.accountId) reason = 'Account identity mismatch';
            else if (
              (await tx.collectionAllocation.count({
                where: { accountId: acct.id, id: { not: a.id } },
              })) &&
              !v.authorization?.narration
                ?.toUpperCase()
                .split(/[^A-Z0-9]+/)
                .includes(a.ref)
            )
              reason = 'Recycled account without matching order reference';
          } else if (
            a.mode === 'terminal'
              ? v.channel !== 'pos' || !invoiceId
              : a.mode === 'ussd'
                ? v.channel !== 'ussd'
                : v.channel !== 'bank_transfer'
          )
            reason = 'Payment channel mismatch';
          if (
            !reason &&
            o &&
            ((await tx.managerActionRequest.count({
              where: {
                orderId: o.id,
                status: { in: ['pending', 'approved', 'executing', 'failed'] },
              },
            })) ||
              (await tx.payment.count({
                where: { orderId: o.id, status: { in: ['initializing', 'pending', 'authorised'] } },
              })))
          )
            reason = 'Payment or correction pending';
        }
        const credit = await tx.collectionCredit.create({
          data: {
            propertyId: p,
            ref: v.reference,
            transactionId: v.id,
            amount: v.amount,
            channel: v.channel,
            fee: v.fees,
            paidAt,
            accountId,
            allocationId: a?.id,
            orderId: reason ? null : o?.id,
            state: reason ? 'review' : wallet ? 'wallet' : 'applied',
            reason,
          },
        });
        if (['dedicated_nuban', 'bank_transfer'].includes(v.channel)) {
          const last =
            v.authorization?.sender_bank_account_number?.trim().match(/([0-9]{4})$/)?.[1] ?? null;
          const bank =
            v.authorization?.sender_bank
              ?.split('')
              .map((char) => (char.charCodeAt(0) < 32 ? ' ' : char))
              .join('')
              .trim()
              .slice(0, 96) || null;
          if (last || bank)
            await tx.$executeRaw`INSERT INTO collection_sender_evidence(credit_id,bank,last_four) VALUES (${credit.id},${bank},${last})`;
        }
        if (wallet && acct?.memberId) {
          await tx.walletPosting.create({
            data: { propertyId: p, memberId: acct.memberId, amount: v.amount, ref: v.reference },
          });
          await audit(tx, p, null, 'wallet.credit', credit.id, { amount: v.amount });
          return;
        }
        if (reason) {
          if (accountId)
            await tx.collectionAccount.updateMany({
              where: { propertyId: p, id: accountId, status: { notIn: ['retiring', 'retired'] } },
              data: { status: 'quarantine' },
            });
          if (a && open.includes(a.state)) await close(tx, a, cfg, 'review');
          await audit(tx, p, null, 'exception', credit.id, { reason, amount: v.amount });
          return { review: true, outlet: a?.outletId };
        }
        const posted = await this.capture(tx, o!, credit);
        await close(tx, a!, cfg, 'paid');
        return posted;
      },
      { isolationLevel: 'Serializable', timeout: 12000 },
    );
    if (result) this.signalCollection(p, result.outlet);
    if (result && !('review' in result)) await this.notify(result);
  }
  async resolve(
    p: string,
    id: string,
    actor: string,
    orderNumber: string,
    note: string,
    approve: boolean,
  ) {
    const result = await this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM collection_credits WHERE id=${id} AND "propertyId"=${p} FOR UPDATE`;
        const c = await tx.collectionCredit.findFirstOrThrow({
          where: { id, propertyId: p, state: 'review' },
        });
        const target = await tx.order.findFirstOrThrow({
          where: { propertyId: p, number: orderNumber },
        });
        if (
          c.accountId &&
          (await tx.collectionAccount.count({
            where: { id: c.accountId, memberId: { not: null } },
          }))
        )
          throw new ConflictException('Guest deposits require wallet review.');
        if (approve && (c.proposer === actor || c.proposedOrder !== target.id || !c.proposer))
          throw new ForbiddenException('A different reviewer must approve the proposed order.');
        const o = await lockBill(tx, p, target.id);
        if (invalid(o) || dueOnBill(o) !== c.amount)
          throw new ConflictException('Choose an open order with the exact balance.');
        await tx.collectionCredit.update({
          where: { id },
          data: approve
            ? { state: 'applied', orderId: target.id }
            : { proposedOrder: target.id, proposer: actor },
        });
        await audit(tx, p, actor, approve ? 'exception.approved' : 'exception.proposed', id, {
          note,
          orderNumber,
        });
        if (approve) {
          await invalidateAllocation(tx, o.id);
          return this.capture(tx, o, c);
        }
      },
      { isolationLevel: 'Serializable' },
    );
    if (result) this.signalCollection(p, result.outlet);
    await this.notify(result);
    return { ok: true };
  }
  async importAccount(
    p: string,
    actor: string,
    providerId: string,
    memberId?: string,
    expectedCustomer?: string,
  ) {
    const gw = await this.gateway(p);
    const response = await gw.call('dedicated_account/' + encodeURIComponent(providerId));
    const account = bankAccount.parse(response);
    const raw = (response as { split_config?: unknown }).split_config;
    const attached =
      raw &&
      raw !== 'null' &&
      raw !== '{}' &&
      Object.keys(typeof raw === 'string' ? JSON.parse(raw) : raw).length;
    if (memberId && attached)
      throw new ConflictException('Use a standalone account for wallet deposits.');
    if (
      account.id !== providerId ||
      (expectedCustomer && expectedCustomer !== account.customer.customer_code)
    )
      throw new ConflictException('Account verification mismatch.');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM properties WHERE id=${p} FOR UPDATE`;
      const cfg = policyOf(
        (await tx.property.findUniqueOrThrow({ where: { id: p }, select: profileSelect }))
          .collectionPolicy,
      );
      if (memberId) {
        if (
          !cfg.wallets ||
          !(await tx.loyaltyAccount.count({
            where: { id: memberId, propertyId: p, status: 'active' },
          }))
        )
          throw new ForbiddenException();
      } else if (
        (await tx.collectionAccount.count({
          where: { propertyId: p, memberId: null, status: { not: 'retired' } },
        })) >= cfg.limit
      )
        throw new ConflictException('Pool limit reached.');
      const [record] = await tx.$queryRaw<
        { retirement: string | null; confirmed: boolean }[]
      >`select retirement,(confirmed_at is not null and eligible and beneficiary=${account.account_name} and last_four=${account.account_number.slice(-4)} and bank=${account.bank.name} and customer=${account.customer.customer_code}) confirmed from ps_inventory where property_id=${p} and provider_id=${providerId}`;
      if (record?.retirement)
        throw new ConflictException('Account retirement is in progress or complete.');
      if (!memberId && !expectedCustomer && !record?.confirmed)
        throw new ConflictException(
          'Sync and verify the beneficiary name in Testing & Compliance first.',
        );
      const row = await tx.collectionAccount.create({
        data: {
          propertyId: p,
          providerId,
          status: !memberId && !record?.confirmed ? 'suspended' : attached ? 'reserve' : 'active',
          number: account.account_number,
          bank: account.bank.name,
          name: account.account_name,
          customer: account.customer.customer_code,
          memberId,
        },
      });
      if (attached)
        await tx.$executeRaw`insert into ps_bindings(property_id,account_id,signature,code) values(${p},${row.id},'pending','pending')`;
      await audit(tx, p, actor, 'account.imported', row.id, {
        memberId: memberId ?? null,
        providerId,
      });
      return { id: row.id };
    });
  }
  async provision(p: string, actor: string, customer: string, memberId?: string) {
    await requireRelease(this.db, p);
    const cfg = policyOf(
      (await this.db.property.findUniqueOrThrow({ where: { id: p }, select: profileSelect }))
        .collectionPolicy,
    );
    if (memberId && !cfg.wallets) throw new ForbiddenException();
    const gw = await this.gateway(p);
    const account = bankAccount.parse(
      await gw.call('dedicated_account', { customer, preferred_bank: cfg.provider }),
    );
    return this.importAccount(p, actor, account.id, memberId, customer);
  }

  async invoice(p: string, code: string) {
    const row = await this.db.collectionAllocation.findFirst({
      where: { propertyId: p, mode: 'terminal', details: { path: ['invoiceId'], equals: code } },
    });
    if (!row) return;
    const gw = await this.gateway(p);
    const payload = z
      .object({
        request_code: z.string(),
        offline_reference: z.string(),
        transactions: z.array(z.object({ status: z.string(), reference: z.string() })),
      })
      .safeParse(await gw.call('paymentrequest/' + encodeURIComponent(code)));
    if (
      !payload.success ||
      payload.data.request_code !== code ||
      payload.data.offline_reference !== (row.details as Record<string, string>).invoice
    )
      return;
    for (const t of payload.data.transactions.filter((t) => t.status === 'success')) {
      const v = await gw.verify(t.reference);
      await this.receive(p, v, code);
    }
  }
  async checkInvoices(p: string) {
    const rows = await this.db.collectionAllocation.findMany({
      where: { propertyId: p, state: { in: open }, mode: 'terminal' },
    });
    for (const row of rows) {
      const code = (row.details as Record<string, string>)?.invoiceId;
      if (code) await this.invoice(p, code);
    }
  }
  async replenish(p: string, cfg: Policy) {
    // Activate verified reserves only. Never invent provider identities to meet capacity.
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM properties WHERE id=${p} FOR UPDATE`;
      const spare = await tx.$queryRaw<
        { count: number }[]
      >`SELECT count(*)::int as count FROM collection_accounts c WHERE c."propertyId"=${p} AND c.status='active' AND c."memberId" IS NULL AND c."availableAt"<=now() AND NOT EXISTS(select from ps_bindings b where b.account_id=c.id) AND NOT EXISTS(SELECT FROM collection_allocations a WHERE a."accountId"=c.id AND a.state IN ('starting','active'))`;
      if (spare[0].count >= cfg.low) return;
      const active = await tx.collectionAccount.count({
        where: { propertyId: p, memberId: null, status: 'active' },
      });
      const dedicated = await tx.$queryRaw<
        { account_id: string }[]
      >`select account_id from ps_bindings where property_id=${p}`;
      const rows = await tx.collectionAccount.findMany({
        where: {
          propertyId: p,
          status: 'reserve',
          memberId: null,
          id: { notIn: dedicated.map((a) => a.account_id) },
        },
        orderBy: { availableAt: 'asc' },
        take: Math.min(Math.max(0, cfg.limit - active), cfg.batch),
      });
      if (!rows.length) return;
      await tx.collectionAccount.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, status: 'reserve' },
        data: { status: 'active' },
      });
      await audit(tx, p, null, 'reserve.released', p, { count: rows.length });
    });
  }
  async generateReserve(p: string, cfg: Policy) {
    for (let i = 0; i < cfg.batch; i++) {
      const next = await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM properties WHERE id=${p} FOR UPDATE`;
        const hotel = await tx.property.findUniqueOrThrow({
          where: { id: p },
          select: profileSelect,
        });
        const policy = policyOf(hotel.collectionPolicy);
        if (
          !policy.autoExpand ||
          !policy.enabled ||
          policy.mode !== 'pool' ||
          policy.version !== cfg.version
        )
          return;
        const total = await tx.collectionAccount.count({
          where: { propertyId: p, memberId: null, status: { not: 'retired' } },
        });
        const [free] = await tx.$queryRaw<
          { n: number }[]
        >`SELECT count(*)::int AS n FROM collection_accounts c WHERE c."propertyId"=${p} AND c.status='active' AND c."memberId" IS NULL AND c."availableAt"<=now() AND NOT EXISTS(select from ps_bindings where account_id=c.id) AND NOT EXISTS(SELECT FROM collection_allocations a WHERE a."accountId"=c.id AND a.state IN ('starting','active'))`;
        if (total >= cfg.limit || (total >= cfg.target && free.n >= cfg.low)) return;
        const [row] = await tx.$queryRaw<
          { customer: string; actor: string }[]
        >`UPDATE collection_reserve SET state='working',updated=now() WHERE property_id=${p} AND customer=(SELECT customer FROM collection_reserve WHERE property_id=${p} AND state='queued' ORDER BY updated,customer LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING customer,actor`;
        return row;
      });
      if (!next) break;
      try {
        await this.provision(p, next.actor, next.customer);
        await this.db
          .$executeRaw`UPDATE collection_reserve SET state='done',updated=now() WHERE property_id=${p} AND customer=${next.customer}`;
      } catch {
        await this.db
          .$executeRaw`UPDATE collection_reserve SET state='review',updated=now() WHERE property_id=${p} AND customer=${next.customer}`;
        await audit(this.db, p, next.actor, 'reserve.review', p, { customer: next.customer });
        break;
      }
    }
  }
  async reconcile() {
    await this.expire();
    const scopes = await this.db.$queryRaw<
      { property_id: string }[]
    >`select distinct property_id from ps_policies where status='active' and (config->>'enabled'='true' or exists(select from ps_plans d where d.property_id=ps_policies.property_id and d.channel<>'manual'))`;
    for (const s of scopes)
      try {
        await syncDistribution(this.db, s.property_id, await this.gateway(s.property_id));
      } catch {
        this.log.warn('Paystack distribution reconciliation needs attention for ' + s.property_id);
      }
    const hotels = await this.db.property.findMany({
      where: { collectionPolicy: { not: Prisma.DbNull } },
      select: { id: true, collectionPolicy: true },
    });
    for (const h of hotels) {
      const p = h.id,
        cfg = policyOf(h.collectionPolicy);
      if (
        !cfg.enabled &&
        !cfg.wallets &&
        !cfg.settlements &&
        !(await this.db.collectionAllocation.count({
          where: { propertyId: p, state: { in: open } },
        }))
      )
        continue;
      try {
        const gw = await this.gateway(p);
        await this.checkInvoices(p);
        const from = new Date(Date.now() - 72 * 3600000).toISOString();
        for (let page = 1; page <= 100; page++) {
          const rows = z
            .array(z.object({ reference: z.string(), channel: z.string() }))
            .parse(
              await gw.call(
                'transaction?status=success&perPage=100&page=' +
                  page +
                  '&from=' +
                  encodeURIComponent(from),
              ),
            );
          for (const r of rows) {
            if (
              !['dedicated_nuban', 'bank_transfer', 'ussd', 'pos'].includes(r.channel) ||
              (await this.db.collectionCredit.count({ where: { ref: r.reference } })) ||
              (await this.db.payment.count({ where: { providerRef: r.reference } }))
            )
              continue;
            if (
              !r.reference.startsWith('HQ') &&
              r.channel !== 'dedicated_nuban' &&
              r.channel !== 'pos'
            )
              continue;
            await this.receive(p, await gw.verify(r.reference));
          }
          if (rows.length < 100) break;
          if (page === 100) throw new Error('Incomplete reconciliation');
        }
        await this.db
          .$executeRaw`INSERT INTO collection_health(property_id,last_verified) VALUES (${p},now()) ON CONFLICT (property_id) DO UPDATE SET last_verified=now(),failed=false`;
        if (
          cfg.settlements &&
          !(await this.db.auditLog.count({
            where: {
              propertyId: p,
              action: 'paystack.settlement.sync',
              createdAt: { gt: new Date(Date.now() - 6 * 3600000) },
            },
          }))
        ) {
          try {
            await syncSettlements(this.db, gw, p, 'system');
          } catch {
            await audit(this.db, p, null, 'settlement.failed', p);
          }
        }
        if (cfg.enabled && cfg.mode === 'pool' && cfg.autoExpand && (await unlocked(this.db, p))) {
          await this.replenish(p, cfg);
          await this.generateReserve(p, cfg);
        }
      } catch {
        await this.db
          .$executeRaw`INSERT INTO collection_health(property_id,failed) VALUES (${p},true) ON CONFLICT(property_id) DO UPDATE SET failed=true`;
        this.log.warn('Paystack collection reconciliation unavailable for ' + p);
        await audit(this.db, p, null, 'reconciliation.failed', p);
      }
    }
  }
}
