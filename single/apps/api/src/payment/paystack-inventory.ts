import { ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { audit, type CollectionsService } from './collections.service.js';
import { bankAccount } from './collection-gateway.js';
import { enroll } from './paystack-compliance.js';

const id = z.string().regex(/^\d{1,20}$/);
const note = z.string().trim().min(8).max(300);
export const inventoryInputs = [
  z.object({ type: z.literal('sync') }).strict(),
  z
    .object({ type: z.literal('confirmName'), id, name: z.string().trim().min(1).max(250), note })
    .strict(),
  z
    .object({
      type: z.literal('retire'),
      ids: z.array(id).min(1).max(10),
      note,
      confirmation: z.literal('RETIRE'),
    })
    .strict(),
  z.object({ type: z.literal('replace'), id, replacement: id, note }).strict(),
] as const;

const providerRow = z.object({
  id: z.coerce.string().pipe(id),
  active: z.boolean(),
  assigned: z.boolean(),
  account_name: z.string().nullish(),
  account_number: z.string().regex(/^\d{10}$/),
  bank: z.object({ name: z.string() }),
  customer: z.object({ customer_code: z.string(), email: z.string().optional() }).nullish(),
});
const canonical = (name: string) => name.trim().replace(/\s+/g, ' ').toUpperCase();
export async function inventoryAction(
  service: CollectionsService,
  p: string,
  actor: string,
  b: z.infer<(typeof inventoryInputs)[number]>,
) {
  const db = service.db;
  const gw = await service.gateway(p);
  if (!gw.keys.secretKey.startsWith('sk_live_'))
    throw new ConflictException('The live inventory requires a live Paystack connection.');
  if (b.type === 'sync') {
    const rows = new Map<string, z.infer<typeof providerRow>>();
    for (let page = 1; ; page++) {
      if (page > 50)
        throw new ConflictException(
          'Inventory too large. Sync stopped before applying incomplete results.',
        );
      const block = z
        .array(providerRow)
        .parse(await gw.call('dedicated_account?perPage=50&page=' + page));
      for (const r of block) {
        if (rows.has(r.id))
          throw new ConflictException('Inventory changed during sync. Refresh and retry.');
        rows.set(r.id, r);
      }
      if (block.length < 50) break;
    }
    return db.$transaction(
      async (tx) => {
        await tx.$queryRaw`select id from properties where id=${p} for update`;
        await enroll(tx, p);
        await tx.$executeRaw`update ps_compliance set synced=now() where property_id=${p}`;
        for (const r of rows.values()) {
          const eligible = r.active && r.assigned;
          const last = r.account_number.slice(-4);
          const customer = r.customer?.customer_code ?? null;
          const ref = r.customer?.email?.split('@')[0];
          if (ref && /^[1-9]\d{3,11}$/.test(ref))
            await tx.$executeRaw`insert into ps_reserved_refs(reference,property_id) values(${ref},${p}) on conflict do nothing`;
          await tx.$executeRaw`insert into ps_inventory as i(property_id,provider_id,beneficiary,bank,last_four,customer,eligible)
 values(${p},${r.id},${r.account_name ?? ''},${r.bank.name},${last},${customer},${eligible})
 on conflict(property_id,provider_id) do update set seen=now(),eligible=excluded.eligible,
 beneficiary=coalesce(nullif(excluded.beneficiary,''),i.beneficiary),bank=excluded.bank,last_four=excluded.last_four,customer=coalesce(excluded.customer,i.customer),
 confirmed_at=case when excluded.eligible and (i.beneficiary,i.bank,i.last_four,i.customer) is not distinct from (excluded.beneficiary,excluded.bank,excluded.last_four,excluded.customer) then i.confirmed_at end`;
          if (!eligible) {
            await tx.$executeRaw`update ps_inventory set retirement='retired',retired_at=now() where property_id=${p} and provider_id=${r.id} and retirement in ('pending','uncertain') and last_four=${last}`;
          }
        }
        // Missing or changed accounts cannot receive new assignments. Keep in-flight
        // records available for review and do not auto-release following a later sync.
        await tx.$executeRaw`update ps_inventory set eligible=false,confirmed_at=null where property_id=${p} and seen < (select synced from ps_compliance where property_id=${p})`;
        await tx.$executeRaw`update collection_accounts a set status='suspended' where a."propertyId"=${p} and a."memberId" is null and a.status in ('active','reserve') and not exists(select from ps_inventory i where i.property_id=${p} and i.provider_id=a."providerId" and i.eligible and i.confirmed_at is not null and i.beneficiary=a.name and i.customer=a.customer and i.bank=a.bank and i.last_four=right(a.number,4))`;
        await tx.$executeRaw`update collection_accounts a set status='retired' from ps_inventory i where i.property_id=${p} and i.retirement='retired' and a."propertyId"=i.property_id and a."providerId"=i.provider_id and a.status='retiring'`;
        await audit(tx, p, actor, 'inventory.synced', p, { count: rows.size });
        return {
          message: rows.size + ' provider accounts found. Review discrepancies before importing.',
        };
      },
      { timeout: 30000 },
    );
  }
  if (b.type === 'confirmName') {
    const a = bankAccount.parse(await gw.call('dedicated_account/' + b.id));
    if (a.id !== b.id || canonical(a.account_name) !== canonical(b.name))
      throw new ConflictException('Beneficiary does not match the provider record.');
    return db.$transaction(async (tx) => {
      const n =
        await tx.$executeRaw`update ps_inventory i set confirmed_at=now(),confirmed_by=${actor},evidence=${b.note},customer=${a.customer.customer_code}
 where property_id=${p} and provider_id=${b.id} and eligible and retirement is null and beneficiary=${a.account_name} and last_four=${a.account_number.slice(-4)} and bank=${a.bank.name}
 and not exists(select from collection_accounts c where c."providerId"=${b.id} and (c."propertyId"<>${p} or c."memberId" is not null or c.number<>${a.account_number} or c.customer<>${a.customer.customer_code}))
 and not exists(select from ps_pool_issues s where s.provider_id=${b.id} and s.property_id<>${p})`;
      if (n !== 1)
        throw new ConflictException(
          'Refresh the inventory and verify the property and assignment.',
        );
      await audit(tx, p, actor, 'inventory.name_confirmed', b.id, { name: b.name, note: b.note });
      return { message: 'Beneficiary match recorded. Import is a separate action.' };
    });
  }
  if (b.type === 'replace') {
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`select id from properties where id=${p} for update`;
      const n =
        await tx.$executeRaw`update ps_inventory old set replacement=${b.replacement} where property_id=${p} and provider_id=${b.id} and retirement='retired' and replacement is null and exists(
 select from ps_inventory i join collection_accounts a on a."providerId"=i.provider_id and a."propertyId"=i.property_id
 where i.property_id=${p} and i.provider_id=${b.replacement} and i.confirmed_at is not null and i.retirement is null and i.eligible and a.status='active' and a."memberId" is null and a.name=i.beneficiary
 and not exists(select from ps_inventory x where x.property_id=${p} and x.replacement=i.provider_id))`;
      if (!n)
        throw new ConflictException(
          'Choose a verified, imported and unlinked replacement for a retired account.',
        );
      await audit(tx, p, actor, 'inventory.replaced', b.id, {
        replacement: b.replacement,
        note: b.note,
      });
      return {
        message:
          'Replacement linked. Previous payments and references stay with the original account.',
      };
    });
  }
  // Reserve the whole selection before the first irreversible provider call.
  const targets: z.infer<typeof bankAccount>[] = [];
  for (const key of new Set(b.ids)) {
    const a = bankAccount.parse(await gw.call('dedicated_account/' + key));
    if (a.id !== key) throw new ConflictException('Provider identity changed.');
    targets.push(a);
  }
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`select id from properties where id=${p} for update`;
    for (const a of targets) {
      const [local] = await tx.$queryRaw<
        { id: string }[]
      >`select c.id from collection_accounts c join ps_inventory i on c."propertyId"=i.property_id and c."providerId"=i.provider_id
 where i.property_id=${p} and i.provider_id=${a.id} and i.eligible and i.confirmed_at is not null and i.retirement is null and c.status='suspended' and c."memberId" is null and c."availableAt"<=now()
 and c.number=${a.account_number} and c.customer=${a.customer.customer_code} and c.name=${a.account_name}
 and not exists(select from ps_bindings where account_id=c.id)
 and not exists(select from collection_allocations where "accountId"=c.id and state in ('starting','active','review'))
 and not exists(select from collection_credits where "propertyId"=${p} and ("accountId"=c.id or "accountId" is null) and state in ('review','proposed','refund_pending','refund_failed'))
 for update of c,i`;
      if (!local)
        throw new ConflictException(
          'Suspend each imported account, finish cooldown and resolve outstanding transfers, credits and split bindings first.',
        );
      await tx.collectionAccount.update({ where: { id: local.id }, data: { status: 'retiring' } });
      await tx.$executeRaw`update ps_inventory set retirement='pending',reason=${b.note} where property_id=${p} and provider_id=${a.id}`;
      await audit(tx, p, actor, 'retirement.requested', a.id, { note: b.note });
    }
  });
  const uncertain: string[] = [];
  for (const a of targets) {
    let ok = false;
    try {
      const res = z
        .object({ id: z.coerce.string(), assigned: z.boolean(), account_number: z.string() })
        .parse(await gw.call('dedicated_account/' + a.id, undefined, undefined, 'DELETE'));
      ok = res.id === a.id && !res.assigned && res.account_number === a.account_number;
    } catch {
      /* Unknown outcomes stay frozen until a provider sync. */
    }
    if (!ok) uncertain.push(a.id);
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`update ps_inventory set retirement=${ok ? 'retired' : 'uncertain'},retired_at=${ok ? new Date() : null} where property_id=${p} and provider_id=${a.id} and retirement='pending'`;
      if (ok)
        await tx.collectionAccount.updateMany({
          where: { propertyId: p, providerId: a.id, status: 'retiring' },
          data: { status: 'retired' },
        });
      await audit(tx, p, actor, ok ? 'retirement.confirmed' : 'retirement.uncertain', a.id);
    });
  }
  return {
    message: uncertain.length
      ? 'Frozen pending verification. Sync and check provider IDs ' + uncertain.join(', ')
      : targets.length + ' accounts retired. History retained.',
  };
}
