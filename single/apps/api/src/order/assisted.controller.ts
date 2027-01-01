import { dateWindow, localToday } from '../reports/report-calendar.js';
import { related, repeatSelection, repeatWindow } from './repeat-orders.js';
import { ForbiddenException } from '@nestjs/common';
import { printRule } from '@hotelqr/contracts';
import { outletRules } from '../printer/profiles.js';
import { mergedReceipt } from '../finance/merged-payment.js';
import { takesOrders } from '@hotelqr/contracts';
import { available, staffSurface } from '../payment/collections-policy.js';
import { changeHistoryPage } from './order-change-history.js';
import { bulkMoveOutlet, bulkOutletMoveInput } from './outlet-transfer-batch.js';
import { moveOutlet, outletMoveInput, outletMoveScope } from './outlet-transfer.js';
import { orderAttribution, transferInput, creditedOrders } from '../order/order-attribution.js';
import { ScopedTask } from '../staff/tasks.js';
import { changeRoles, changeQueue, act, interval } from './change-tickets.js';
import { chargeQuery, chargeReport } from './charge-report.js';
import { routing } from '../manager/pos-operations.js';
import { orderNotes, notesSchema } from './order-links.js';
import { revisions, revisionTicket } from './revision-log.js';
import { jobCopies } from '../printer/job-copies.js';
import { canWaive } from './service-count.js';
import { editableOrder, editView, editSchema, type Edit } from './unpaid-edit.js';
import { createHash, randomUUID } from 'node:crypto';
import { CreateServiceRequestSchema } from '@hotelqr/contracts';
import { ServiceCallService } from '../service/service.service.js';
import { posRule, posInitial } from './pos-menu.js';
import { registerOutput } from '../printer/register.js';
import { profiles, recordDocument, copies } from '../printer/profiles.js';
import { automatic } from '../printer/profiles.js';
import { z } from 'zod';
import { ReceiptPaperSchema } from '@hotelqr/contracts';
import { PricingService, roomPricingOutlets } from '../cart/pricing.service.js';
import {
  Body,
  ConflictException,
  Header,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Query,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { PrismaClient } from '@prisma/client';
import {
  ASSISTED_ORDER_ROLES,
  CASHIER_ROLES,
  AssistedCardInputSchema,
  AssistedDraftSchema,
  AssistedPlacementSchema,
  type AssistedDraft,
  type AssistedPlacement,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { loadSupply, availableStock } from '../catalog/catalog-inventory.js';
import { menuSection, MenuService } from '../menu/menu.service.js';
import { PaymentService } from '../payment/payment.service.js';
import { Public } from '../auth/public.decorator.js';
import { AssistedPaymentPolicy } from './assisted-payment-policy.js';
import { OrderService } from './order.service.js';
import {
  allOrders,
  assistedOrderChanges,
  tillOrders,
  personalOrders,
  historyQuery,
  personalStats,
  statsQuery,
} from './assisted-history.js';
import { assistedOutletScope, documentScope, guestDocumentScope } from './assisted-scope.js';

const requestSchema = z
  .object({
    requestId: z.string().uuid(),
    itemId: z.string().uuid().nullable(),
    kind: z.enum(['room', 'table']),
    location: z.string().uuid(),
    request: CreateServiceRequestSchema,
  })
  .strict();
@Controller('api/v1/staff/assisted-orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...ASSISTED_ORDER_ROLES)
export class AssistedOrderController {
  constructor(
    private readonly db: PrismaClient,
    private readonly menu: MenuService,
    private readonly orders: OrderService,
    private readonly payments: PaymentService,
    private readonly policy: AssistedPaymentPolicy,
    private readonly pricing: PricingService,
    private readonly calls: ServiceCallService,
  ) {}

  // Validate every selected order in the service. No synthetic manager role for page grants.
  @Roles()
  @Post('assignment/:propertyId')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  reassign(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body(new ZodValidationPipe(transferInput)) body: z.infer<typeof transferInput>,
  ) {
    return orderAttribution(this.db, actor, propertyId, body);
  }
  @Roles()
  @Get('move-outlet/:propertyId/access')
  @Header('Cache-Control', 'private, no-store')
  async outletTransferAccess(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    const scope = await outletMoveScope(this.db, actor, propertyId);
    const destinations =
      scope.all || scope.outlets.length
        ? await this.db.outlet.findMany({
            where: {
              propertyId,
              status: 'active',
              ...(scope.all ? {} : { id: { in: scope.outlets } }),
            },
            select: { id: true, nameI18n: true },
          })
        : [];
    return {
      ...scope,
      destinations: destinations.map((outlet) => ({
        id: outlet.id,
        name: String((outlet.nameI18n as { en?: string }).en ?? 'Outlet'),
      })),
    };
  }

  @Roles()
  @Post('move-outlet/:propertyId')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async transferOutlet(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body(new ZodValidationPipe(outletMoveInput)) body: z.infer<typeof outletMoveInput>,
  ) {
    const result = await moveOutlet(this.db, actor, propertyId, body);
    if ('moved' in result && !result.paid)
      await this.orders.announceTransfer(body.id, body.source, result.revision);
    return result;
  }

  @Roles()
  @Post('bulk-move-outlet/:propertyId')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async transferOutletBatch(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body(new ZodValidationPipe(bulkOutletMoveInput)) body: z.infer<typeof bulkOutletMoveInput>,
  ) {
    const result = await bulkMoveOutlet(this.db, actor, propertyId, body);
    if (result.moved) {
      await Promise.allSettled(
        result.moved
          .filter((order) => !order.paid)
          .map((order) => this.orders.announceTransfer(order.id, body.source, order.revision)),
      );
    }
    return result;
  }

  @Post('outlets/:id/notes')
  @ScopedTask('waiter', 'orders.take')
  @Header('Cache-Control', 'no-store')
  notes(
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(notesSchema)) input: z.infer<typeof notesSchema>,
  ) {
    return orderNotes(this.db, actor, id, input);
  }

  @Get('outlets')
  @ScopedTask('waiter', 'tables.manage', 'orders.take')
  async outlets(@CurrentUser() actor: StaffUserData) {
    const surface = await staffSurface(this.db, actor);
    const outlets = await this.db.outlet.findMany({
      where: { ...assistedOutletScope(actor), status: 'active' },
      select: {
        id: true,
        nameI18n: true,
        isAcceptingOrders: true,
        propertyId: true,
        property: { select: { name: true, checkoutMethods: true, collectionPolicy: true } },
      },
      orderBy: { id: 'asc' },
    });
    return outlets
      .map((outlet) => ({
        id: outlet.id,
        name: String((outlet.nameI18n as Record<string, string>)?.en || 'Outlet'),
        property: outlet.property.name,
        checkoutMethods: available(outlet.property, outlet.id, surface).filter((m) =>
          outlet.property.checkoutMethods.includes(m),
        ),
        propertyId: outlet.propertyId,
        open: outlet.isAcceptingOrders,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  @Post('outlets/:id/service-requests')
  @ScopedTask('waiter', 'orders.take')
  async requestService(
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(requestSchema)) body: z.infer<typeof requestSchema>,
  ) {
    const outlet = await this.db.outlet.findFirst({
      where: { ...assistedOutletScope(actor), id, status: 'active', isAcceptingOrders: true },
    });
    if (
      !outlet ||
      !takesOrders(actor, outlet.propertyId, id) ||
      !(await posRule(this.db, outlet.propertyId, id, actor)).order.includes('services')
    )
      throw new NotFoundException('Services unavailable');
    const roomId = body.kind === 'room' ? body.location : null,
      tableId = body.kind === 'table' ? body.location : null;
    const location = roomId
      ? await this.db.room.findFirst({ where: { id: roomId, propertyId: outlet.propertyId } })
      : await this.db.table.findFirst({ where: { id: body.location, outletId: id } });
    if (!location) throw new NotFoundException('Destination unavailable');
    const custom = body.itemId
      ? await this.db.outletMenuItem.findFirst({
          where: { outletId: id, id: body.itemId },
          include: { menuItem: true },
        })
      : null;
    const dept = (custom?.menuItem.sourceData as { hotelService?: string } | null)?.hotelService;
    if (custom && (dept === 'maintenance' || dept === 'laundry')) {
      const menu = await this.context(actor, id, '1');
      const line = menu.items.find((x) => x.id === custom.id);
      if (!line || Number(line.priceMinor) !== 0 || body.request.type !== 'housekeeping')
        throw new ConflictException('Service changed. Check the current price.');
      const prefix = dept === 'laundry' ? '[Laundry] ' : '[Maintenance] ';
      body.request.details = (prefix + line.name + ' · ' + (body.request.details ?? '')).slice(
        0,
        1000,
      );
    } else {
      const offers = await this.calls.catalogue(outlet.propertyId, id);
      if (
        !offers.some(
          (o) =>
            o.type === body.request.type &&
            o.outletMenuItemId === body.itemId &&
            (body.itemId !== null || ['bill', 'waiter', 'housekeeping'].includes(o.type)) &&
            o.available &&
            o.priceMinor === 0,
        )
      )
        throw new ConflictException('Service changed. Reload the menu.');
    }
    // A retry from the same staff member reuses the same service session. No guest token is issued.
    const hash = createHash('sha256')
      .update(JSON.stringify([actor.id, id, body.requestId]))
      .digest('hex');
    const sid =
      hash.slice(0, 8) +
      '-' +
      hash.slice(8, 12) +
      '-4' +
      hash.slice(13, 16) +
      '-a' +
      hash.slice(17, 20) +
      '-' +
      hash.slice(20, 32);
    const session = await this.db.guestSession.upsert({
      where: { id: sid },
      update: {},
      create: {
        id: sid,
        outletId: id,
        roomId,
        tableId,
        qrToken: 'staff-service:' + actor.id,
        signedTokenHash: createHash('sha256').update(randomUUID()).digest('hex'),
      },
    });
    if (session.roomId !== roomId || session.tableId !== tableId || session.outletId !== id)
      throw new ConflictException('Destination changed');
    const previous = await this.db.serviceRequest.findFirst({ where: { guestSessionId: sid } });
    if (previous && previous.type !== body.request.type)
      throw new ConflictException('Request changed');
    return previous ? this.calls.response(previous) : this.calls.create(session.id, body.request);
  }
  @Get('outlets/:id/stock/:binding')
  @ScopedTask('waiter', 'tables.manage', 'orders.take')
  @Header('Cache-Control', 'no-store')
  async stockLimit(
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('binding', ParseUUIDPipe) binding: string,
  ) {
    const item = await this.db.outletMenuItem.findFirst({
      where: {
        id: binding,
        outletId: id,
        isAvailable: true,
        outlet: { ...assistedOutletScope(actor), status: 'active' },
        menuItem: { isActive: true },
      },
      include: { menuItem: { include: { stockBalances: true } } },
    });
    if (!item) throw new NotFoundException('Product unavailable');
    await loadSupply(this.db, item.menuItem.propertyId, id, [item]);
    return { limit: availableStock(item.menuItem, item) };
  }

  @Get('outlets/:id/favourites')
  @ScopedTask('waiter', 'tables.manage', 'orders.take')
  @Header('Cache-Control', 'private, no-store')
  async favourites(
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('sales') sales?: string,
  ) {
    const outlet = await this.db.outlet.findFirst({
      where: { ...assistedOutletScope(actor), id, status: 'active' },
      select: { propertyId: true, property: { select: { timeZone: true } } },
    });
    if (!outlet) throw new NotFoundException('Outlet unavailable');
    const zone = outlet.property.timeZone;
    const day = localToday(zone);
    const { start, end } = dateWindow(day, day, zone);
    const where = {
      status: { notIn: ['cancelled', 'voided', 'refunded'] },
      order: {
        propertyId: outlet.propertyId,
        outletId: id,
        isSynthetic: false,
        status: {
          notIn: ['cart_pending', 'cancelled', 'voided', 'expired', 'refunded', 'rejected'],
        },
        paymentMethod: { not: 'owner_internal' },
        ...creditedOrders(actor.id),
      },
    };
    const [totals, daily] = await Promise.all([
      this.db.orderItem.groupBy({
        by: ['outletMenuItemId'],
        where,
        _sum: { quantity: true, linePriceMinor: true },
      }),
      sales === '1'
        ? this.db.orderItem.groupBy({
            by: ['outletMenuItemId'],
            where: { ...where, order: { ...where.order, placedAt: { gte: start, lt: end } } },
            _sum: { quantity: true },
          })
        : [],
    ]);
    const today = new Map(daily.map((t) => [t.outletMenuItemId, t._sum.quantity ?? 0]));

    const { rule } = await routing(this.db, outlet.propertyId, id);
    const result = new Map(
      totals.map((t) => [
        t.outletMenuItemId,
        {
          id: t.outletMenuItemId,
          today: today.get(t.outletMenuItemId) ?? 0,
          units: t._sum.quantity ?? 0,
          amount: t._sum.linePriceMinor ?? 0,
        },
      ]),
    );
    // Return only products available at the selling outlet. Split tickets
    // use the source binding, so match by property product across outlets.
    if (rule) {
      const bindings = await this.db.outletMenuItem.findMany({
        where: { outletId: id },
        select: {
          id: true,
          menuItemId: true,
          menuItem: {
            select: { sku: true, sourceData: true, category: { select: { code: true } } },
          },
        },
      });
      const destinations = [...new Set([rule.food, rule.drinks].filter((x) => x !== id))];
      const rows = destinations.length
        ? await this.db.$queryRaw<
            { site: string; product: string; today: number; units: number; amount: number }[]
          >`
        select coalesce(t.destination,o."outletId") site,x."menuItemId" product,sum(i.quantity)::float8 units,sum(i."linePriceMinor")::float8 amount,
          coalesce(sum(i.quantity) filter(where o."placedAt">=${start} and o."placedAt"<${end}),0)::float8 today
        from active_orders o join order_items i on i."orderId"=o.id
        join outlet_menu_items x on x.id=i."outletMenuItemId"
        left join prep_tickets t on t.order_id=o.id and t.lines @> jsonb_build_array(jsonb_build_object('id',i.id))
        where o."propertyId"=${outlet.propertyId} and coalesce(t.destination,o."outletId")=any(${destinations}::text[])
        and not o."isSynthetic" and o."paymentMethod"<>'owner_internal'
        and o.status not in ('cart_pending','cancelled','voided','expired','refunded','rejected')
        and i.status not in ('cancelled','voided','refunded') and t.stage is distinct from 'cancelled'
        group by 1,2`
        : [];
      const ranked = new Map(rows.map((t) => [t.site + '/' + t.product, t]));
      for (const item of bindings) {
        const site = rule[menuSection(item.menuItem) === 'drinks' ? 'drinks' : 'food'];
        if (site === id) continue;
        const match = ranked.get(site + '/' + item.menuItemId);
        result.delete(item.id);
        if (match)
          result.set(item.id, {
            id: item.id,
            today: match.today,
            units: match.units,
            amount: match.amount,
          });
      }
    }
    const ordered = [...result.values()]
      .filter((t) => t.units > 0)
      .sort((a, b) => b.units - a.units || a.id.localeCompare(b.id));
    return sales === '1' ? ordered : ordered.map((t) => t.id);
  }

  @Get('outlets/:id')
  @ScopedTask('waiter', 'tables.manage', 'orders.take')
  async context(
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('posMenus') desktop?: string,
    @Query('showStock') showStock?: string,
  ) {
    const outlet = await this.db.outlet.findFirst({
      where: { ...assistedOutletScope(actor), id, status: 'active' },
      select: {
        propertyId: true,
        type: true,
        property: {
          select: {
            branding: true,
            baseCurrency: true,
            checkoutMethods: true,
            collectionPolicy: true,
            taxConfig: true,
            serviceChargePolicy: true,
            serviceChargeRevision: true,
            outletServiceCharges: true,
            outlets: roomPricingOutlets,
          },
        },
      },
    });
    if (!outlet) throw new NotFoundException('Outlet unavailable');
    const rule = await posRule(this.db, outlet.propertyId, id, actor);
    outlet.property.checkoutMethods = available(
      outlet.property,
      id,
      await staffSurface(this.db, actor),
    ).filter((m) => outlet.property.checkoutMethods.includes(m));
    const [menu, tables, rooms, allowed] = await Promise.all([
      this.menu.getOutletMenu(
        {
          propertyId: outlet.propertyId,
          outletId: id,
          deviceLanguage: 'en',
          displayCurrency: null,
        },
        'en',
        [],
        [],
        true,
        desktop === '1',
      ),
      this.db.table.findMany({
        where: { outletId: id },
        select: { id: true, label: true },
        orderBy: { label: 'asc' },
      }),
      this.db.room.findMany({
        where: { propertyId: outlet.propertyId },
        select: {
          id: true,
          number: true,
          stays: { where: { checkedOutAt: null, canCharge: true }, select: { id: true }, take: 1 },
        },
        orderBy: { number: 'asc' },
      }),
      this.policy.forProperty(this.db, outlet.propertyId),
    ]);
    return {
      ...(rule
        ? {
            posMenus: {
              ...rule,
              initial: posInitial(rule, outlet.property.branding, id, outlet.type),
            },
          }
        : {}),
      preparationRule: (await routing(this.db, outlet.propertyId, id)).rule,
      pricingRevision: outlet.property.serviceChargeRevision,
      canWaive: canWaive(actor, outlet.propertyId, id),
      pricing: this.pricing.policyFrom(outlet.property, id),
      roomPricing: this.pricing.policyFrom(outlet.property, id, true),
      items: menu.items.filter(
        (item) =>
          (!rule || rule.order.includes(item.menuSection)) &&
          (item.available || (showStock === '1' && item.stockLimit === 0)) &&
          item.currency === outlet.property.baseCurrency,
      ),
      checkoutMethods: outlet.property.checkoutMethods,
      paused: menu.paused,
      rooms: rooms.map(({ stays, ...room }) => ({
        ...room,
        roomChargeAvailable:
          !menu.paused &&
          outlet.property.checkoutMethods.includes('room_charge') &&
          allowed.roomCharge &&
          stays.length > 0,
      })),
      cardAvailable:
        !menu.paused && outlet.property.checkoutMethods.includes('card') && allowed.card,
      bankTransferAvailable:
        !menu.paused &&
        outlet.property.checkoutMethods.includes('card') &&
        allowed.card &&
        allowed.provider !== 'stripe',
      tables,
      duplicateMinutes: await repeatWindow(this.db, outlet.propertyId),
      currency: outlet.property.baseCurrency,
    };
  }
  @Public()
  @Get('payment-return')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  paymentReturn() {
    return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Return to your order</title><main><h1>Return to your order</h1><p>You can close this tab. The staff member taking your order can check its payment status.</p></main></html>';
  }

  @Get('outlets/:outletId/charge-report')
  @Roles('group_admin', 'property_admin', 'manager', 'accountant')
  @Header('Cache-Control', 'no-store')
  reportCharges(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @Query(new ZodValidationPipe(chargeQuery)) q: z.infer<typeof chargeQuery>,
  ) {
    return chargeReport(this.db, actor, outlet, q);
  }
  @Get('outlets/:outletId/changes')
  @Roles(...changeRoles)
  @Header('Cache-Control', 'no-store')
  tickets(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @Query('order', new ZodValidationPipe(z.string().uuid().optional())) order?: string,
  ) {
    return changeQueue(this.db, actor, outlet, order);
  }
  @Post('outlets/:outletId/changes/interval')
  @Roles('group_admin', 'property_admin', 'manager')
  setIntervalMinutes(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @Body(new ZodValidationPipe(z.object({ minutes: z.number().int().min(2).max(120) })))
    input: { minutes: number },
  ) {
    return interval(this.db, actor, outlet, input.minutes);
  }
  @Post('outlets/:outletId/changes/:id')
  @Roles(...changeRoles)
  async changeAction(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(
      new ZodValidationPipe(
        z.object({
          action: z.enum(['ack', 'original', 'copy', 'submitted', 'uncertain']),
          attempt: z.string().uuid(),
        }),
      ),
    )
    input: { action: 'ack' | 'original' | 'copy' | 'submitted' | 'uncertain'; attempt: string },
    @Res() reply: FastifyReply,
  ) {
    const result = await act(this.db, actor, outlet, id, input.action, input.attempt);
    if (!result) return reply.send({ ok: true });
    return reply
      .type('application/pdf')
      .header('Cache-Control', 'no-store')
      .header('X-Order-Paper', result.paper)
      .send(Buffer.from(result.bytes));
  }
  @Get('outlets/:outletId/revisions')
  @Roles('manager', 'group_admin', 'property_admin', 'accountant', 'kitchen', 'bar')
  @Header('Cache-Control', 'private, no-store')
  async changes(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @Query(
      new ZodValidationPipe(
        z.object({
          page: z.coerce.number().int().min(1).max(10000),
          ref: z.string().trim().max(100).optional(),
        }),
      ),
    )
    query: { page: number; ref?: string },
  ) {
    const { result, next } = await revisions(
      this.db,
      actor,
      outlet,
      query.page,
      undefined,
      query.ref,
    );
    return { rows: result, next };
  }
  @Get('outlets/:outletId/revisions/:job/:kind')
  @Roles('manager', 'group_admin', 'property_admin', 'kitchen', 'bar')
  async amendmentTicket(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @Param('job', ParseUUIDPipe) job: string,
    @Param('kind', new ZodValidationPipe(z.enum(['kot', 'bot']))) kind: 'kot' | 'bot',
    @Res() reply: FastifyReply,
  ) {
    const pdf = await revisionTicket(this.db, actor, outlet, job, kind);
    return reply
      .type('application/pdf')
      .header('Cache-Control', 'private, no-store')
      .send(Buffer.from(pdf));
  }
  @Get('outlets/:outletId/unpaid/:reference')
  @Header('Cache-Control', 'private, no-store')
  async editable(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('reference') reference: string,
  ) {
    const order = await editableOrder(this.db, actor, outletId, reference);
    return { ...editView(order), canAdd: takesOrders(actor, order.propertyId, order.outletId) };
  }

  @Post('outlets/:outletId/unpaid/:reference')
  @HttpCode(200)
  async changeUnpaid(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('reference') reference: string,
    @Body(new ZodValidationPipe(editSchema)) input: Edit,
  ) {
    return this.orders.changeUnpaid(actor, outletId, reference, input);
  }

  @Get('outlets/:outletId/print-policy')
  @ScopedTask('waiter', 'tables.manage', 'orders.take')
  @Roles(...ASSISTED_ORDER_ROLES)
  async printPolicy(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
  ) {
    const o = await this.db.outlet.findFirst({
      where: { id: outletId, ...documentScope(actor, undefined) },
      select: { propertyId: true },
    });
    if (!o) throw new NotFoundException();
    const rows = await profiles(this.db, o.propertyId);
    const rule = printRule(outletRules(rows, outletId), 'sales', 'automatic');
    return { sales: rule ? rule.copies > 0 : automatic(rows).sales };
  }
  @Post('outlets/:outletId/print-result')
  @ScopedTask('waiter', 'tables.manage', 'orders.take')
  @Roles(...ASSISTED_ORDER_ROLES, 'kitchen', 'bar', 'accountant')
  async printResult(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            kind: z.enum(['sales', 'check', 'refund', 'combined', 'receipt', 'kot', 'bot', 'vat']),
            reference: z.string().min(1).max(100),
            submitted: z.boolean(),
            reprint: z.boolean(),
          })
          .strict(),
      ),
    )
    result: {
      kind: 'sales' | 'check' | 'refund' | 'combined' | 'receipt' | 'kot' | 'bot' | 'vat';
      reference: string;
      submitted: boolean;
      reprint: boolean;
    },
  ) {
    // Combined checks use a checkout UUID, not an individual order number.
    // A pre-payment print is only a draft and never constitutes evidence of payment.
    const logCheckout = async (paid: boolean) => {
      if (
        actor.lockedStation ||
        !actor.familyId ||
        !z.string().uuid().safeParse(result.reference).success
      )
        throw new NotFoundException();
      return this.db.$transaction(async (tx) => {
        const site = await tx.outlet.findFirst({
          where: { ...assistedOutletScope(actor, true), id: outletId },
          select: { propertyId: true },
        });
        if (!site) throw new NotFoundException();
        if (paid) {
          const receipt = await mergedReceipt(tx, actor, outletId, result.reference);
          if (receipt.batchId !== result.reference) throw new NotFoundException();
        }
        await tx.auditLog.create({
          data: {
            actorType: 'staff',
            actorId: actor.id,
            propertyId: site.propertyId,
            action: result.submitted ? 'document.submitted' : 'document.unconfirmed',
            targetType: paid ? 'merged_receipt' : 'draft_check',
            targetId: result.reference,
            after: { outletId, reprint: result.reprint },
          },
        });
        return { ok: true };
      });
    };
    if (result.kind === 'receipt') return logCheckout(true);
    const order = await this.db.order.findFirst({
      where: {
        ...(await guestDocumentScope(this.db, actor, outletId, result.reference, result.kind)),
        OR: [{ id: result.reference }, { number: result.reference }],
      },
      select: { propertyId: true, number: true },
    });
    if (!order && result.kind === 'check') return logCheckout(false);
    if (!order) throw new NotFoundException();
    await recordDocument(
      this.db,
      order.propertyId,
      actor.id,
      result.kind,
      order.number,
      result.reprint,
      result.submitted ? 'document.submitted' : 'document.unconfirmed',
    );
    return { ok: true };
  }
  @Get('outlets/:outletId/print/:reference')
  @ScopedTask('waiter', 'tables.manage', 'orders.take')
  @Roles(...ASSISTED_ORDER_ROLES, 'kitchen', 'bar', 'accountant')
  async printOrder(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('reference') reference: string,
    @Res() reply: FastifyReply,
    @Query(
      new ZodValidationPipe(
        z
          .object({
            document: z
              .enum(['sales', 'digital', 'refund', 'check', 'vat', 'reconciliation', 'kot', 'bot'])
              .optional(),
            paper: ReceiptPaperSchema.optional(),
            reprint: z.literal('1').optional(),
            autoKitchen: z.literal('1').optional(),
            print: z.literal('1').optional(),
            output: z.enum(['desktop', 'web', 'mobile']).optional(),
          })
          .strict(),
      ),
    )
    query: {
      autoKitchen?: '1';
      document?: import('./receipt-pdf.js').OrderDocument;
      paper?: import('./receipt-pdf.js').ReceiptPaper;
      reprint?: '1';
      print?: '1';
      output?: 'desktop' | 'web' | 'mobile';
    } = {},
  ) {
    const order = await this.db.order.findFirst({
      where: {
        ...(await guestDocumentScope(this.db, actor, outletId, reference, query.document)),
        OR: [{ id: reference }, { number: reference }],
      },
      select: { id: true, propertyId: true, number: true },
    });
    if (!order) throw new NotFoundException('Order unavailable in this outlet');
    const native = /^HotelQRStaff\//.test(reply.request?.headers?.['user-agent'] ?? '');
    const output = query.output ?? (query.print && !native ? 'desktop' : undefined);
    if (query.autoKitchen) {
      const { kitchenPolicy } = await import('../printer/kitchen-policy.js');
      if (
        actor.lockedStation ||
        output !== 'desktop' ||
        query.document !== 'kot' ||
        !query.print ||
        query.reprint ||
        !(await kitchenPolicy(this.db, outletId))
      )
        throw new ForbiddenException('Automatic kitchen printing is unavailable.');
      const now = new Date(),
        after = new Date(now.getTime() - 600000);
      const fresh = await this.db.order.findFirst({
        where: {
          id: order.id,
          outletId,
          isSynthetic: false,
          status: { in: ['accepted', 'preparing'] },
          printJob: null,
          acceptedAt: { gte: after, lte: now },
          OR: [{ releaseAt: null }, { releaseAt: { lte: now } }],
        },
        select: { id: true },
      });
      if (
        !fresh ||
        (
          await this.db.$queryRaw<
            { id: string }[]
          >`select order_id as id from prep_tickets where order_id=${order.id} limit 1`
        ).length
      )
        throw new ConflictException('Review the current ticket before printing.');
    }
    const pdf = await this.orders.getStaffOrderPrint(
      order.id,
      outletId,
      actor,
      query.document,
      native || output === 'mobile' ? undefined : query.paper,
      !!query.reprint,
      output
        ? async (kind) =>
            (
              await registerOutput(
                this.db,
                actor.id,
                order.propertyId,
                outletId,
                order,
                kind,
                output,
                !!query.reprint,
                actor.lockedStation,
              )
            ).repeat
        : undefined,
    );
    const { kind, reprint: marked } = pdf;
    await recordDocument(this.db, order.propertyId, actor.id, kind, order.number, marked);
    // Two collated checks in ONE spool job. Never multiply other documents or downloaded PDFs.
    const rule =
      query.print && output !== 'desktop'
        ? printRule(
            outletRules(await profiles(this.db, order.propertyId), outletId),
            kind,
            marked ? 'reprint' : 'manual',
          )
        : undefined;
    if (rule?.copies === 0) throw new ForbiddenException('Printing disabled for this outlet.');
    const count =
      rule?.copies ?? jobCopies(kind, !!output, !!query.print, marked, pdf.configuredCopies);
    return reply
      .type('application/pdf')
      .header('X-Order-Reserved', output ? '1' : '0')
      .header('X-Order-Id', order.id)
      .header('X-Order-Timezone', pdf.timeZone)
      .header('X-Order-Paper', pdf.paper)
      .header('X-Order-Copies', String(count))
      .header('X-Order-Copy', marked ? '1' : '0')
      .header('X-Order-Document', kind)
      .header('Content-Disposition', `inline; filename="${pdf.fileName}"`)
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(Buffer.from(await copies(pdf.bytes, count)));
  }
  // The register resolves management and delegated read scopes for the requested hotel.
  @Roles()
  @Get('all/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  all(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query(new ZodValidationPipe(historyQuery)) query: ReturnType<typeof historyQuery.parse>,
  ) {
    return allOrders(this.db, actor, propertyId, query);
  }
  @Get('history/:propertyId')
  @ScopedTask('waiter', 'orders.take', 'orders.history')
  @Header('Cache-Control', 'private, no-store')
  history(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query(new ZodValidationPipe(historyQuery)) query: ReturnType<typeof historyQuery.parse>,
  ) {
    return personalOrders(this.db, actor, propertyId, query);
  }
  @Roles(...CASHIER_ROLES)
  @Get('till/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  till(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query(new ZodValidationPipe(historyQuery)) query: ReturnType<typeof historyQuery.parse>,
  ) {
    return tillOrders(this.db, actor, propertyId, query);
  }

  @Roles()
  @Get('all/:propertyId/:orderId/changes')
  @Header('Cache-Control', 'private, no-store')
  allChanges(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Query('page', new ZodValidationPipe(changeHistoryPage)) page: number,
  ) {
    return assistedOrderChanges(this.db, actor, propertyId, orderId, 'management', page);
  }

  @ScopedTask('waiter', 'orders.take', 'orders.history')
  @Get('history/:propertyId/:orderId/changes')
  @Header('Cache-Control', 'private, no-store')
  myChanges(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Query('page', new ZodValidationPipe(changeHistoryPage)) page: number,
  ) {
    return assistedOrderChanges(this.db, actor, propertyId, orderId, 'mine', page);
  }

  @Roles(...CASHIER_ROLES)
  @Get('till/:propertyId/:orderId/changes')
  @Header('Cache-Control', 'private, no-store')
  tillChanges(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Query('page', new ZodValidationPipe(changeHistoryPage)) page: number,
  ) {
    return assistedOrderChanges(this.db, actor, propertyId, orderId, 'till', page);
  }

  @Get('stock-worksheet/:propertyId')
  @ScopedTask('waiter', 'orders.take', 'orders.history')
  @Roles(...ASSISTED_ORDER_ROLES)
  @Header('Cache-Control', 'private, no-store')
  async stockSheet(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query(new ZodValidationPipe(z.strictObject({ outletId: z.uuid().optional() })))
    query: { outletId?: string },
  ) {
    const { stockWorksheet } = await import('./stock-worksheet.js');
    return stockWorksheet(this.db, actor, propertyId, query.outletId);
  }
  @Get('stats/:propertyId')
  @ScopedTask('waiter', 'orders.take', 'orders.history')
  @Roles(...ASSISTED_ORDER_ROLES, 'kitchen', 'bar', 'runner')
  @Header('Cache-Control', 'private, no-store')
  stats(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query(new ZodValidationPipe(statsQuery)) query: ReturnType<typeof statsQuery.parse>,
  ) {
    return personalStats(this.db, actor, propertyId, query);
  }
  @Get('pending-cards')
  @ScopedTask('waiter', 'orders.take')
  @Header('Cache-Control', 'private, no-store')
  async pendingCards(@CurrentUser() actor: StaffUserData) {
    const records = await this.db.order.findMany({
      where: {
        outlet: assistedOutletScope(actor),
        paymentMethod: 'card',
        status: 'cart_pending',
        events: { some: { revision: 1, actorType: 'staff', actorId: actor.id, fromStatus: null } },
      },
      select: {
        id: true,
        number: true,
        outletId: true,
        totalMinor: true,
        currency: true,
        paymentMethod: true,
        status: true,
        room: { select: { number: true } },
        table: { select: { label: true } },
        outlet: { select: { nameI18n: true } },
      },
      orderBy: { placedAt: 'desc' },
      take: 50,
    });
    return records.map(({ room, table, outlet, ...order }) => ({
      ...order,
      placedBy: actor.name,
      destination:
        String((outlet.nameI18n as Record<string, string>)?.en ?? 'Outlet') +
        ' · ' +
        (room ? 'Room ' + room.number : table ? 'Table ' + table.label : 'Pickup'),
    }));
  }

  private async staffOrder(actor: StaffUserData, id: string) {
    const order = await this.db.order.findFirst({
      where: {
        id,
        outlet: assistedOutletScope(actor),
        ...creditedOrders(actor.id),
      },
      select: {
        id: true,
        status: true,
        paymentMethod: true,
        propertyId: true,
        guestSessionId: true,
        pmsPostings: { where: { status: 'posted' }, select: { id: true }, take: 1 },
        payments: { orderBy: { createdAt: 'desc' }, select: { status: true }, take: 1 },
      },
    });
    if (!order) throw new NotFoundException('Assisted order unavailable');
    return order;
  }
  @Get(':orderId/payment-status')
  @ScopedTask('waiter', 'orders.take')
  @Header('Cache-Control', 'private, no-store')
  async status(@CurrentUser() actor: StaffUserData, @Param('orderId', ParseUUIDPipe) id: string) {
    const order = await this.staffOrder(actor, id);
    return {
      status: order.status,
      paymentStatus: order.payments[0]?.status ?? null,
      folioPosted: order.pmsPostings.length > 0,
    };
  }
  @Post(':orderId/card-checkout')
  @ScopedTask('waiter', 'orders.take')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async checkout(
    @CurrentUser() actor: StaffUserData,
    @Param('orderId', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(AssistedCardInputSchema)) input: { email: string },
  ) {
    const order = await this.staffOrder(actor, id);
    if (order.paymentMethod !== 'card' || order.status !== 'cart_pending' || !order.guestSessionId)
      throw new ConflictException('This order is not awaiting a card payment');
    if (!(await this.policy.forProperty(this.db, order.propertyId)).card)
      throw new ConflictException('Card payments are unavailable at this outlet');
    const intent = await this.payments.assistedCheckout(id, order.guestSessionId, input.email);
    if (new URL(intent.checkoutUrl).protocol !== 'https:')
      throw new ConflictException('The payment provider returned an invalid checkout link');
    return { checkoutUrl: intent.checkoutUrl };
  }
  @Get('related/:orderId')
  async relatedOrders(@CurrentUser() actor: StaffUserData, @Param('orderId') id: string) {
    const source = await this.db.order.findFirst({
      where: { id, isSynthetic: false, retiredBatchId: null, outlet: assistedOutletScope(actor) },
      select: repeatSelection,
    });
    if (!source) return [];
    return related(this.db, source);
  }
  @Post('review')
  @ScopedTask('waiter', 'orders.take')
  @HttpCode(200)
  review(
    @CurrentUser() actor: StaffUserData,
    @Body(
      new ZodValidationPipe(
        AssistedDraftSchema.extend({ pricingRevision: z.number().int().nonnegative().optional() }),
      ),
    )
    body: AssistedDraft,
  ) {
    return this.orders.assistedOrder(actor, body);
  }
  @Post()
  @ScopedTask('waiter', 'orders.take')
  place(
    @CurrentUser() actor: StaffUserData,
    @Body(
      new ZodValidationPipe(
        AssistedPlacementSchema.extend({
          repeatCheck: z
            .string()
            .regex(/^[0-9a-f]{64}$/)
            .optional(),
          pricingRevision: z.number().int().nonnegative().optional(),
        }),
      ),
    )
    body: AssistedPlacement,
  ) {
    return this.orders.assistedOrder(actor, body);
  }
}
export { requestSchema as assistedServiceSchema };
