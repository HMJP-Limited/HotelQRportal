import { OutletRulesSchema } from '@hotelqr/contracts';
import sharp from 'sharp';
import {
  PrintStyleSchema,
  AutomaticPrintSchema,
  autoDefaults,
  standardStyle,
  type PrintKind,
} from '@hotelqr/contracts';
import type { PrismaClient } from '@prisma/client';
import { PDFDocument } from 'pdf-lib';

export async function profiles(db: Pick<PrismaClient, '$queryRaw'>, propertyId: string) {
  if (!db.$queryRaw) return [];
  return db.$queryRaw<
    { kind: string; settings: unknown; revision: number; changedAt: Date }[]
  >`SELECT kind,settings,revision,"changedAt" FROM print_profiles WHERE "propertyId"=${propertyId}`;
}
export function profile(rows: Awaited<ReturnType<typeof profiles>>, kind: PrintKind) {
  const row = rows.find((r) => r.kind === kind);
  return row ? PrintStyleSchema.parse(row.settings) : standardStyle(kind);
}
export async function summaryBranding(
  db: Pick<PrismaClient, '$queryRaw' | 'brandAsset'>,
  propertyId: string,
  kind: 'summary' | 'count' = 'summary',
) {
  // Keep artwork out of immutable accounting snapshots and MCP totals.
  const asset = await db.brandAsset.findFirst({
    where: { propertyId: propertyId, kind: 'logo', sizeBytes: { lte: 2_000_000 } },
    select: { data: true },
  });
  let logo: string | undefined;
  if (asset) {
    try {
      const image = await sharp(asset.data, { limitInputPixels: 16_000_000 })
        .resize({ width: 650, height: 240, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: 'white' })
        .png()
        .toBuffer();
      logo = image.toString('base64');
    } catch {
      // Still issue a named statement when an uploaded logo cannot be decoded.
    }
  }
  const style = profile(await profiles(db, propertyId), kind);
  return {
    style,
    ...(style.paper ? { paper: style.paper } : {}),
    logo: style.logo ? logo : undefined,
  };
}
export function automatic(rows: Awaited<ReturnType<typeof profiles>>) {
  const row = rows.find((r) => r.kind === 'automatic');
  return row ? AutomaticPrintSchema.parse(row.settings) : autoDefaults;
}
export async function copies(bytes: Uint8Array, n: number) {
  if (n <= 1) return bytes;
  const doc = await PDFDocument.load(bytes);
  const pages = doc.getPageIndices();
  for (let i = 1; i < n; i++) for (const p of await doc.copyPages(doc, pages)) doc.addPage(p);
  return doc.save();
}
export async function recordDocument(
  db: PrismaClient,
  propertyId: string,
  actorId: string,
  kind: PrintKind,
  reference: string,
  reprint = false,
  action = 'document.generated',
) {
  if (db.auditLog?.create)
    await db.auditLog.create({
      data: {
        propertyId,
        actorId,
        actorType: 'staff',
        action,
        targetType: kind,
        targetId: reference,
        after: { reprint },
      },
    });
}

export function outletRules(rows: Awaited<ReturnType<typeof profiles>>, outletId: string) {
  return OutletRulesSchema.parse(
    rows.find((row) => row.kind === 'rules:' + outletId)?.settings ?? [],
  );
}
