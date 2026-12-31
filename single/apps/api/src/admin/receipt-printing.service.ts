import type { PrintStyle } from '@hotelqr/contracts';
import type { OrderDocument } from '../order/receipt-pdf.js';
import { receiptHeader, storedBrand } from '../common/hotel-identity.js';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import {
  CurrencyCodeSchema,
  ReceiptPreviewQuerySchema,
  ReceiptPrintSettingsSchema,
  UpdateReceiptPrintSchema,
} from '@hotelqr/contracts';
import type {
  PlaceOrderResponse,
  ReceiptPreviewQuery,
  ReceiptPrintSettings,
  UpdateReceiptPrint,
} from '@hotelqr/contracts';
import sharp from 'sharp';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { policyOf } from '../payment/collections-policy.js';
import { buildReceiptPdf } from '../order/receipt-pdf.js';

const settingsSelect = {
  id: true,
  receiptRegistration: true,
  receiptPrintDesign: true,
  receiptPrintPaper: true,
  receiptPrintMarginMm: true,
  receiptPrintRevision: true,
} as const;
type StoredSettings = {
  id: string;
  receiptRegistration?: string | null;
  receiptPrintDesign: string;
  receiptPrintPaper: string;
  receiptPrintMarginMm: number;
  receiptPrintRevision: number;
};
const response = (row: StoredSettings): ReceiptPrintSettings =>
  ReceiptPrintSettingsSchema.parse({
    propertyId: row.id,
    ...(row.receiptRegistration ? { registration: row.receiptRegistration } : {}),
    design: row.receiptPrintDesign,
    paper: row.receiptPrintPaper,
    thermalMarginMm: row.receiptPrintMarginMm,
    revision: row.receiptPrintRevision,
  });
const stale = () =>
  new ConflictException({
    error: {
      code: 'RECEIPT_PRINT_CONFLICT',
      message: 'Receipt printing settings changed. Reload the latest settings before saving again.',
    },
  });
/** Receipt-only settings, scope and sample generation. No print configuration is shared. */
@Injectable()
export class ReceiptPrintingService {
  constructor(private readonly prisma: PrismaClient) {}

  private async authorize(propertyId: string, actor: StaffUserData) {
    const owners = actor.roles.filter((role) => role.role === 'group_admin' && !role.outletId);
    if (!owners.length)
      throw new ForbiddenException('Only the Super Admin can manage receipt printing.');
    const scope = await resolveStaffTenantScope(this.prisma, owners);
    if (!scope.propertyIds.has(propertyId))
      throw new ForbiddenException('This hotel is outside your owner access.');
  }

  async read(propertyId: string, actor: StaffUserData) {
    await this.authorize(propertyId, actor);
    const row = await this.prisma.property.findUnique({
      where: { id: propertyId },
      select: settingsSelect,
    });
    if (!row) throw new NotFoundException('Hotel not found');
    return response(row);
  }

