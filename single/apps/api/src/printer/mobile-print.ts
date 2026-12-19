import { registerOutput } from './register.js';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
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
import { automatic, profiles, profile } from './profiles.js';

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
  return kinds;
}
@Controller('api/v1/staff/mobile/printing/:outletId')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MobilePrintController {
  constructor(private db: PrismaClient) {}
  private async authorize(actor: StaffUserData, outletId: string, kind?: PrintKind) {
    const outlet = await this.db.outlet.findFirst({
      where: { id: outletId, status: 'active' },
      select: {
        propertyId: true,
        property: { select: { receiptPrintPaper: true, receiptPrintMarginMm: true } },
      },
    });
    if (!outlet) throw new ForbiddenException();
    const allowed = permittedDocuments(actor, outlet.propertyId, outletId);
    if (!allowed.length || (kind && !allowed.includes(kind))) throw new ForbiddenException();
    return { ...outlet, allowed };
  }
  @Get()
  async policy(@CurrentUser() actor: StaffUserData, @site() outletId: string) {
    const { allowed, propertyId, property } = await this.authorize(actor, outletId);
    const rows = await profiles(this.db, propertyId);
    return {
      automatic: automatic(rows),
      paper: property.receiptPrintPaper,
      margin: property.receiptPrintMarginMm,
      documents: allowed.map((kind) => {
        const style = profile(rows, kind);
        return { kind, paper: style.paper ?? property.receiptPrintPaper, copies: style.copies };
      }),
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
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const { propertyId } = await this.authorize(actor, outletId, 'sales');
    const order = await this.db.order.findFirst({
      where: { id, propertyId, outletId, isSynthetic: false },
      select: {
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
    if (!order) throw new ForbiddenException();
    return order;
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
