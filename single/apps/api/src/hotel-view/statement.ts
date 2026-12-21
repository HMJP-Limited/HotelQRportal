import type { Prisma, ReportRun } from '@prisma/client';
import type { ReportSnapshot } from '@hotelqr/contracts';
import { z } from 'zod';
import { hotelTrading } from '../finance/trading.js';
import { rules } from './access.js';

export const statementFields = z
  .array(
    z.enum([
      'salesMinor',
      'orders',
      'taxMinor',
      'serviceMinor',
      'tipsMinor',
      'netRevenueMinor',
      'verifiedCostMinor',
      'coverageRate',
      'missing',
      'grossProfitMinor',
      'approvedExpensesMinor',
      'operatingEstimateMinor',
      'marginRate',
    ]),
  )
  .max(13);
export async function addStatement(
  db: Prisma.TransactionClient,
  run: ReportRun,
  snapshot: ReportSnapshot,
) {
  if (!run.scheduleId || run.pack !== 'management' || run.outletIds.length > 1) return snapshot;
  const saved = await db.auditLog.findFirst({
    where: {
      propertyId: run.propertyId,
      action: 'owner.statement.fields',
      targetId: run.scheduleId,
      actorId: run.ownerId,
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  const fields = statementFields.parse((saved?.after as { fields?: unknown } | null)?.fields ?? []);
  if (!fields.length) return snapshot;
  // Never extend a shared report or rely on the privileges at schedule creation.
  const [config] = await db.$queryRaw<
    { settings: unknown }[]
  >`SELECT settings FROM hotel_view_options WHERE property_id=${run.propertyId}`;
  const opts = rules.parse(config?.settings ?? {});
  if (
    !opts.enabled ||
    !opts.exports ||
    !opts.controls ||
    !(await db.roleAssignment.count({
      where: {
        propertyId: run.propertyId,
        outletId: null,
        userId: run.ownerId,
        role: 'group_admin',
        user: { status: 'active' },
      },
    })) ||
    run.recipientIds.length !== 1 ||
    !(await db.reportRecipient.count({
      where: {
        id: run.recipientIds[0],
        propertyId: run.propertyId,
        userId: run.ownerId,
        revokedAt: null,
      },
    }))
  )
    return snapshot;
  const property = await db.property.findUniqueOrThrow({ where: { id: run.propertyId } });
  const currency = property.baseCurrency;
  const review = await hotelTrading(
    db,
    run.propertyId,
    run.timeZone,
    currency,
    run.localFrom,
    run.localTo,
    run.outletIds[0],
  );
  snapshot.tables.unshift({
    id: 'owner_statement',
    title: 'Executive statement',
    note: 'Completed sales by delivery date. Net revenue excludes tax, tips and service charges. Missing cost snapshots leave profit unavailable.',
    columns: [
      { key: 'metric', label: 'Metric', type: 'text' },
      { key: 'value', label: 'Value', type: 'text' },
    ],
    rows: [...new Set(fields)].map((k) => {
      const n = review[k];
      return {
        metric: k
          .replace(/Minor$/, '')
          .replace(/([A-Z])/g, ' $1')
          .replace(/^./, (c) => c.toUpperCase()),
        value:
          n == null
            ? 'Unavailable'
            : k.endsWith('Minor')
              ? currency + ' ' + (n / 100).toFixed(2)
              : k.endsWith('Rate')
                ? (n * 100).toFixed(2) + '%'
                : String(n),
      };
    }),
  });
  return snapshot;
}
