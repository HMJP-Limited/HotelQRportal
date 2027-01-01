import { cashierAccess } from '@hotelqr/contracts';
import { registerOutput } from '../printer/register.js';
import { copies } from '../printer/profiles.js';
import { terminalBridge } from '../integrations/hotel-bridge.js';
import { sendEquipment } from '../printer/equipment.js';
import {
  Body,
  Controller,
  Post,
  Get,
  UseGuards,
  Param,
  ForbiddenException,
  ConflictException,
  NotFoundException,
  Headers,
  ParseUUIDPipe,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { Roles } from '../auth/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { IntegrationConfigService } from '../integrations/integration-config.service.js';
import { OrderService } from '../order/order.service.js';
import { assistedOutletScope } from '../order/assisted-scope.js';
import { readRoutes, Routes } from '../printer/routes.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { billPayments, dueOnBill, assertNoPendingCorrection } from '../finance/bill-balance.js';

const save = z.object({ routes: Routes, revision: z.number().int().nonnegative() }).strict();
const probe = z
  .object({ printer: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/), print: z.boolean() })
  .strict();
const payment = z
  .object({ amountMinor: z.number().int().positive(), currency: z.string().length(3) })
  .strict();
const receipt = z
  .object({ reference: z.string().trim().min(1).max(128), requestId: z.string().uuid() })
  .strict();
