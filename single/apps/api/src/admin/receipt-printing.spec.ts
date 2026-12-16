import { describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { PDFDocument } from 'pdf-lib';
import { ReceiptPreviewQuerySchema, UpdateReceiptPrintSchema } from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ROLES_KEY } from '../auth/roles.decorator.js';
import { ReceiptPrintingController } from './receipt-printing.controller.js';
import { ReceiptPrintingService } from './receipt-printing.service.js';

const propertyId = '11111111-1111-4111-8111-111111111111';
const foreignId = '22222222-2222-4222-8222-222222222222';
const actor: StaffUserData = {
  id: 'owner',
  email: 'owner@example.invalid',
  name: 'Owner',
  propertyId,
  roles: [{ role: 'group_admin', propertyId }],
};
const input = {
  design: 'ledger' as const,
  paper: '80mm' as const,
  thermalMarginMm: 4,
  expectedRevision: 0,
};
function fixture() {
  const row = {
    id: propertyId,
    receiptPrintDesign: 'classic',
    receiptPrintPaper: 'a4',
    receiptPrintMarginMm: 3,
    receiptPrintRevision: 0,
  };
  const tx = {
    property: {
      findUnique: vi.fn().mockResolvedValue(row),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  const prisma = {
    property: {
      findMany: vi.fn().mockResolvedValue([{ groupId: null }]),
      findUnique: vi.fn().mockResolvedValue(row),
    },
    $transaction: vi.fn(async (fn: (value: typeof tx) => unknown) => fn(tx)),
  };
  return {
    row,
    tx,
    prisma,
    service: new ReceiptPrintingService(prisma as unknown as PrismaClient),
  };
}

describe('receipt printing owner boundary and settings', () => {
  it('restricts every controller route to hotel owners', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ReceiptPrintingController)).toEqual(['group_admin']);
    expect(
      Reflect.getMetadata('__guards__', ReceiptPrintingController).map(
        (guard: { name: string }) => guard.name,
      ),
    ).toEqual(['JwtAuthGuard', 'RolesGuard']);
  });
  it.each(['property_admin', 'manager', 'kitchen', 'bar', 'runner', 'waiter', 'front_desk'])(
    'denies %s reading, changing or previewing receipt designs',
    async (role) => {
      const f = fixture();
      const staff = { ...actor, roles: [{ role, propertyId }] };
      for (const action of [
        () => f.service.read(propertyId, staff),
        () => f.service.update(propertyId, input, staff),
        () =>
          f.service.preview(
            propertyId,
            { design: 'classic', paper: 'a4', thermalMarginMm: 3 },
            staff,
          ),
      ]) {
        await expect(action()).rejects.toMatchObject({ status: 403 });
      }
      expect(f.prisma.property.findMany).not.toHaveBeenCalled();
      expect(f.prisma.$transaction).not.toHaveBeenCalled();
    },
  );
  it('does not promote an outlet-restricted owner or merge ordinary staff scope into owner scope', async () => {
    const f = fixture();
    for (const roles of [
      [{ role: 'group_admin', propertyId, outletId: 'outlet' }],
      [
        { role: 'group_admin', propertyId: foreignId },
        { role: 'property_admin', propertyId },
      ],
    ]) {
      for (const action of [
        () => f.service.read(propertyId, { ...actor, roles }),
        () => f.service.update(propertyId, input, { ...actor, roles }),
        () =>
          f.service.preview(
            propertyId,
            { design: 'classic', paper: 'a4', thermalMarginMm: 3 },
            { ...actor, roles },
          ),
      ])
        await expect(action()).rejects.toMatchObject({ status: 403 });
    }
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('supports an owner’s actual hotel-group scope', async () => {
    const f = fixture();
    f.prisma.property.findMany
      .mockResolvedValueOnce([{ groupId: 'hotel-group' }] as never)
      .mockResolvedValueOnce([{ id: propertyId }] as never);
    expect(
      await f.service.read(propertyId, {
        ...actor,
        roles: [{ role: 'group_admin', propertyId: foreignId }],
      }),
    ).toEqual({ propertyId, design: 'classic', paper: 'a4', thermalMarginMm: 3, revision: 0 });
  });
  it('updates only receipt settings and atomically audits their prior/new values', async () => {
    const f = fixture();
    expect(await f.service.update(propertyId, input, actor)).toEqual({
      propertyId,
      design: 'ledger',
      paper: '80mm',
      thermalMarginMm: 4,
      revision: 1,
    });
    expect(f.tx.property.updateMany).toHaveBeenCalledWith({
      where: { id: propertyId, receiptPrintRevision: 0 },
      data: {
        receiptPrintDesign: 'ledger',
        receiptPrintPaper: '80mm',
        receiptPrintMarginMm: 4,
        receiptPrintRevision: { increment: 1 },
      },
    });
    expect(f.tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'admin.receipt.printing.updated',
        propertyId,
        actorId: actor.id,
        before: { propertyId, design: 'classic', paper: 'a4', thermalMarginMm: 3, revision: 0 },
        after: { propertyId, design: 'ledger', paper: '80mm', thermalMarginMm: 4, revision: 1 },
      }),
    });
  });
  it('rejects stale reads and concurrent update losers without auditing them', async () => {
    const f = fixture();
    f.row.receiptPrintRevision = 1;
    await expect(f.service.update(propertyId, input, actor)).rejects.toMatchObject({ status: 409 });
    expect(f.tx.property.updateMany).not.toHaveBeenCalled();
    f.row.receiptPrintRevision = 0;
    f.tx.property.updateMany.mockResolvedValue({ count: 0 });
    await expect(f.service.update(propertyId, input, actor)).rejects.toMatchObject({ status: 409 });
    expect(f.tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('does not create revisions or audit entries for unchanged settings', async () => {
    const f = fixture();
    expect(
      (
        await f.service.update(
          propertyId,
          { design: 'classic', paper: 'a4', thermalMarginMm: 3, expectedRevision: 0 },
          actor,
        )
      ).revision,
    ).toBe(0);
    expect(f.tx.property.updateMany).not.toHaveBeenCalled();
    expect(f.tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('rejects unsupported designs, paper widths, margins and injected scope', () => {
    for (const bad of [
      { design: 'qr_template' },
      { paper: 'custom' },
      { thermalMarginMm: 1 },
      { thermalMarginMm: 7 },
      { thermalMarginMm: 2.5 },
      { propertyId: foreignId },
      { expectedRevision: -1 },
    ])
      expect(UpdateReceiptPrintSchema.safeParse({ ...input, ...bad }).success).toBe(false);
    expect(
      ReceiptPreviewQuerySchema.parse({ design: 'compact', paper: '58mm', thermalMarginMm: '4' }),
    ).toEqual({ design: 'compact', paper: '58mm', thermalMarginMm: 4 });
    expect(
      ReceiptPreviewQuerySchema.safeParse({ design: 'compact', paper: '58mm', width: '2000' })
        .success,
    ).toBe(false);
  });
  it('returns a real branded sample PDF without modifying settings or issuing an order', async () => {
    const f = fixture();
    f.prisma.property.findUnique.mockResolvedValue({
      name: 'Saved hotel name',
      branding: { brandKit: { displayName: 'Saved brand identity', address: 'Sample address' } },
      baseCurrency: 'NGN',
      timeZone: 'Africa/Lagos',
      brandAssets: [],
    } as never);
    const result = await f.service.preview(
      propertyId,
      { design: 'classic', paper: 'a4', thermalMarginMm: 3 },
      actor,
    );
    const pdf = await PDFDocument.load(result.bytes);
    expect(pdf.getTitle()).toBe('Saved brand identity Order receipt SAMPLE-RECEIPT-001');
    expect(pdf.getPages()[0]!.getWidth()).toBeCloseTo((210 * 72) / 25.4, 1);
    expect(result.fileName).toBe('hotelqr-receipt-classic-a4-sample.pdf');
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });
});
