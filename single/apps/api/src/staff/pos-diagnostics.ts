import { BadRequestException, ForbiddenException, HttpException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { digest } from '../auth/mobile-device.js';
import { version } from './pos-release.js';

// No free-form fields or local logs. Telemetry never drives installation state.
const trace = z
  .object({
    id: z.string().uuid(),
    job: z.string().uuid().nullable(),
    request: z.string().uuid().nullable(),
    version,
    outcome: z.enum(['failed', 'installed', 'recovered', 'rolled_back', 'diagnostics']),
    events: z
      .array(
        z
          .object({
            utc: z.number().int().min(0).max(253402300799),
            stage: z.enum([
              'check',
              'manifest',
              'target',
              'recovery',
              'readiness',
              'install',
              'rollback',
              'restore',
              'diagnostics',
            ]),
            code: z.enum([
              'start',
              'root',
              'publisherStore',
              'hash',
              'noCache',
              'verified',
              'signature',
              'chain',
              'missingTimestamp',
              'unexpectedSigner',
              'powershell',
              'timeout',
              'installerExit',
              'complete',
              'download',
              'fallback',
              'web',
              'http',
              'network',
              'tls',
              'publisher',
              'integrity',
              'storage',
              'service',
            ]),
            value: z.number().int().min(-2147483648).max(2147483647),
            file: z
              .string()
              .regex(/^[0-9a-f]{64}$/)
              .nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(64),
  })
  .strict()
  .refine((t) => (t.outcome === 'diagnostics') === !!t.request);
export async function device(tx: Prisma.TransactionClient, header: string) {
  if (!/^Device [a-zA-Z0-9_-]{43}$/.test(header)) throw new ForbiddenException();
  const rows = await tx.$queryRaw<
    { id: string; propertyId: string }[]
  >`SELECT id,"propertyId" FROM staff_devices WHERE platform='windows' AND status='approved' AND digest=${digest(header.slice(7))} ORDER BY id FOR UPDATE`;
  if (rows.length !== 1) throw new ForbiddenException();
  return rows[0];
}
export async function recordTrace(db: PrismaClient, header: string, body: unknown) {
  const parsed = trace.safeParse(body);
  if (!parsed.success) throw new BadRequestException('Invalid update diagnostics.');
  const t = parsed.data;
  return db.$transaction(async (tx) => {
    const { id, propertyId: p } = await device(tx, header);
    const [limit] = await tx.$queryRaw<
      { n: number; duplicate: boolean }[]
    >`SELECT count(*)::int n, bool_or(id=${t.id}::uuid) AS duplicate FROM pos_update_traces WHERE "deviceId"=${id} AND "receivedAt">now()-interval '1 minute'`;
    if (limit.n >= 20 && !limit.duplicate) throw new HttpException('Retry later', 429);
    await tx.$executeRaw`INSERT INTO pos_update_traces ("propertyId","deviceId",id,report) VALUES (${p},${id},${t.id}::uuid,${JSON.stringify(t)}::jsonb) ON CONFLICT DO NOTHING`;
    if (t.request)
      await tx.$executeRaw`DELETE FROM pos_diagnostic_requests WHERE "propertyId"=${p} AND "deviceId"=${id} AND id=${t.request}::uuid`;
    return { received: true };
  });
}
export async function expireTraces(db: PrismaClient) {
  await db.$executeRaw`DELETE FROM pos_update_traces WHERE "receivedAt"<now()-interval '30 days'`;
  await db.$executeRaw`DELETE FROM pos_diagnostic_requests WHERE "requestedAt"<now()-interval '24 hours'`;
}