@Controller('api/v1')
@UseGuards(JwtAuthGuard, RolesGuard)
export class EquipmentController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
    private config: IntegrationConfigService,
    private orders: OrderService,
  ) {}
  private async owner(actor: StaffUserData, id: string, step?: string) {
    const owners = actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (!(await resolveStaffTenantScope(this.db, owners)).propertyIds.has(id))
      throw new ForbiddenException();
    if (step !== undefined && !this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to manage devices' },
      });
  }
  @Get('superadmin/properties/:id/equipment')
  @Roles('group_admin')
  async list(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: StaffUserData) {
    await this.owner(actor, id);
    const rows = await this.db.outlet.findMany({
      where: { propertyId: id },
      select: { id: true, nameI18n: true, printRoutes: true, routeRevision: true },
      orderBy: { createdAt: 'asc' },
    });
    return Promise.all(
      rows.map(async (o) => ({
        id: o.id,
        name:
          (o.nameI18n as { en?: string }).en ||
          Object.values(o.nameI18n as Record<string, string>)[0],
        routes: readRoutes(o.printRoutes),
        revision: o.routeRevision,
        failed: await this.db.printJob.count({
          where: { outletId: o.id, status: { in: ['failed', 'dlq'] } },
        }),
        pending: await this.db.printJob.count({
          where: { outletId: o.id, status: { in: ['printing', 'pending'] } },
        }),
      })),
    );
  }
  @Post('superadmin/properties/:id/equipment/:outletId')
  @Roles('group_admin')
  async save(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Headers('x-step-up-token') step: string,
    @Body(new ZodValidationPipe(save)) input: z.infer<typeof save>,
  ) {
    await this.owner(actor, id, step || '');
    return this.db.$transaction(async (tx) => {
      const result = await tx.outlet.updateMany({
        where: { id: outletId, propertyId: id, routeRevision: input.revision },
        data: { printRoutes: input.routes, routeRevision: { increment: 1 } },
      });
      if (!result.count)
        throw new ConflictException('Reload the latest outlet settings before saving.');
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId: id,
          targetType: 'outlet',
          targetId: outletId,
          action: 'outlet.equipment.updated',
          after: input.routes,
        },
      });
      return { saved: true };
    });
  }
  @Get('staff/outlets/:outletId/equipment')
  @Roles(...ASSISTED_ORDER_ROLES)
  async capabilities(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    const o = await this.db.outlet.findFirst({
      where: { id: outletId, ...assistedOutletScope(actor) },
      select: {
        propertyId: true,
        printRoutes: true,
        property: {
          select: {
            integrationConfig: { select: { printerProvider: true, printerEndpoint: true } },
          },
        },
      },
    });
    if (!o) throw new NotFoundException();
    const r = readRoutes(o.printRoutes);
    const config = o.property.integrationConfig;
    const enabled =
      !!config?.printerEndpoint &&
      config.printerProvider !== 'none' &&
      config.printerEndpoint === process.env.HOTELQR_GATEWAY_URL &&
      process.env.HOTELQR_GATEWAY_PROPERTY_ID === o.propertyId &&
      (process.env.HOTELQR_GATEWAY_SECRET?.length ?? 0) >= 32;
    return {
      drawer:
        enabled &&
        r.enabled &&
        !!r.drawer &&
        !!r.cashier &&
        actor.roles.some(
          (v) =>
            cashierAccess(v) &&
            v.propertyId === o.propertyId &&
            (!v.outletId || v.outletId === outletId),
        ),
      counter: enabled && !!r.cashier,
      autoVerify:
        enabled &&
        r.enabled &&
        !!r.terminal &&
        !!terminalBridge(o.propertyId, outletId, r.terminal) &&
        actor.roles.some(
          (v) =>
            cashierAccess(v) &&
            v.propertyId === o.propertyId &&
            (!v.outletId || v.outletId === outletId),
        ),
      terminal:
        enabled &&
        !!r.terminal &&
        actor.roles.some(
          (role) =>
            cashierAccess(role) &&
            role.propertyId === o.propertyId &&
            (!role.outletId || role.outletId === outletId),
        ),
    };
  }
  @Post('superadmin/properties/:id/equipment/:outletId/test')
  @Roles('group_admin')
  async probe(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(probe)) body: z.infer<typeof probe>,
  ) {
    await this.owner(actor, id);
    const o = await this.db.outlet.findFirstOrThrow({ where: { id: outletId, propertyId: id } });
    const r = readRoutes(o.printRoutes);
    if (
      ![
        r.kitchen,
        r.bar,
        r.cashier,
        ...(r.kitchens ?? []).map((k) => k.printer),
        ...r.stations.map((s) => s.printer),
      ].includes(body.printer)
    )
      throw new ForbiddenException();
    return sendEquipment(
      this.config,
      id,
      body.printer,
      body.print ? 'test' : 'status',
      randomUUID(),
      body.print
        ? Buffer.from('HotelQR printer test\n' + body.printer + '\n\n\n')
        : Buffer.from('{}'),
    );
  }
  @Post('staff/outlets/:outletId/equipment/drawer')
  @Roles('cashier')
  async drawer(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Headers('x-step-up-token') step: string,
    @Body(
      new ZodValidationPipe(
        z
          .object({ requestId: z.string().uuid(), reason: z.string().trim().min(4).max(150) })
          .strict(),
      ),
    )
    body: { requestId: string; reason: string },
  ) {
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify before opening the drawer.' },
      });
    const outlet = await this.db.outlet.findFirst({
      where: { id: outletId, ...assistedOutletScope(actor, true) },
    });
    if (!outlet) throw new NotFoundException();
    const routes = readRoutes(outlet.printRoutes);
    if (!routes.enabled || !routes.drawer || !routes.cashier) throw new ForbiddenException();
    await this.db.auditLog.create({
      data: {
        propertyId: outlet.propertyId,
        actorId: actor.id,
        actorType: 'staff',
        action: 'drawer.open.requested',
        targetType: 'outlet',
        targetId: outletId,
        reason: body.reason,
        after: { requestId: body.requestId },
      },
    });
    return sendEquipment(
      this.config,
      outlet.propertyId,
      routes.cashier,
      'drawer',
      'drawer:manual:' + body.requestId,
      Buffer.from('{}'),
    );
  }
  @Post('staff/outlets/:outletId/equipment/receipt')
  @Roles(...ASSISTED_ORDER_ROLES)
  async print(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(receipt)) body: z.infer<typeof receipt>,
  ) {
    const o = await this.db.order.findFirst({
      where: {
        outletId,
        outlet: assistedOutletScope(actor),
        isSynthetic: false,
        OR: [{ id: body.reference }, { number: body.reference }],
      },
      include: { outlet: true },
    });
    if (!o) throw new NotFoundException();
    const target = readRoutes(o.outlet.printRoutes).cashier;
    if (!target) throw new ConflictException('No counter printer is assigned to this outlet.');
    const pdf = await this.orders.getStaffOrderPrint(
      o.id,
      outletId,
      actor,
      undefined,
      undefined,
      false,
      async (kind) =>
        (await registerOutput(this.db, actor.id, o.propertyId, outletId, o, kind, 'web')).repeat,
    );
    return sendEquipment(
      this.config,
      o.propertyId,
      target,
      'receipt',
      'receipt:' + o.id + ':' + body.requestId,
      await copies(pdf.bytes, pdf.kind === 'check' && !pdf.reprint ? 2 : 1),
    );
  }
  @Post('staff/outlets/:outletId/equipment/:orderId/terminal')
  @Roles('cashier')
  async terminal(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(payment)) body: z.infer<typeof payment>,
  ) {
    // Serialize dispatch intent with bill corrections. Send only after the intent commits.
    const { o, target, key, amountMinor } = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${orderId}))`;
      const o = await tx.order.findFirst({
        where: {
          id: orderId,
          outletId,
          outlet: assistedOutletScope(actor, true),
          isSynthetic: false,
          paymentMethod: 'manual_pos',
        },
        include: { ...billPayments, outlet: true },
      });
      if (!o) throw new NotFoundException();
      const target = readRoutes(o.outlet.printRoutes).terminal;
      if (!target) throw new ConflictException('No POS terminal is assigned to this outlet.');
      await assertNoPendingCorrection(tx, o.id);
      const amountMinor = dueOnBill(o);
      if (!amountMinor || amountMinor !== body.amountMinor || o.currency !== body.currency)
        throw new ConflictException('Refresh the outstanding balance.');
      const key = ['terminal', o.id, o.financialRevision, amountMinor].join(':');
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId: o.propertyId,
          targetType: 'order',
          targetId: o.id,
          action: 'pos.amount.requested',
          after: { amountMinor, target, key },
        },
      });
      return { o, target, key, amountMinor };
    });
    return sendEquipment(
      this.config,
      o.propertyId,
      target,
      'terminal',
      key,
      Buffer.from(
        JSON.stringify({
          orderId: o.id,
          number: o.number,
          amountMinor,
          currency: o.currency,
          outletId,
        }),
      ),
    );
  }
}
