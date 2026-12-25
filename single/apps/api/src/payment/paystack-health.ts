import { ConflictException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { available, type Policy } from './collections-policy.js';
import type { CollectionGateway } from './collection-gateway.js';

type Tx = Prisma.TransactionClient;
const id = z.union([z.number().int().safe(), z.string()]).transform(String);
const terminals = z.array(z.object({ terminal_id: z.string(), name: z.string().nullish() }));
const endpoints = z.array(
  z.object({ webhook_url: z.string(), webhook_url_code: z.string(), enabled: z.boolean() }),
);
export async function diagnostics(
  db: PrismaClient,
  gw: CollectionGateway,
  p: string,
  ping: boolean,
) {
  const revision = await keyRevision(db, p);
  const target =
    (process.env.SUPERADMIN_PUBLIC_ORIGIN ?? '').replace(/\/$/, '') +
    '/api/v1/payments/paystack/' +
    p +
    '/webhook';
  const errors: string[] = [];
  async function read<T>(path: string, shape: z.ZodType<T>, otherwise: T): Promise<T> {
    try {
      return shape.parse(await gw.call(path));
    } catch {
      errors.push(path.split('?')[0]);
      return otherwise;
    }
  }
  const urls = await read('integration/webhooks/endpoints', endpoints, []);
  const endpoint = urls.find((x) => x.enabled && x.webhook_url === target);
  const detail = endpoint
    ? await read(
        'integration/webhooks/endpoints/' + encodeURIComponent(endpoint.webhook_url_code),
        z.object({ events: z.unknown() }),
        { events: {} },
      )
    : { events: {} };
  const events = JSON.stringify(detail.events) ?? '';
  const missing = [
    'charge.success',
    'paymentrequest.success',
    'refund.processed',
    'refund.failed',
    'charge.dispute.create',
    'charge.dispute.resolve',
    'transfer.success',
    'transfer.reversed',
    'transfer.failed',
  ].filter((e) => !events.includes('"' + e + '"'));
  let delivered = false;
  if (ping && endpoint) {
    const pong = await gw.call(
      'integration/webhooks/endpoints/' + encodeURIComponent(endpoint.webhook_url_code) + '/ping',
      {},
    );
    delivered = z.object({ ok: z.boolean() }).parse(pong).ok;
  }
  const providers = await read(
    'dedicated_account/available_providers',
    z.array(z.object({ provider_slug: z.string() })),
    [],
  );
  const devices = await read('terminal?perPage=100', terminals, []);
  const banks = await read(
    'subaccount?perPage=100',
    z.array(
      z.object({
        subaccount_code: z.string(),
        business_name: z.string(),
        is_verified: z.boolean(),
        active: z.boolean(),
        account_number: z.string(),
      }),
    ),
    [],
  );
  const result = {
    environment: /^(sk|rk)_live_/.test(gw.keys.secretKey) ? 'Live' : 'Test or restricted',
    signing: !!gw.keys.webhookSecret,
    endpoint: !!endpoint,
    missing,
    delivered,
    errors,
    providers: providers.map((r) => r.provider_slug),
    devices,
    banks: banks.map((b) => ({
      code: b.subaccount_code,
      name: b.business_name,
      verified: b.is_verified,
      active: b.active,
      last: b.account_number.slice(-4),
    })),
  };
  await db.$executeRaw`insert into ps_diagnostics(property_id,checked,result,revision) values(${p},now(),${JSON.stringify(result)}::jsonb,${revision}) on conflict(property_id) do update set result=excluded.result,checked=now(),revision=excluded.revision`;
  return result;
}
export async function inventory(gw: CollectionGateway, page: number) {
  const list = z
    .array(
      z.object({
        id,
        account_name: z.string(),
        account_number: z.string(),
        active: z.boolean(),
        assigned: z.boolean(),
        bank: z.object({ name: z.string() }),
      }),
    )
    .parse(await gw.call('dedicated_account?perPage=50&page=' + page));
  return list.map((a) => ({
    id: a.id,
    name: a.account_name,
    last: a.account_number.slice(-4),
    bank: a.bank.name,
    eligible: a.active && a.assigned,
  }));
}
async function keyRevision(db: Tx, p: string) {
  return (
    (
      await db.integrationSecret.findUnique({
        where: { propertyId_service: { propertyId: p, service: 'paystack' } },
        select: { revision: true },
      })
    )?.revision ?? 0
  );
}
type Check = { result: Awaited<ReturnType<typeof diagnostics>>; checked: Date; revision: number };
export async function readiness(db: Tx, p: string) {
  const [diagnostic] = await db.$queryRaw<
    Check[]
  >`select * from ps_diagnostics where property_id=${p}`;
  const [counts] = await db.$queryRaw<
    {
      ready: number;
      bound: number;
      cooling: number;
      busy: number;
      quarantine: number;
      blocked: number;
      inUse: number;
      peak: number;
      last: Date | null;
      last_ok: Date | null;
      failures: number;
      unavailable: number;
    }[]
  >`
 with pool as (select c.*,exists(select from ps_bindings b where b.account_id=c.id) bound,exists(select from collection_allocations a where a."accountId"=c.id and a.state in ('active','starting')) busy from collection_accounts c where c."propertyId"=${p} and c."memberId" is null)
 select count(*) filter(where not bound and status='active' and not busy and "availableAt"<=now())::int ready,
 count(*) filter(where bound)::int bound,count(*) filter(where status='active' and "availableAt">now())::int cooling,
 count(*) filter(where busy)::int busy,count(*) filter(where status='quarantine')::int quarantine,count(*) filter(where status in ('suspended','reserve'))::int blocked,
 count(*) filter(where bound and status='active' and not busy and "availableAt"<=now())::int "inUse",
 (select coalesce(max(n),0)::int from(select count(*) over(order by "placedAt" range between interval '12 hours 30 minutes' preceding and current row) n from orders where "propertyId"=${p} and not "isSynthetic" and "retiredBatchId" is null and "paymentMethod" in ('manual_pos','cash_on_delivery','manual_transfer') and "placedAt">now()-interval '7 days') stats) peak,
 (select max(received) from ps_inbox where property_id=${p}) last,
 (select max(received) from ps_inbox where property_id=${p} and state='done') last_ok,
 (select count(*)::int from ps_inbox where property_id=${p} and (state='failed' or (state<>'done' and received<now()-interval '5 minutes'))) failures,
 (select count(*)::int from audit_logs where "propertyId"=${p} and action='paystack.allocation.unavailable' and "createdAt">now()-interval '24 hours') unavailable from pool`;
  const revision = await keyRevision(db, p);
  const current =
    !!diagnostic && diagnostic.revision === revision && +diagnostic.checked > Date.now() - 86400000;
  const [proof] = await db.$queryRaw<
    { ok: boolean }[]
  >`select exists(select from ps_inbox where property_id=${p} and state='done' and received>now()-interval '24 hours' and received>=coalesce((select "updatedAt" from integration_secrets where "propertyId"=${p} and service='paystack'),timestamp '1970-01-01')) ok`;
  return { diagnostic, counts: counts!, current, verified: !!proof?.ok };
}
export async function activate(db: Tx, p: string, cfg: Policy, classic: string[]) {
  if (!cfg.enabled && !cfg.rulesOnly && !cfg.wallets && !cfg.settlements) return;
  const outlets = await db.outlet.findMany({ where: { propertyId: p }, select: { id: true } });
  const { current, verified, diagnostic, counts } = await readiness(db, p);
  const report = diagnostic?.result;
  if (
    (cfg.enabled || cfg.wallets || cfg.settlements) &&
    (!current || !report?.endpoint || report.missing.length || !verified || counts.failures)
  )
    throw new ConflictException(
      'Run diagnostics and verify a signed webhook within 24 hours. Resolve failed events before activation.',
    );
  if (cfg.enabled && (cfg.critical > cfg.low || cfg.low > cfg.target))
    throw new ConflictException('Check critical, low and target thresholds.');
  for (const { id } of outlets)
    for (const surface of ['guest', 'desktop', 'staff', 'mobile'] as const) {
      const methods = available({ collectionPolicy: cfg, checkoutMethods: classic }, id, surface);
      if (surface === 'guest' && !methods.length)
        throw new ConflictException('An outlet has no usable guest payment method.');
      if (
        cfg.mode === 'pool' &&
        methods.includes('transfer') &&
        (!counts.ready || !report?.providers.includes(cfg.provider))
      )
        throw new ConflictException(
          'Verify the preferred bank and provide a free general account before enabling pool collections.',
        );
      if (
        methods.includes('terminal') &&
        !cfg.terminals.some(
          (t) => t.outlet === id && report?.devices.some((d) => d.terminal_id === t.terminal),
        )
      )
        throw new ConflictException('Verify the terminal mapping before activation.');
    }
}
