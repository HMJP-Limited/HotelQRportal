import { timedBill, orderClock } from '../finance/bill-balance.js';
import { registerAccess } from '../order/breakfast-access.js';
import { slipOrderFilter } from '../payment/collections-policy.js';
import { outletRules } from './profiles.js';
import sharp from 'sharp';
import { receiptHeader, storedBrand } from '../common/hotel-identity.js';
import { thermalLogo } from '../order/receipt-platform.js';
import QRCode from 'qrcode';
import { androidProfile } from '../auth/terminal.js';
import { registerOutput, overlapsStation } from './register.js';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { FastifyReply } from 'fastify';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ASSISTED_ORDER_ROLES, PrintKindSchema, type PrintKind } from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { listRecords, renderRecord } from '../admin/print-management.js';
import { printRule } from '@hotelqr/contracts';
function outletAutomatic(rows: Awaited<ReturnType<typeof profiles>>, id: string) {
  const defaults = automatic(rows);
  const policy = outletRules(rows, id);
  const enabled = (kind: string, base: boolean) => {
    const rule = printRule(policy, kind, 'automatic');
    return rule ? rule.copies > 0 : base;
  };
  return {
    sales: enabled('sales', defaults.sales),
    bar: enabled('bot', defaults.bar),
    kitchen: enabled('kot', defaults.kitchen),
  };
}
import { automatic, profiles, profile } from './profiles.js';

