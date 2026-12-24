import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Temporal } from '@js-temporal/polyfill';
const entry = z
  .strictObject({
    category: z.enum(['VAT', 'WHT', 'PAYE', 'CIT', 'Development levy', 'State / local']),
    kind: z.enum([
      'Input VAT',
      'Credit note',
      'Debit note',
      'Assessment',
      'Filed',
      'Payment',
      'Deadline',
      'Tax treatment',
    ]),
    period: z.iso.date(),
    reference: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(/^[\p{L}\p{N}][\p{L}\p{N} ._/-]*$/u),
    amount: z.number().int().min(0).max(1_000_000_000_000),
    evidence: z.string().trim().min(5).max(300),
  })
  .refine((v) =>
    v.kind === 'Deadline' || v.kind === 'Tax treatment'
      ? v.amount === 0
      : v.amount > 0 || v.kind === 'Filed',
  )
  .refine(
    (v) => !['Input VAT', 'Credit note', 'Debit note'].includes(v.kind) || v.category === 'VAT',
  );
export const batch = z.strictObject({ rows: z.array(entry).min(1).max(200) });
type Row = z.infer<typeof entry>;
export async function recordTax(
  tx: Prisma.TransactionClient,
  p: string,
  user: string,
  rows: Row[],
  prepare: boolean,
  file: boolean,
) {
  if (rows.some((r) => (['Filed', 'Payment'].includes(r.kind) ? !file : !prepare)))
    throw new ForbiddenException('Additional tax privileges required.');
  await tx.$queryRaw`select id from properties where id=${p} for update`;
  for (const r of rows) {
    const month = r.period.slice(0, 7);
    if (r.kind === 'Filed') {
      const [state] = await tx.$queryRaw<
        { sealed: boolean; own: boolean }[]
      >`select coalesce(bool_or(kind='Filed'),false) sealed,coalesce(bool_or(actor_id=${user} and kind not in ('Deadline','Payment')),false) as own from oversight_tax where property_id=${p} and category=${r.category} and to_char(period,'YYYY-MM')=${month}`;
      if (state?.own) throw new ForbiddenException('A different person must record the filing.');
      if (state?.sealed) throw new ConflictException('A filing already exists for this month.');
    }
    if (!['Payment', 'Deadline'].includes(r.kind)) {
      const filed =
        await tx.$queryRaw`select id from oversight_tax where property_id=${p} and category=${r.category} and to_char(period,'YYYY-MM')=${month} and kind='Filed' limit 1`;
      if ((filed as unknown[]).length)
        throw new BadRequestException(
          'Closed period. Record a referenced adjustment in an open period.',
        );
    }
    const saved =
      await tx.$executeRaw`insert into oversight_tax(property_id,period,category,kind,reference,amount,evidence,actor_id) values(${p},${r.period}::date,${r.category},${r.kind},${r.reference},${r.amount},${r.evidence},${user}) on conflict do nothing`;
    if (!saved) throw new ConflictException('Duplicate reference. No entries were saved.');
  }
  await tx.auditLog.create({
    data: {
      actorId: user,
      actorType: 'staff',
      propertyId: p,
      action: 'tax.register.recorded',
      targetType: 'property',
      targetId: p,
      after: { references: rows.map((r) => r.reference) },
    },
  });
  return { saved: rows.length };
}
export async function taxLedger(
  tx: Prisma.TransactionClient,
  p: string,
  zone: string,
  start: Date,
  end: Date,
) {
  const day = (d: Date) =>
    Temporal.Instant.fromEpochMilliseconds(+d).toZonedDateTimeISO(zone).toPlainDate().toString();
  return tx.$queryRaw`select t.period::text,t.category,t.kind,t.reference,t.amount::float8,t.evidence,t.recorded,u.name as actor from oversight_tax t left join users u on u.id=t.actor_id where t.property_id=${p} and t.period between ${day(start)}::date and ${day(new Date(+end - 1))}::date order by t.period desc,t.recorded desc`;
}