  async update(propertyId: string, input: UpdateReceiptPrint, actor: StaffUserData) {
    await this.authorize(propertyId, actor);
    const data = UpdateReceiptPrintSchema.parse(input);
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.property.findUnique({
        where: { id: propertyId },
        select: settingsSelect,
      });
      if (!before) throw new NotFoundException('Hotel not found');
      if (before.receiptPrintRevision !== data.expectedRevision) throw stale();
      if (
        (data.registration === undefined ||
          data.registration === (before.receiptRegistration ?? '')) &&
        before.receiptPrintDesign === data.design &&
        before.receiptPrintPaper === data.paper &&
        before.receiptPrintMarginMm === data.thermalMarginMm
      )
        return response(before);
      const changed = await tx.property.updateMany({
        where: { id: propertyId, receiptPrintRevision: data.expectedRevision },
        data: {
          ...(data.registration !== undefined
            ? { receiptRegistration: data.registration || null }
            : {}),
          receiptPrintDesign: data.design,
          receiptPrintPaper: data.paper,
          receiptPrintMarginMm: data.thermalMarginMm,
          receiptPrintRevision: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw stale();
      const after = {
        propertyId,
        design: data.design,
        paper: data.paper,
        thermalMarginMm: data.thermalMarginMm,
        revision: data.expectedRevision + 1,
      };
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          action: 'admin.receipt.printing.updated',
          targetType: 'property',
          targetId: propertyId,
          before: response(before),
          after,
        },
      });
      return after;
    });
  }

  async preview(
    propertyId: string,
    input: ReceiptPreviewQuery,
    actor: StaffUserData,
    kind?: OrderDocument,
    style?: PrintStyle,
  ) {
    await this.authorize(propertyId, actor);
    const settings = ReceiptPreviewQuerySchema.parse(input);
    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
      select: {
        name: true,
        branding: true,
        timeZone: true,
        collectionPolicy: true,
        dailyNumberDigits: true,
        baseCurrency: true,
        brandAssets: { where: { kind: 'logo' }, select: { data: true }, take: 1 },
      },
    });
    if (!property) throw new NotFoundException('Hotel not found');
    const hotel = storedBrand(property).identity;
    let logo: Uint8Array | undefined;
    const asset = property.brandAssets[0];
    if (asset && asset.data.byteLength <= 2_000_000) {
      try {
        logo = await sharp(asset.data, { limitInputPixels: 16_000_000 })
          .resize({ width: 1200, withoutEnlargement: true })
          .png()
          .toBuffer();
      } catch {
        /* Invalid saved artwork falls back to the hotel name, as live receipts do. */
      }
    }
    const receipt: PlaceOrderResponse = {
      order: {
        id: '00000000-0000-4000-8000-000000000001',
        number: 'SAMPLE-RECEIPT-001',
        dailyNumber: '1'.padStart(property.dailyNumberDigits ?? 4, '0'),
        status: 'delivered',
        revision: 1,
        currency: CurrencyCodeSchema.parse(property.baseCurrency),
        scheduledFor: null,
        items: [
          {
            id: '00000000-0000-4000-8000-000000000002',
            name: 'Chef’s seasonal main',
            quantity: 2,
            lineMinor: '500000',
          },
          {
            id: '00000000-0000-4000-8000-000000000003',
            name: 'Fresh pineapple juice',
            quantity: 1,
            lineMinor: '150000',
          },
        ],
        totalsMinor: {
          itemsSubtotal: '650000',
          ofWhichVat: '45349',
          serviceCharge: '65000',
          gratuity: '35000',
          total: '750000',
        },
      },
      firs: null,
      etaSeconds: 0,
      status: 'delivered',
    };
    if (kind === 'kot' || kind === 'bot')
      receipt.order.items = [receipt.order.items[kind === 'bot' ? 1 : 0]!];
    const bytes = await buildReceiptPdf(receipt, hotel.displayName, {
      ...settings,
      lookup: policyOf(property.collectionPolicy).code,
      kind,
      style,
      guestBill: kind === 'check',
      synthetic: true,
      staffName: 'Sample Cashier',
      vatRate: '0.075',
      hotel: {
        ...receiptHeader(property.branding, hotel),
        logo,
      },
      placedAt: '2026-12-01T10:15:00Z',
      printedAt: '2026-12-01T11:00:00Z',
      timeZone: property.timeZone,
      outlet: 'Sample restaurant',
      destination: 'Table 04',
      paymentMethod: 'card',
      financialRevision: 1,
      billing: { name: 'Sample Guest', kind: 'b2c' },
      items: [
        {
          id: receipt.order.items[0]!.id,
          unitMinor: '250000',
          modifiers: kind === 'bot' ? ['No ice'] : ['Grilled vegetables', 'Mild spice'],
          notes: kind === 'bot' ? 'Serve chilled' : 'Sauce on the side',
        },
        { id: (receipt.order.items[1] ?? receipt.order.items[0])!.id, unitMinor: '150000' },
      ],
      payments:
        kind === 'check'
          ? []
          : [
              {
                method: 'card',
                provider: 'sample-provider',
                reference: 'SAMPLE-NOT-A-REAL-TRANSACTION',
                status: kind === 'refund' ? 'refunded' : 'captured',
                refundedMinor: kind === 'refund' ? '750000' : '0',
                amountMinor: '750000',
                currency: property.baseCurrency,
                paidAt: new Date('2026-12-01T10:16:00Z'),
                capturedAt: new Date('2026-12-01T10:17:00Z'),
              },
            ],
    });
    return { bytes, fileName: `hotelqr-receipt-${settings.design}-${settings.paper}-sample.pdf` };
  }
}
