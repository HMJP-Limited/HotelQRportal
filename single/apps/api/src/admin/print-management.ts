import { timedBill, orderClock } from '../finance/bill-balance.js';
import { OutletRulesSchema } from '@hotelqr/contracts';
import { outletRules } from '../printer/profiles.js';
import { issuePdf } from '../printer/snapshot.js';
import sharp from 'sharp';
import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Res,
  Param,
  UseGuards,
  ParseUUIDPipe,
  Headers,
  ForbiddenException,
  ConflictException,
  NotFoundException,
  Query,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  PRINT_CATALOGUE,
  PrintKindSchema,
  DocumentDraftSchema,
  PrintUpdateSchema,
  type PrintKind,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { AuthService } from '../auth/auth.service.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ReceiptPrintingService } from './receipt-printing.service.js';
import { profiles, profile, automatic, recordDocument, copies } from '../printer/profiles.js';
import { letterhead, sheet, type SheetRow } from '../printer/sheet.js';
import { combined } from '../printer/bill.js';
import { buildFolioPdf } from '../pms/folio-pdf.js';
import { reportDay, reportPrintDates } from '../reports/print-dates.js';
import {
  stamp,
  internalOrderSignatures,
  documentNames,
  type OrderDocument,
} from '../order/receipt-pdf.js';

const saveRules = z
  .object({
    outletId: z.string().uuid(),
    revision: z.number().int().min(0),
    rules: OutletRulesSchema,
  })
  .strict();
const hotel = () => Param('propertyId', ParseUUIDPipe);
const stock = ['receive', 'count', 'transfer', 'waste'];
const dispatch = ['dispatch', 'room'];
const label = (v: unknown) => String((v as { en?: string })?.en ?? Object.values(v ?? {})[0] ?? '');
const pdf = (reply: FastifyReply, bytes: Uint8Array, kind: string) =>
  reply
    .header('Cache-Control', 'private, no-store')
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Disposition', 'inline; filename="' + kind + '.pdf"')
    .type('application/pdf')
    .send(Buffer.from(bytes));

