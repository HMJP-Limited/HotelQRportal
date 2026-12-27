import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { bankSettings } from '../manager/pos-operations.js';
import { evidence, slipReference } from './terminal-evidence.js';

export const terminalStatement = z
  .array(
    evidence.omit({ checked: true }).extend({
      reference: slipReference,
      amount: z.number().int().positive().max(2147483647),
      currency: z.literal('NGN'),
    }),
  )
  .min(1)
  .max(500);

// Compare an external statement with captured receipts. A file is never authority to take payment.
export async function reviewTerminal(
  tx: Prisma.TransactionClient,
  p: string,
  actor: string,
  rows: z.infer<typeof terminalStatement>,
) {
  const settings = await bankSettings(tx, p);
  const count = new Map<string, number>();
  for (const r of rows) count.set(r.reference, (count.get(r.reference) ?? 0) + 1);
  const slips = await tx.$queryRaw<
    {
      reference: string;
      terminal: string;
      channel: string;
      amount: number;
      site: string;
      number: string;
      valid: boolean;
    }[]
  >`
 select e.reference,e.terminal,e.channel,e.amount,e.outlet_id site,o.number,
 (t.status='captured' and t.currency='NGN' and t."amountMinor"=e.amount and coalesce(t."refundedAmountMinor",0)=0
 and o."outletId"=e.outlet_id and o.status not in ('cancelled','voided','expired') and t.provider='hotel_manual') valid
 from moniepoint_entries e join payments t on t.id=e.payment_id join active_orders o on o.id=t."orderId"
 where e.property_id=${p} and o."propertyId"=${p} and not o."isSynthetic" and not e.simulation and e.reference=any(${[...count.keys()]}::text[])`;
  const byRef = new Map(slips.map((s) => [s.reference, s]));
  const result = rows.map((r, i) => {
    const slip = byRef.get(r.reference),
      device = settings.terminals.find((t) => t.terminal === r.terminal);
    const status =
      count.get(r.reference)! > 1
        ? 'Duplicate in statement'
        : !device
          ? 'Unmapped terminal'
          : !slip
            ? 'No live receipt'
            : device.outlet !== slip.site || slip.terminal !== r.terminal
              ? 'Terminal or outlet differs'
              : slip.channel !== r.channel
                ? 'Channel differs'
                : slip.amount !== r.amount
                  ? 'Amount differs'
                  : !slip.valid
                    ? 'Review payment or reversal'
                    : 'Matched';
    return {
      line: i + 1,
      terminal: r.terminal,
      reference: r.reference.slice(-6),
      amount: r.amount,
      status,
      order: slip?.number,
    };
  });
  const matched = result.filter((r) => r.status === 'Matched');
  const total = matched.reduce((n, r) => n + r.amount, 0);
  const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorId: actor,
      actorType: 'staff',
      targetType: 'property',
      targetId: p,
      action: 'pos.statement.reviewed',
      after: { digest, lines: rows.length, matched: matched.length, total },
    },
  });
  return { digest, total, matched: matched.length, rows: result };
}
