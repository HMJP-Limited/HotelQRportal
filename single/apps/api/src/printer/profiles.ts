import {
  PrintStyleSchema,
  AutomaticPrintSchema,
  autoDefaults,
  standardStyle,
  type PrintKind,
} from '@hotelqr/contracts';
import type { PrismaClient } from '@prisma/client';
import { PDFDocument } from 'pdf-lib';

export async function profiles(db: PrismaClient, propertyId: string) {
  if (!db.$queryRaw) return [];
  return db.$queryRaw<
    { kind: string; settings: unknown; revision: number; changedAt: Date }[]
  >`SELECT kind,settings,revision,"changedAt" FROM print_profiles WHERE "propertyId"=${propertyId}`;
}
export function profile(rows: Awaited<ReturnType<typeof profiles>>, kind: PrintKind) {
  const row = rows.find((r) => r.kind === kind);
  return row ? PrintStyleSchema.parse(row.settings) : standardStyle(kind);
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