const basket = z
  .object({
    id: z.string().uuid(),
    serviceUnits: z.number().int().min(1).max(99).optional(),
    lines: z
      .array(
        z
          .object({
            outletMenuItemId: z.string().uuid(),
            quantity: z.number().int().min(1).max(99),
            unitPriceMinor: z.number().int().nonnegative().safe(),
            selectedModifiers: z
              .array(
                z
                  .object({
                    groupId: z.string().uuid(),
                    optionId: z.string().uuid(),
                    qty: z.number().int().min(1).max(99),
                  })
                  .strict(),
              )
              .max(40),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
const recordKind = z.enum(['dispatch', 'room', 'receive', 'transfer', 'count', 'waste']);
const report = z
  .object({
    job: z.string().uuid(),
    kind: PrintKindSchema,
    reference: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[^\p{Cc}]+$/u),
    outcome: z.enum([
      'submitted',
      'unconfirmed',
      'cancelled',
      'failed',
      'saved',
      'share_opened',
      'confirmed',
      'missing',
    ]),
    reason: z.string().trim().max(80).optional(),
    route: z.enum(['receipt', 'kitchen', 'bar', 'system', 'save', 'share']),
  })
  .strict();
const site = () => Param('outletId', ParseUUIDPipe);
const record = () => Param('kind', new ZodValidationPipe(recordKind));

export function permittedDocuments(actor: StaffUserData, propertyId: string, outletId: string) {
  const roles = actor.roles.filter(
    (r) =>
      (r.role !== 'group_admin' || !r.outletId) &&
      r.propertyId === propertyId &&
      (!r.outletId || r.outletId === outletId),
  );
  const has = (...keys: string[]) => roles.some((r) => keys.includes(r.role));
  const owner = roles.some((r) => r.role === 'group_admin' && !r.outletId);
  const admin = owner || has('property_admin'),
    leader = admin || has('manager');
  const sales = leader || has(...ASSISTED_ORDER_ROLES);
  const kinds: PrintKind[] = [];
  if (sales) kinds.push('sales', 'check', 'refund', 'combined', 'digital', 'vat');
  if (sales || has('accountant')) kinds.push('summary');
  if (leader || has('accountant')) kinds.push('reconciliation');
  if (leader || has('kitchen')) kinds.push('kot');
  if (leader || has('bar')) kinds.push('bot');
  if (leader || has('runner', 'waiter')) kinds.push('dispatch', 'room');
  if (
    roles.some(
      (r) =>
        !r.outletId && ['front_desk', 'manager', 'property_admin', 'group_admin'].includes(r.role),
    )
  )
    kinds.push('folio');
  if (owner || roles.some((r) => r.role === 'property_admin' && !r.outletId))
    kinds.push('receive', 'transfer', 'count', 'waste');
  return kinds.filter(
    (k) =>
      !actor.lockedStation ||
      (k !== 'kot' && k !== 'bot') ||
      (k === 'bot') === (actor.lockedStation === 'bar'),
  );
}
@Controller('api/v1/staff/mobile/printing/:outletId')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MobilePrintController {
  constructor(private db: PrismaClient) {}
  private async outletAccess(actor: StaffUserData, outletId: string) {
    const outlet = await this.db.outlet.findFirst({
      where: { id: outletId, status: 'active' },
      select: {
        propertyId: true,
        type: true,
        property: {
          select: { receiptPrintPaper: true, receiptPrintMarginMm: true, receiptPrintDesign: true },
        },
      },
    });
    if (!outlet) throw new ForbiddenException();
    const allowed = permittedDocuments(actor, outlet.propertyId, outletId);
    return { ...outlet, allowed };
  }
  private async authorize(actor: StaffUserData, outletId: string, kind?: PrintKind) {
    const outlet = await this.outletAccess(actor, outletId);
    if (!outlet.allowed.length || (kind && !outlet.allowed.includes(kind)))
      throw new ForbiddenException();
    return outlet;
  }
  @Get('floor')
  async floor(@CurrentUser() actor: StaffUserData, @site() outletId: string) {
    const { propertyId } = await this.authorize(actor, outletId, 'sales');
    const scope = { propertyId, outletId, isSynthetic: false };
    const [tables, products] = await Promise.all([
      this.db.order.groupBy({
        by: ['tableId'],
        where: {
          ...scope,
          tableId: { not: null },
          status: { in: ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'] },
        },
        _count: true,
      }),
      this.db.orderItem.groupBy({
        by: ['outletMenuItemId'],
        where: {
          order: {
            ...scope,
            placedAt: { gte: new Date(Date.now() - 7 * 86400000) },
            status: { in: ['completed', 'delivered', 'collected'] },
          },
          status: { notIn: ['cancelled', 'voided'] },
        },
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 12,
      }),
    ]);
    return {
      tables: Object.fromEntries(tables.map((t) => [t.tableId, t._count])),
      popular: products.map((i) => i.outletMenuItemId),
    };
  }

  // An immutable, anonymous basket. No guest information, free text or payment instructions.
  @Post('basket')
  async offer(
    @CurrentUser() actor: StaffUserData,
    @site() outletId: string,
    @Body(new ZodValidationPipe(basket)) body: z.infer<typeof basket>,
  ) {
    const { propertyId } = await this.authorize(actor, outletId, 'sales');
    const ids = [...new Set(body.lines.map((l) => l.outletMenuItemId))];
    if (
      (await this.db.outletMenuItem.count({ where: { outletId, id: { in: ids } } })) !== ids.length
    )
      throw new ForbiddenException();
    const id = 'basket-' + body.id;
    await this.db.auditLog.createMany({
      skipDuplicates: true,
      data: [
        {
          id,
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          action: 'basket.offered',
          targetType: 'outlet',
          targetId: outletId,
          after: {
            lines: body.lines,
            ...(body.serviceUnits ? { serviceUnits: body.serviceUnits } : {}),
          },
        },
      ],
    });
    const existing = await this.db.auditLog.findFirst({
      where: {
        id,
        actorId: actor.id,
        propertyId,
        targetId: outletId,
        after: {
          equals: {
            lines: body.lines,
            ...(body.serviceUnits ? { serviceUnits: body.serviceUnits } : {}),
          },
        },
      },
    });
    if (!existing) throw new ForbiddenException();
    return {
      id: body.id,
      qr: await QRCode.toDataURL('hotelqr-basket:' + body.id, { width: 256, margin: 4 }),
    };
  }

  @Get('basket')
  async pending(@CurrentUser() actor: StaffUserData, @site() outletId: string) {
    const { propertyId } = await this.authorize(actor, outletId, 'sales');
    const rows = await this.db.auditLog.findMany({
      where: {
        propertyId,
        targetId: outletId,
        action: 'basket.offered',
        createdAt: { gt: new Date(Date.now() - 28800000) },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, after: true, actorId: true },
    });
    const claims = await this.db.auditLog.findMany({
      where: {
        propertyId,
        targetId: outletId,
        action: 'basket.claimed',
        id: { in: rows.map((r) => 'claim-' + r.id) },
      },
      select: { id: true },
    });
    const used = new Set(claims.map((c) => c.id));
    return rows
      .filter((r) => !used.has('claim-' + r.id))
      .map((r) => ({
        id: r.id.slice(7),
        at: r.createdAt,
        mine: r.actorId === actor.id,
        lines: (r.after as { lines: unknown }).lines,
        serviceUnits: (r.after as { serviceUnits?: number }).serviceUnits,
      }));
  }

  @Post('basket/:id')
  async claim(
    @CurrentUser() actor: StaffUserData,
    @site() outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const { propertyId } = await this.authorize(actor, outletId, 'sales');
    const offer = await this.db.auditLog.findFirst({
      where: {
        propertyId,
        targetId: outletId,
        action: 'basket.offered',
        id: 'basket-' + id,
        createdAt: { gt: new Date(Date.now() - 28800000) },
      },
    });
    if (!offer || !actor.familyId) throw new ForbiddenException();
    const key = 'claim-' + offer.id;
    const session = createHash('sha256').update(actor.familyId).digest('hex');
    await this.db.auditLog.createMany({
      skipDuplicates: true,
      data: [
        {
          id: key,
          propertyId,
          actorId: actor.id,
          actorType: 'staff',
          targetId: outletId,
          targetType: 'outlet',
          action: 'basket.claimed',
          after: { session },
        },
      ],
    });
    if (
      !(await this.db.auditLog.findFirst({
        where: {
          propertyId,
          id: key,
          actorId: actor.id,
          after: { path: ['session'], equals: session },
        },
      }))
    )
      throw new ForbiddenException('Already claimed.');
    return offer.after;
  }

  // Polling only discovers work. /original remains the atomic cross-client reservation.
  @Get('preparation')
  async preparation(
    @CurrentUser() actor: StaffUserData,
    @site() outletId: string,
    @Query('review') review?: string,
    @Query('cursor', new ZodValidationPipe(z.string().uuid().optional())) cursor?: string,
    @Query('changes') changes?: string,
  ) {
    const { allowed, propertyId } = await this.authorize(actor, outletId);
    if (!actor.familyId || actor.propertyId !== propertyId) throw new ForbiddenException();
    const session = await this.db.staffRefreshSession.findFirst({
      where: {
        id: actor.familyId,
        userId: actor.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        idleUntil: { gt: new Date() },
      },
      select: { mobileDeviceId: true, mobileVersion: true },
    });
    if (!session?.mobileDeviceId) throw new ForbiddenException();
    const device = await this.db.staffDevice.findFirst({
      where: { id: session.mobileDeviceId, propertyId, status: 'approved', platform: 'android' },
    });
    if (!device) throw new ForbiddenException();
    const setup = androidProfile(device, actor.roles, session.mobileVersion);
    const rules = outletAutomatic(await profiles(this.db, propertyId), outletId);
    const routes = setup?.routes.filter(
      (r) =>
        r.outletId === outletId &&
        r.prep &&
        r.silent &&
        (r.route === 'bar'
          ? rules.bar && allowed.includes('bot')
          : r.route === 'kitchen' && rules.kitchen && allowed.includes('kot')),
    );
    if (!routes?.length) throw new ForbiddenException();
    const location = await this.db.outlet.findUnique({
      where: { id: outletId },
      select: {
        printRoutes: true,
        property: { select: { integrationConfig: { select: { printerProvider: true } } } },
      },
    });
    const gateway = location?.property.integrationConfig?.printerProvider;
    if (gateway && gateway !== 'none') return { blocked: 'gateway', jobs: [] };
    if ((location?.printRoutes as { enabled?: boolean } | null)?.enabled === false)
      return { blocked: 'disabled', jobs: [] };
    const now = new Date(),
      cutoff = new Date(now.getTime() - 600000),
      range =
        review === '1'
          ? { gte: new Date(now.getTime() - 28800000), lt: cutoff }
          : { gte: cutoff, lte: now };
    const orders = await this.db.order.findMany({
      where: {
        propertyId,
        outletId,
        isSynthetic: false,
        status: { in: ['placed', 'accepted', 'preparing'] },
        printJob: null,
        OR: [{ releaseAt: null, placedAt: range }, { releaseAt: range }],
      },
      select: {
        id: true,
        number: true,
        placedAt: true,
        items: {
          select: {
            status: true,
            menuItemSnapshot: true,
            outletMenuItem: { select: { kitchenStation: true } },
          },
        },
      },
      orderBy: [{ placedAt: 'asc' }, { id: 'asc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: 300,
    });
    // Only send a delta if this station received the original before the edit.
    const updates =
      changes === '1' && !review
        ? await this.db.$queryRaw<
            { id: string; station: string }[]
          >`SELECT j.id,j.station FROM change_tickets j JOIN active_orders o ON o.id=j."orderId"
    WHERE j.outlet=${outletId} AND o."propertyId"=${propertyId} AND o.status IN ('placed','accepted','preparing','ready')
    AND j.delivery='waiting' AND j."ackAt" IS NULL AND j."createdAt">now()-interval '10 minutes'
    AND ((j.station='bar' AND ${routes.some((r) => r.route === 'bar')}) OR (j.station!='bar' AND ${routes.some((r) => r.route === 'kitchen')}))
    AND (${actor.lockedStation || ''}='' OR j.station=${actor.lockedStation || ''})
    AND EXISTS(SELECT 1 FROM audit_logs a WHERE a."targetId"=o.id AND a."targetType"=CASE WHEN j.station='bar' THEN 'bot' ELSE 'kot' END AND a.action IN ('document.original_reserved','document.submitted') AND a."createdAt"<=j."createdAt" AND (a.after->>'station' IS NULL OR a.after->>'station'=j.station))
    ORDER BY j."createdAt",j.revision LIMIT 20`
        : undefined;
    if (!orders.length) return { jobs: [], updates };
    const issued = await this.db.auditLog.findMany({
      where: {
        propertyId,
        action: { in: ['document.original_reserved', 'document.submitted'] },
        targetId: { in: orders.map((t) => t.id) },
        targetType: { in: ['kot', 'bot'] },
      },
      select: { targetId: true, targetType: true, after: true },
    });
    const used = new Set(
      issued
        .filter((r) => overlapsStation(r.after, actor.lockedStation))
        .map((r) => String(r.targetType) + r.targetId),
    );
    return {
      updates,
      ...(orders.length === 300 ? { cursor: orders[299]!.id } : {}),
      jobs: orders
        .flatMap((o) =>
          routes.flatMap((r) => {
            const kind = r.route === 'bar' ? 'bot' : 'kot';
            return !used.has(kind + o.id) &&
              o.items.some((item) => {
                const station =
                  (item.menuItemSnapshot as { kitchenStation?: string } | null)?.kitchenStation ??
                  item.outletMenuItem.kitchenStation;
                return (
                  !(item.menuItemSnapshot as { serviceType?: string } | null)?.serviceType &&
                  !['voided', 'cancelled'].includes(item.status) &&
                  (!actor.lockedStation || actor.lockedStation === station) &&
                  (station === 'bar') === (kind === 'bot')
                );
              })
              ? [
                  {
                    id: o.id,
                    kind,
                    ...(review === '1' ? { number: o.number, placedAt: o.placedAt } : {}),
                  },
                ]
              : [];
          }),
        )
        .slice(0, review === '1' ? 600 : 20),
    };
  }

  @Get()
  async policy(@CurrentUser() actor: StaffUserData, @site() outletId: string) {
    const { allowed, propertyId, property } = await this.authorize(actor, outletId);
    const rows = await profiles(this.db, propertyId);
    return {
      automatic: outletAutomatic(rows, outletId),
      design: property.receiptPrintDesign,
      paper: property.receiptPrintPaper,
      margin: property.receiptPrintMarginMm,
      documents: allowed.map((kind) => {
        const style = profile(rows, kind);
        return { kind, paper: style.paper ?? property.receiptPrintPaper, copies: style.copies };
      }),
    };
  }
  @Get('rules')
  @Header('Cache-Control', 'private, no-store')
  async rules(@CurrentUser() actor: StaffUserData, @site() outletId: string) {
    const { propertyId, type, allowed } = await this.outletAccess(actor, outletId);
    if (allowed.length) return outletRules(await profiles(this.db, propertyId), outletId);
    if (
      actor.roles.some(
        (r) =>
          r.propertyId === propertyId &&
          (!r.outletId || r.outletId === outletId) &&
          ['director', 'hotel_manager', 'supervisor', 'stock_keeper'].includes(r.role),
      )
    ) {
      return outletRules(await profiles(this.db, propertyId), outletId).filter(
        (row) => row.kind === 'summary',
      );
    }
    // The register routes breakfast reports through Rooms even for restaurant-only staff.
    if (type !== 'in_room_dining') throw new ForbiddenException();
    const { roomOutlet, rights, lead } = await registerAccess(this.db, propertyId, actor);
    if (roomOutlet?.id !== outletId || (!rights.reports && !lead)) throw new ForbiddenException();
    return outletRules(await profiles(this.db, propertyId), outletId).filter(
      (row) =>
        row.kind === 'breakfast' ||
        row.kind === 'worksheet' ||
        (rights.reports && row.kind === 'breakfastPeriod'),
    );
  }
  @Get('templates')
  @Header('Cache-Control', 'private, no-store')
  async templates(@CurrentUser() actor: StaffUserData, @site() outletId: string) {
    const { allowed, propertyId } = await this.authorize(actor, outletId);
    const [hotel, rows] = await Promise.all([
      this.db.property.findUniqueOrThrow({
        where: { id: propertyId },
        select: {
          name: true,
          branding: true,
          timeZone: true,
          receiptPrintPaper: true,
          receiptPrintMarginMm: true,
          receiptPrintDesign: true,
          receiptPrintRevision: true,
          brandAssets: {
            where: { kind: 'logo', sizeBytes: { lte: 2_000_000 } },
            select: { data: true },
            take: 1,
          },
        },
      }),
      profiles(this.db, propertyId),
    ]);
    // Assisted-order staff may send their own unsynced items to preparation.
    // These styles give no access to server kitchen/bar orders or their queues.
    const localKinds = new Set(allowed);
    if (allowed.includes('check') && !actor.lockedStation) {
      localKinds.add('kot');
      localKinds.add('bot');
    }
    const documents = [...localKinds].map((kind) => {
      const style = profile(rows, kind);
      return { ...style, kind, paper: style.paper ?? hotel.receiptPrintPaper };
    });
    const identity = storedBrand(hotel).identity;
    const asset = hotel.brandAssets[0];
    let logo: string | undefined, monochrome: string | undefined;
    if (asset && documents.some((d) => d.logo)) {
      try {
        const png = await sharp(asset.data, { limitInputPixels: 16_000_000 })
          .resize({ width: 1200, withoutEnlargement: true })
          .png()
          .toBuffer();
        if (png.byteLength <= 2_000_000) {
          logo = png.toString('base64');
          monochrome = (await thermalLogo(png)).toString('base64');
        }
      } catch {
        // Same named masthead as the online PDF when a logo cannot be decoded.
      }
    }
    return {
      version: 1,
      propertyId,
      outletId,
      revision: hotel.receiptPrintRevision,
      design: hotel.receiptPrintDesign,
      margin: hotel.receiptPrintMarginMm,
      name: identity.displayName,
      zone: hotel.timeZone,
      logo,
      monochrome,
      contact: receiptHeader(hotel.branding, identity),
      automatic: outletAutomatic(rows, outletId),
      rules: outletRules(rows, outletId),
      documents,
    };
  }
  @Get('records/:kind')
  async records(
    @CurrentUser() actor: StaffUserData,
    @site() outletId: string,
    @record() kind: z.infer<typeof recordKind>,
    @Query('q', new ZodValidationPipe(z.string().max(80).optional())) q?: string,
  ) {
    const { propertyId } = await this.authorize(actor, outletId, kind);
    return listRecords(this.db, propertyId, kind, q, outletId);
  }
  @Get('records/:kind/:id/pdf')
  async document(
    @CurrentUser() actor: StaffUserData,
    @site() outletId: string,
    @record() kind: z.infer<typeof recordKind>,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() reply: FastifyReply,
    @Query('print') print?: string,
  ) {
    const { propertyId } = await this.authorize(actor, outletId, kind);
    return renderRecord(this.db, propertyId, actor, reply, kind, id, outletId, print === '1');
  }

  @Get('verify/:id')
  async verify(
    @CurrentUser() actor: StaffUserData,
    @site() outletId: string,
    @Param('id') code: string,
  ) {
    const { propertyId } = await this.authorize(actor, outletId, 'sales');
    const id = slipOrderFilter(code) ?? slipOrderFilter('hotelqr:receipt:' + code);
    if (!id) throw new ForbiddenException();
    const rows = await this.db.order.findMany({
      take: 2,
      where: { id, propertyId, outletId, isSynthetic: false },
      select: {
        id: true,
        number: true,
        status: true,
        totalMinor: true,
        currency: true,
        placedAt: true,
        payments: {
          select: { status: true, amountMinor: true, currency: true, refundedAmountMinor: true },
        },
      },
    });
    if (rows.length !== 1) throw new ForbiddenException();
    const { id: orderId, ...record } = rows[0]!;
    const bill = await this.db.order.findFirstOrThrow({
      where: { id: orderId, propertyId, outletId, isSynthetic: false },
      select: { ...timedBill, status: true, currency: true, paymentMethod: true, totalMinor: true },
    });
    return { ...record, ...orderClock(bill) };
  }

  // An original is reserved before transport, even if a phone dies before reporting the outcome.
  // A conflict requires inspection and a marked copy. It is never proof of payment or delivery.
  @Post('original')
  async original(
    @CurrentUser() actor: StaffUserData,
    @site() outletId: string,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            kind: z.enum([
              'sales',
              'check',
              'refund',
              'digital',
              'vat',
              'reconciliation',
              'kot',
              'bot',
            ]),
            id: z.string().uuid(),
            source: z.enum(['mobile', 'save', 'share']).optional(),
            marked: z.boolean().optional(),
          })
          .strict(),
      ),
    )
    input: { kind: PrintKind; id: string; source?: 'mobile' | 'save' | 'share'; marked?: boolean },
  ) {
    const { propertyId } = await this.authorize(actor, outletId, input.kind);
    const order = await this.db.order.findFirst({
      where: { id: input.id, propertyId, outletId, isSynthetic: false },
      select: { id: true, number: true },
    });
    if (!order) throw new ForbiddenException();
    return registerOutput(
      this.db,
      actor.id,
      propertyId,
      outletId,
      order,
      input.kind,
      input.source ?? 'mobile',
      input.marked,
      actor.lockedStation,
    );
  }

  @Get('register')
  async register(
    @CurrentUser() actor: StaffUserData,
    @site() outletId: string,
    @Query(
      new ZodValidationPipe(
        z
          .object({
            q: z.string().trim().max(100).optional(),
            page: z.coerce.number().int().min(0).max(500).optional(),
          })
          .strict(),
      ),
    )
    filter: { q?: string; page?: number } = {},
  ) {
    const { propertyId, allowed } = await this.authorize(actor, outletId);
    const all = actor.roles.some(
      (r) =>
        (r.role === 'group_admin' && !r.outletId) ||
        (r.propertyId === propertyId &&
          (!r.outletId || r.outletId === outletId) &&
          ['property_admin', 'manager'].includes(r.role)),
    );
    const rows = await this.db.auditLog.findMany({
      where: {
        propertyId,
        ...(all ? {} : { actorId: actor.id }),
        action: {
          in: [
            'document.submitted',
            'document.unconfirmed',
            'document.saved',
            'document.share_opened',
            'document.confirmed',
            'document.missing',
            'document.failed',
            'document.cancelled',
            'document.original_reserved',
            'document.copy_requested',
            'document.repeat_detected',
          ],
        },
        targetType: { in: allowed },
        after: { path: ['outletId'], equals: outletId },
        ...(filter.q
          ? {
              OR: [
                { targetId: { contains: filter.q, mode: 'insensitive' } },
                { after: { path: ['number'], string_contains: filter.q } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (filter.page ?? 0) * 30,
      take: 31,
      select: {
        id: true,
        actorId: true,
        createdAt: true,
        action: true,
        targetType: true,
        targetId: true,
        after: true,
      },
    });
    return {
      all,
      more: rows.length > 30,
      rows: rows.slice(0, 30).map((r) => {
        const detail = r.after as Record<string, unknown>;
        return {
          id: r.id,
          at: r.createdAt,
          operator: r.actorId?.slice(0, 8),
          kind: r.targetType,
          ref: detail.number ?? r.targetId,
          action: r.action.slice(9),
          source: detail.source,
          route: detail.route,
          reason: detail.reason,
          outcome: detail.outcome,
        };
      }),
    };
  }

  @Post('result')
  async result(
    @CurrentUser() actor: StaffUserData,
    @site() outletId: string,
    @Body(new ZodValidationPipe(report)) input: z.infer<typeof report>,
  ) {
    const { propertyId } = await this.authorize(actor, outletId, input.kind);
    const reference = input.reference;
    // Authorize the underlying record again for deferred device acknowledgements.
    const actual =
      input.kind === 'summary'
        ? true
        : input.kind === 'folio'
          ? await this.db.roomStay.findFirst({
              where: { id: reference, room: { propertyId } },
              select: { id: true },
            })
          : input.kind === 'combined'
            ? await this.db.diningCheck.findFirst({
                where: { id: reference, outletId },
                select: { id: true },
              })
            : ['receive', 'transfer', 'count', 'waste'].includes(input.kind)
              ? await this.db.stockMovement.findFirst({
                  where: {
                    id: reference,
                    propertyId,
                    kind: input.kind,
                    balance: { locationKey: outletId },
                  },
                  select: { id: true },
                })
              : await this.db.order.findFirst({
                  where: {
                    propertyId,
                    outletId,
                    isSynthetic: false,
                    ...(input.kind === 'room' ? { roomId: { not: null } } : {}),
                    OR: [{ id: reference }, { number: reference }],
                  },
                  select: { id: true },
                });
    if (!actual) throw new ForbiddenException();
    // Device reports are audit evidence only. They never settle orders or release print jobs.
    const id = createHash('sha256')
      .update(JSON.stringify(['mobile-print', actor.id, outletId, input.job]))
      .digest('hex');
    await this.db.auditLog.createMany({
      skipDuplicates: true,
      data: [
        {
          id,
          actorType: 'staff',
          actorId: actor.id,
          propertyId,
          action: 'document.' + input.outcome,
          targetType: input.kind,
          targetId: input.reference,
          after: {
            outletId,
            source: 'mobile',
            ...(actor.lockedStation && ['kot', 'bot'].includes(input.kind)
              ? { station: actor.lockedStation }
              : {}),
            outcome: input.outcome,
            route: input.route,
            reprint: !!input.reason,
            reason: input.reason ?? null,
          },
        },
      ],
    });
    return { ok: true };
  }
}