@Controller('api/v1/admin/properties/:propertyId/print-management')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class PrintManagementController {
  constructor(
    private readonly db: PrismaClient,
    private readonly receipts: ReceiptPrintingService,
    private readonly auth: AuthService,
  ) {}
  @Get('rules')
  async rules(@hotel() id: string, @CurrentUser() actor: StaffUserData) {
    await this.receipts.read(id, actor);
    const [locations, rows, devices] = await Promise.all([
      this.db.outlet.findMany({
        where: { propertyId: id },
        select: { id: true, nameI18n: true },
        orderBy: { id: 'asc' },
      }),
      profiles(this.db, id),
      this.db.staffDevice.findMany({
        where: { propertyId: id, status: 'approved', platform: 'windows' },
        select: { terminal: true },
      }),
    ]);
    const printers = [
      ...new Set(
        devices
          .map((d) => (d.terminal as { printer?: string } | null)?.printer)
          .filter((v): v is string => !!v && !/pdf|onenote|xps|fax/i.test(v)),
      ),
    ];
    return {
      printers,
      outlets: locations
        .map((o) => ({
          id: o.id,
          name: label(o.nameI18n),
          rules: outletRules(rows, o.id),
          revision: rows.find((r) => r.kind === 'rules:' + o.id)?.revision ?? 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }
  @Put('rules')
  async updateRules(
    @hotel() id: string,
    @CurrentUser() actor: StaffUserData,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(saveRules)) body: z.infer<typeof saveRules>,
  ) {
    await this.receipts.read(id, actor);
    if (!this.auth.verifyStepUp(token, actor.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity before changing outlet printing.',
        },
      });
    const { revision, outletId, rules } = saveRules.parse(body);
    const key = 'rules:' + outletId,
      json = JSON.stringify(rules);
    await this.db.$transaction(async (tx) => {
      if (
        !(await tx.outlet.findFirst({
          where: { id: outletId, propertyId: id },
          select: { id: true },
        }))
      )
        throw new NotFoundException('Outlet unavailable');
      const before = outletRules(await profiles(tx, id), outletId);
      const count =
        revision === 0
          ? await tx.$executeRaw`INSERT INTO print_profiles ("propertyId",kind,settings) VALUES (${id},${key},${json}::jsonb) ON CONFLICT DO NOTHING`
          : await tx.$executeRaw`UPDATE print_profiles SET settings=${json}::jsonb,revision=revision+1,"changedAt"=now() WHERE "propertyId"=${id} AND kind=${key} AND revision=${revision}`;
      if (count !== 1)
        throw new ConflictException('Printing rules changed. Reload before editing.');
      await tx.auditLog.create({
        data: {
          propertyId: id,
          actorId: actor.id,
          actorType: 'staff',
          action: 'admin.print_rules.updated',
          targetType: 'outlet',
          targetId: outletId,
          before: { rules: before },
          after: { revision: revision + 1, rules },
        },
      });
    });
    return this.rules(id, actor);
  }
  @Get()
  async read(@hotel() id: string, @CurrentUser() actor: StaffUserData) {
    const settings = await this.receipts.read(id, actor),
      rows = await profiles(this.db, id);
    const info = (key: string) => {
      const r = rows.find((p) => p.kind === key);
      return { revision: r?.revision ?? 0, changedAt: r?.changedAt ?? null };
    };
    return {
      settings,
      automatic: { ...info('automatic'), style: automatic(rows) },
      templates: Object.keys(PRINT_CATALOGUE).map((key) => {
        const kind = PrintKindSchema.parse(key);
        return { kind, ...info(kind), style: profile(rows, kind) };
      }),
    };
  }
  @Put()
  async save(
    @hotel() id: string,
    @CurrentUser() actor: StaffUserData,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(PrintUpdateSchema)) body: z.infer<typeof PrintUpdateSchema>,
  ) {
    await this.receipts.read(id, actor);
    if (!this.auth.verifyStepUp(token, actor.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity before changing printing.',
        },
      });
    const {
        revision,
        draft: { style, kind },
      } = body,
      encoded = JSON.stringify(style);
    await this.db.$transaction(async (tx) => {
      const n =
        revision === 0
          ? await tx.$executeRaw`INSERT INTO print_profiles ("propertyId",kind,settings) VALUES (${id},${kind},${encoded}::jsonb) ON CONFLICT DO NOTHING`
          : await tx.$executeRaw`UPDATE print_profiles SET settings=${encoded}::jsonb,revision=revision+1,"changedAt"=NOW() WHERE "propertyId"=${id} AND kind=${kind} AND revision=${revision}`;
      if (n !== 1)
        throw new ConflictException('Another owner saved changes. Reload before editing.');
      await tx.auditLog.create({
        data: {
          propertyId: id,
          actorId: actor.id,
          actorType: 'staff',
          targetType: 'print_profile',
          targetId: kind,
          action: 'admin.print_profile.updated',
          after: { revision: revision + 1, style },
        },
      });
    });
    return this.read(id, actor);
  }
  @Get('history')
  async history(@hotel() id: string, @CurrentUser() actor: StaffUserData) {
    await this.receipts.read(id, actor);
    const [jobs, docs] = await Promise.all([
      this.db.printJob.findMany({
        where: { propertyId: id },
        select: {
          id: true,
          status: true,
          order: { select: { number: true } },
          outlet: { select: { nameI18n: true } },
          attempts: true,
          updatedAt: true,
        },
        take: 200,
        orderBy: { updatedAt: 'desc' },
      }),
      this.db.auditLog.findMany({
        where: {
          propertyId: id,
          action: {
            in: [
              'document.generated',
              'document.original_reserved',
              'document.repeat_detected',
              'document.copy_requested',
              'document.submitted',
              'document.unconfirmed',
              'document.prepared',
            ],
          },
        },
        select: {
          id: true,
          targetType: true,
          targetId: true,
          action: true,
          createdAt: true,
          after: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    ]);
    return [
      ...jobs.map((j) => ({
        id: j.id,
        title: 'Station · ' + label(j.outlet.nameI18n),
        ref: j.order.number,
        at: j.updatedAt,
        status: j.status,
        attempts: j.attempts,
      })),
      ...docs.map((d) => ({
        id: d.id,
        title: PRINT_CATALOGUE[d.targetType as PrintKind] ?? 'Document',
        ref: d.targetType === 'summary' ? 'Daily' : d.targetId,
        at: d.createdAt,
        status: d.action.slice(9),
        reprint: !!(d.after as { reprint?: boolean })?.reprint,
      })),
    ]
      .sort((a, b) => +b.at - +a.at)
      .slice(0, 200);
  }
  @Get('summary-header')
  async summaryHeader(@hotel() id: string, @CurrentUser() actor: StaffUserData) {
    const settings = await this.receipts.read(id, actor),
      head = await letterhead(this.db, id);
    let logo: string | undefined;
    if (head.logo)
      try {
        logo = (
          await sharp(head.logo, { limitInputPixels: 16000000 })
            .resize({ width: 650, height: 240, fit: 'inside', withoutEnlargement: true })
            .flatten({ background: 'white' })
            .png()
            .toBuffer()
        ).toString('base64');
      } catch {
        // A missing or unreadable logo must not prevent a text-only report.
      }
    return {
      property: head.hotel,
      logo,
      zone: head.zone,
      currency: head.currency,
      design: settings.design,
    };
  }
  @Post('preview.pdf')
  async preview(
    @hotel() id: string,
    @CurrentUser() actor: StaffUserData,
    @Res() reply: FastifyReply,
    @Body(new ZodValidationPipe(DocumentDraftSchema)) body: z.infer<typeof DocumentDraftSchema>,
  ) {
    const settings = await this.receipts.read(id, actor),
      { kind, style } = body;
    if (kind in documentNames) {
      const { design, paper, thermalMarginMm, registration } = settings;
      const result = await this.receipts.preview(
        id,
        { design, paper: style.paper ?? paper, thermalMarginMm, registration },
        actor,
        kind as OrderDocument,
        style,
      );
      return pdf(reply, result.bytes, kind);
    }
    const head = await letterhead(this.db, id);
    const now = new Date('2026-12-01T10:15:00Z');
    if (kind === 'combined')
      return pdf(
        reply,
        await combined(
          head,
          style,
          'Restaurant (Table 4)',
          now,
          [1, 2].map((n) => ({
            number: 'ROUND 0' + n,
            currency: head.currency,
            lines: [
              {
                name: n === 1 ? 'Rice with vegetables' : 'Fresh juice',
                quantity: 2,
                unitMinor: 150000,
                amountMinor: 300000,
                modifiers: [n === 1 ? 'Mild' : 'Chilled'],
              },
            ],
            totalMinor: 330000,
            serviceChargeMinor: 30000,
            tipMinor: 0,
            creditMinor: 0,
            taxMinor: 20930,
            vat: 'VAT 7.5% (incl.)',
            dueMinor: n === 1 ? 0 : 330000,
          })),
          'Sample cashier',
          true,
        ),
        kind,
      );
    if (kind === 'folio')
      return pdf(
        reply,
        await buildFolioPdf(
          {
            hotel: head.hotel,
            zone: head.zone,
            reference: 'SAMPLE-04',
            rooms: ['204'],
            arrival: now,
            amounts: {
              currency: head.currency,
              revision: 1,
              accommodation: 5000000,
              other: 0,
              paid: 2500000,
            },
            charges: [
              {
                date: now,
                order: 'SAMPLE-001',
                outlet: 'Restaurant',
                amount: 330000,
                currency: head.currency,
              },
            ],
          },
          head,
          style,
          'Sample reception',
          true,
        ),
        kind,
      );
    const rows: SheetRow[] = dispatch.includes(kind)
      ? [
          ['Outlet', 'Restaurant'],
          ['Destination', kind === 'room' ? 'Room 204' : 'Table 4'],
          ['Items', 'Qty', 'heading'],
          ['Grilled fish', '2'],
          ['+ Mild spice'],
          ['Pineapple juice', '1'],
        ]
      : [
          ['Location', 'Main store'],
          ['Product', 'Bottled water'],
          ['Unit change', kind === 'receive' ? '+12' : '−2'],
          ['Reason', 'Sample record'],
        ];
    if (style.staff) rows.push(['Prepared by', 'SAMPLE STAFF']);
    rows.push(['Received by', '____________', 'total']);
    return pdf(reply, await sheet(head, kind, style, 'SAMPLE-001', rows, true), kind);
  }
  @Get('records/:kind')
  async records(
    @hotel() id: string,
    @CurrentUser() actor: StaffUserData,
    @Param('kind') kind: string,
    @Query('q') q?: string,
  ) {
    await this.receipts.read(id, actor);
    return listRecords(this.db, id, kind, q);
  }
  @Get('records/:kind/:ref/pdf')
  async document(
    @hotel() id: string,
    @CurrentUser() actor: StaffUserData,
    @Res() reply: FastifyReply,
    @Param('kind', new ZodValidationPipe(PrintKindSchema)) kind: PrintKind,
    @Param('ref', ParseUUIDPipe) ref: string,
  ) {
    await this.receipts.read(id, actor);
    return renderRecord(this.db, id, actor, reply, kind, ref);
  }
}

export async function listRecords(
  db: PrismaClient,
  id: string,
  kind: string,
  q?: string,
  outletId?: string,
) {
  const search = q?.trim().slice(0, 80);
  if (stock.includes(kind))
    return (
      await db.stockMovement.findMany({
        where: {
          propertyId: id,
          kind,
          ...(outletId ? { balance: { locationKey: outletId } } : {}),
          ...(search ? { reason: { contains: search, mode: 'insensitive' } } : {}),
        },
        include: { balance: { include: { menuItem: { select: { baseNameI18n: true } } } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      })
    ).map((r) => ({
      id: r.id,
      at: r.createdAt,
      title: label(r.balance.menuItem.baseNameI18n) + ' · ' + r.quantity,
    }));
  if (dispatch.includes(kind))
    return (
      await db.order.findMany({
        where: {
          propertyId: id,
          isSynthetic: false,
          ...(outletId ? { outletId } : {}),
          ...(kind === 'room' ? { roomId: { not: null } } : {}),
          status: { notIn: ['cancelled', 'voided', 'expired', 'cart_pending'] },
          ...(search ? { number: { contains: search, mode: 'insensitive' } } : {}),
        },
        select: {
          id: true,
          placedAt: true,
          number: true,
          outlet: { select: { nameI18n: true } },
        },
        orderBy: { placedAt: 'desc' },
        take: 50,
      })
    ).map((o) => ({
      id: o.id,
      at: o.placedAt,
      title: o.number + ' · ' + label(o.outlet.nameI18n),
    }));
  throw new NotFoundException();
}
export async function renderRecord(
  db: PrismaClient,
  id: string,
  actor: StaffUserData,
  reply: FastifyReply,
  kind: PrintKind,
  ref: string,
  outletId?: string,
  print = true,
) {
  const head = await letterhead(db, id),
    settings = await profiles(db, id),
    style = profile(settings, kind),
    rows: SheetRow[] = [];
  let title: string;
  let site: string | undefined;
  let internal = false;
  let reportDayKey: string | undefined;
  if (stock.includes(kind)) {
    const r = await db.stockMovement.findFirst({
      where: {
        propertyId: id,
        id: ref,
        kind,
        ...(outletId ? { balance: { locationKey: outletId } } : {}),
      },
      include: { balance: { include: { menuItem: { select: { baseNameI18n: true } } } } },
    });
    if (!r) throw new NotFoundException();
    site = r.balance.locationKey;
    const places = await db.outlet.findMany({
      where: { propertyId: id },
      select: { id: true, nameI18n: true },
    });
    const location = (key: string) =>
      key === 'shared'
        ? 'Main store'
        : label(places.find((o) => o.id === key)?.nameI18n) || 'Outlet';
    title = stamp(r.createdAt, head.zone) ?? '';
    reportDayKey = reportDay(r.createdAt, head.zone);
    rows.push(['Location', location(r.balance.locationKey)]);
    if (kind === 'transfer') {
      const destination = await db.stockMovement.findFirst({
        where: { propertyId: id, eventKey: r.eventKey + ':in', kind: 'transfer_in' },
        include: { balance: true },
      });
      if (destination) rows.push(['Destination', location(destination.balance.locationKey)]);
    }
    const log = await db.auditLog.findFirst({
      where: {
        propertyId: id,
        targetId: r.id,
        targetType: 'stock_movement',
        action: 'stock.' + kind,
      },
      select: { before: true, after: true },
    });
    const before = (log?.before as { onHand?: number })?.onHand,
      after = (log?.after as { onHand?: number })?.onHand;
    rows.push(['Product', label(r.balance.menuItem.baseNameI18n), 'heading']);
    if (before !== undefined) rows.push(['Before', String(before)]);
    rows.push(['Unit change', (r.quantity > 0 ? '+' : '') + r.quantity]);
    if (after !== undefined) rows.push([kind === 'count' ? 'Counted' : 'After', String(after)]);
    rows.push(['Reason', r.reason]);
  } else if (dispatch.includes(kind)) {
    const o = await db.order.findFirst({
      where: {
        propertyId: id,
        id: ref,
        ...(outletId ? { outletId } : {}),
        isSynthetic: false,
        ...(kind === 'room' ? { roomId: { not: null } } : {}),
        status: { notIn: ['cancelled', 'voided', 'expired', 'cart_pending'] },
      },
      include: {
        ...timedBill,
        outlet: true,
        room: true,
        table: true,
        items: { where: { status: { notIn: ['cancelled', 'voided'] } } },
      },
    });
    if (!o) throw new NotFoundException();
    site = o.outletId;
    title = o.number;
    const clock = orderClock(o);
    internal = o.paymentMethod === 'owner_internal';
    if (o.dailyNumber) rows.push(['Record ID: ' + o.dailyNumber, undefined, 'heading']);
    rows.push(
      ['Outlet', label(o.outlet.nameI18n)],
      [
        'Destination',
        o.room
          ? 'Room ' + o.room.number
          : o.table
            ? 'Table ' + o.table.label.replace(/^table\s+/i, '')
            : 'Pickup',
      ],
      ['Order time', stamp(o.placedAt, head.zone) ?? 'Unavailable'],
      [
        'Paid time',
        clock.paidAt
          ? (clock.clockState === 'Partial' ? 'Partial · ' : '') + stamp(clock.paidAt, head.zone)
          : clock.postedAt
            ? 'Room posting'
            : clock.clockState === 'Paid'
              ? 'Unavailable'
              : clock.clockState,
      ],
      ['Items', 'Qty', 'heading'],
    );
    for (const item of o.items) {
      const data = item.menuItemSnapshot as {
        name?: string;
        modifierDescriptions?: string[];
        notes?: string;
      };
      rows.push([data.name ?? 'Item', String(item.quantity)]);
      for (const opt of data.modifierDescriptions ?? []) rows.push(['+ ' + opt, undefined, 'note']);
      if (data.notes) rows.push([data.notes, undefined, 'note']);
    }
    if (o.notes) rows.push(['Instructions', o.notes]);
  } else throw new NotFoundException();
  const content = rows.slice();
  if (style.staff) rows.push(['Prepared by', actor.name.toUpperCase()]);
  if (internal)
    for (const label of internalOrderSignatures) rows.push([label, undefined, 'signature']);
  else rows.push(['Received by', '____________', 'total']);
  const header = reportDayKey ? reportPrintDates({ day: reportDayKey, zone: head.zone }) : [];
  const bytes = await sheet(head, kind, style, title, [...header, ...rows]);
  const issued = print
    ? await issuePdf(reply, bytes, db, actor.id, id, site ?? 'property', kind, ref, content)
    : bytes;
  await recordDocument(db, id, actor.id, kind, title, issued !== bytes);
  const target = site ?? outletId;
  const rule =
    print && target
      ? outletRules(settings, target).find(
          (r) => r.kind === kind && r.event === (issued === bytes ? 'manual' : 'reprint'),
        )
      : undefined;
  if (rule?.copies === 0) throw new ForbiddenException('Printing disabled for this outlet.');
  return pdf(reply, await copies(issued, print ? (rule?.copies ?? style.copies) : 1), kind);
}
