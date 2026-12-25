import { ConflictException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { bankAccount } from './collection-gateway.js';
import { type CollectionsService, audit } from './collections.service.js';
import { policyOf } from './collections-policy.js';
import { readiness } from './paystack-health.js';

type Profile = {
  first_name: string;
  last_name: string;
  phone: string;
  domain: string;
  revision: number;
};
const revision = z.number().int().positive();
export const generationAction = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('phone'),
      revision,
      phone: z
        .string()
        .trim()
        .regex(/^(?:0|\+234)[789]\d{9}$/),
    })
    .strict(),
  z
    .object({
      type: z.literal('generate'),
      revision,
      provider: z.enum(['titan-paystack', 'wema-bank']),
    })
    .strict(),
]);
export async function generationStatus(db: PrismaClient, p: string) {
  const hotel = await db.property.findUniqueOrThrow({
    where: { id: p },
    select: { collectionPolicy: true },
  });
  const [profile] = await db.$queryRaw<
    Profile[]
  >`SELECT first_name,last_name,phone,domain,revision FROM ps_pool_profiles WHERE property_id=${p}`;
  if (!profile) return { profile: null };
  const issues =
    await db.$queryRaw`SELECT i.reference,i.created,i.state,i.provider_id,i.bank,i.account_name,i.last_four,i.identified,a.status AS imported FROM ps_pool_issues i LEFT JOIN collection_accounts a ON a."propertyId"=i.property_id AND a."providerId"=i.provider_id WHERE i.property_id=${p} ORDER BY i.created DESC LIMIT 100`;
  return { profile, issues, provider: policyOf(hotel.collectionPolicy).provider };
}

export async function changeGeneration(
  service: CollectionsService,
  p: string,
  actor: string,
  input: z.infer<typeof generationAction>,
) {
  const db = service.db;
  const hotel = await db.property.findUniqueOrThrow({
    where: { id: p },
    select: { collectionPolicy: true },
  });
  const cfg = policyOf(hotel.collectionPolicy);
  if (input.type === 'phone') {
    return db.$transaction(async (tx) => {
      const changed =
        await tx.$executeRaw`UPDATE ps_pool_profiles SET phone=${input.phone},revision=revision+1 WHERE property_id=${p} AND revision=${input.revision}`;
      if (!changed) throw new ConflictException('Refresh the generation settings first.');
      await audit(tx, p, actor, 'generation.phone', p, { lastFour: input.phone.slice(-4) });
      return { message: 'Saved for future customers. Existing accounts are unchanged.' };
    });
  }
  const gw = await service.gateway(p);
  const check = await readiness(db, p);
  if (
    !check.current ||
    !check.verified ||
    check.counts.failures ||
    check.diagnostic?.result.environment !== 'Live' ||
    !check.diagnostic.result.providers.includes(input.provider)
  )
    throw new ConflictException(
      'Run live activation checks and verify the webhook and bank first.',
    );
  // Reserve the reference and consume the reviewed revision before contacting Paystack.
  // Replaying the same request can never issue another account.
  const { profile, ref } = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM properties WHERE id=${p} FOR UPDATE`;
    const current = policyOf(
      (
        await tx.property.findUniqueOrThrow({
          where: { id: p },
          select: { collectionPolicy: true },
        })
      ).collectionPolicy,
    );
    if (
      current.version !== cfg.version ||
      current.provider !== input.provider ||
      current.mode !== 'pool'
    )
      throw new ConflictException('Refresh and check the pool bank.');
    const [profile] = await tx.$queryRaw<
      Profile[]
    >`UPDATE ps_pool_profiles SET revision=revision+1 WHERE property_id=${p} AND revision=${input.revision} RETURNING *`;
    if (!profile)
      throw new ConflictException(
        'The profile has changed. Review the latest accounts before continuing.',
      );
    const [counts] = await tx.$queryRaw<
      { pending: number; unimported: number }[]
    >`SELECT count(*) FILTER(WHERE i.state='creating')::int pending,count(*) FILTER(WHERE a.id IS NULL)::int unimported FROM ps_pool_issues i LEFT JOIN collection_accounts a ON a."propertyId"=i.property_id AND a."providerId"=i.provider_id WHERE i.property_id=${p}`;
    if (counts.pending) throw new ConflictException('An account request is already in progress.');
    if (
      counts.unimported +
        (await tx.collectionAccount.count({ where: { propertyId: p, memberId: null } })) >=
      cfg.limit
    )
      throw new ConflictException('Pool capacity reached.');
    for (let attempt = 0; attempt < 10; attempt++) {
      const ref = String(randomInt(10000000, 100000000));
      if (
        await tx.$executeRaw`INSERT INTO ps_pool_issues(reference,property_id,state) VALUES (${ref},${p},'creating') ON CONFLICT DO NOTHING`
      ) {
        await audit(tx, p, actor, 'generation.requested', ref, { bank: input.provider });
        return { profile, ref };
      }
    }
    throw new ConflictException('Could not reserve a unique reference.');
  });
  const email = ref + '@' + profile.domain;
  try {
    const customer = z.object({
      email: z.string(),
      customer_code: z.string().regex(/^CUS_[A-Za-z0-9]+$/),
      metadata: z.object({ reference: z.literal(ref) }),
    });
    const c = customer.parse(
      await gw.call('customer', {
        first_name: profile.first_name,
        last_name: profile.last_name + ' (' + ref + ')',
        phone: profile.phone,
        email,
        metadata: {
          type: 'hotel_collection_pool',
          reference: ref,
          company: profile.first_name + ' ' + profile.last_name,
        },
      }),
    );
    if (c.email !== email) throw Error();
    const saved =
      await db.$executeRaw`UPDATE ps_pool_issues SET customer=${c.customer_code} WHERE reference=${ref} AND property_id=${p} AND state='creating'`;
    if (!saved) throw Error();
    const created = bankAccount.parse(
      await gw.call('dedicated_account', {
        customer: c.customer_code,
        preferred_bank: input.provider,
      }),
    );
    const confirmed = bankAccount.parse(
      await gw.call('dedicated_account/' + encodeURIComponent(created.id)),
    );
    if (
      confirmed.id !== created.id ||
      confirmed.customer.customer_code !== c.customer_code ||
      created.customer.customer_code !== c.customer_code ||
      created.account_number !== confirmed.account_number
    )
      throw Error();
    const detail = customer
      .extend({ identified: z.boolean().nullish() })
      .parse(await gw.call('customer/' + c.customer_code));
    if (detail.email !== email || detail.customer_code !== c.customer_code) throw Error();
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE ps_pool_issues SET provider_id=${confirmed.id},bank=${confirmed.bank.name},account_name=${confirmed.account_name},last_four=${confirmed.account_number.slice(-4)},identified=${detail.identified ?? null},state='verified' WHERE property_id=${p} AND reference=${ref}`;
      await audit(tx, p, actor, 'generation.verified', ref, { providerId: confirmed.id });
    });
    return { message: 'Paystack confirmed ' + ref + '. Review the beneficiary before importing.' };
  } catch {
    await db.$executeRaw`UPDATE ps_pool_issues SET state='review' WHERE property_id=${p} AND reference=${ref} AND state='creating'`;
    await audit(db, p, actor, 'generation.review', ref);
    throw new ConflictException(
      'Check ' + ref + ' in Paystack before taking further action. The account was not imported.',
    );
  }
}
