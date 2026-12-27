import { ConflictException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { policyOf } from './collections-policy.js';
import { audit } from './collections.service.js';

type Tx = Prisma.TransactionClient;
export const checks = z
  .object({
    business: z.boolean(),
    naming: z.boolean(),
    reuse: z.boolean(),
    reconciliation: z.boolean(),
  })
  .strict();
export const gateInput = z
  .object({
    type: z.literal('gate'),
    revision: z.int().nonnegative(),
    checks,
    evidence: z.string().trim().max(300),
    command: z.enum(['save', 'release', 'hold']),
    confirmation: z.string().optional(),
  })
  .strict();
export async function enroll(tx: Tx, p: string) {
  await tx.$executeRaw`INSERT INTO ps_compliance(property_id) VALUES(${p}) ON CONFLICT DO NOTHING`;
}
export async function unlocked(tx: Tx, p: string, hosted = false) {
  const [row] = await tx.$queryRaw<
    { released: boolean }[]
  >`SELECT released FROM ps_compliance WHERE property_id=${p} AND (NOT ${hosted} OR revision>0 OR EXISTS(SELECT FROM ps_pool_profiles WHERE property_id=${p})) FOR SHARE`;
  // Legacy hosted-only tenants are independent of the DVA pilot.
  return row?.released ?? hosted;
}
export async function requireRelease(tx: Tx, p: string, hosted = false) {
  if (!(await unlocked(tx, p, hosted)))
    throw new ConflictException(
      'Paystack is on compliance hold. Live collections and generation are disabled.',
    );
}
export async function gate(
  db: PrismaClient,
  p: string,
  actor: string,
  input: z.infer<typeof gateInput>,
) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM properties WHERE id=${p} FOR UPDATE`;
    await enroll(tx, p);
    const [old] = await tx.$queryRaw<
      { revision: number; released: boolean; checks: unknown; evidence: string }[]
    >`SELECT revision,released,checks,evidence FROM ps_compliance WHERE property_id=${p} FOR UPDATE`;
    if (old.revision !== input.revision && input.command !== 'hold')
      throw new ConflictException('Refresh the checklist before saving.');
    const release = input.command === 'release';
    if (
      release &&
      (input.confirmation !== 'RELEASE' ||
        !Object.values(input.checks).every(Boolean) ||
        input.evidence.length < 8)
    )
      throw new ConflictException(
        'Complete every check, record the approval reference and type RELEASE.',
      );
    if (old.released && input.command !== 'hold')
      throw new ConflictException('Place a hold before revising an approval.');
    if (input.command === 'hold') {
      const hotel = await tx.property.findUniqueOrThrow({
        where: { id: p },
        select: { collectionPolicy: true },
      });
      if (hotel.collectionPolicy) {
        const cfg = policyOf(hotel.collectionPolicy);
        await tx.property.update({
          where: { id: p },
          data: {
            collectionPolicy: {
              ...cfg,
              enabled: false,
              wallets: false,
              autoExpand: false,
              version: cfg.version + 1,
            },
          },
        });
      }
    }
    const evidence = input.command === 'hold' ? old.evidence : input.evidence;
    const data = input.command === 'hold' ? old.checks : input.checks;
    await tx.$executeRaw`UPDATE ps_compliance SET released=${release},revision=revision+1,checks=${JSON.stringify(data)}::jsonb,evidence=${evidence},actor=${actor},updated=now() WHERE property_id=${p}`;
    await audit(tx, p, actor, 'compliance.' + input.command, p, {
      revision: old.revision + 1,
      evidence,
      checks: data as Prisma.InputJsonObject,
    });
    return {
      message: release
        ? 'Hold lifted. Review collection settings separately.'
        : input.command === 'hold'
          ? 'Live collections and generation stopped. Existing transfers still require reconciliation.'
          : 'Checklist saved. The hold remains in place.',
    };
  });
}
