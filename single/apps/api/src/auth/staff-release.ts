import { z } from 'zod';
import { ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
const version = z.string().regex(/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/);
const rank = (v: string) =>
  version.safeParse(v).success ? v.split('.').reduce((n, i) => n * 10000 + Number(i), 0) : -1;
export const releaseFields = z
  .object({
    platform: z.enum(['android', 'ios']),
    minimum: version,
    latest: version,
    url: z
      .string()
      .url()
      .max(512)
      .refine((v) => {
        try {
          const u = new URL(v);
          return (
            u.protocol === 'https:' &&
            !u.username &&
            !u.password &&
            !u.port &&
            !u.hash &&
            ((u.hostname === 'staff.ternopildew.ltd.ng' &&
              !u.search &&
              /^\/downloads\/HotelQR-Staff-Pilot\d+-\d+\.\d+\.\d+\.apk$/.test(u.pathname)) ||
              [
                'play.google.com',
                'apps.apple.com',
                ...(process.env.HOTELQR_UPDATE_HOSTS ?? '').split(','),
              ].includes(u.hostname))
          );
        } catch {
          return false;
        }
      }),
  })
  .strict();
export const orderedVersions = (v: { minimum: string; latest: string }) =>
  rank(v.minimum) <= rank(v.latest);
export const releaseSchema = releaseFields.refine(orderedVersions);
export type Release = z.infer<typeof releaseSchema>;
export async function releases(db: Pick<PrismaClient, '$queryRaw'>, property: string) {
  return db.$queryRaw<
    Release[]
  >`SELECT "platform","minimum","latest","url" FROM "staff_releases" WHERE "propertyId"=${property}`;
}
export function checkVersion(row: Release | undefined, installed?: string | null) {
  if (!row) return;
  const valid = releaseSchema.parse(row);
  if (rank(installed ?? '') < rank(valid.minimum))
    throw new ForbiddenException({
      error: {
        code: 'UPDATE_REQUIRED',
        message: 'Update HotelQR Staff to ' + valid.minimum + ' or later. ' + valid.url,
      },
    });
  if (rank(installed ?? '') < rank(valid.latest)) return valid;
}
