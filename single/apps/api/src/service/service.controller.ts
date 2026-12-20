import {
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Query,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { CreateServiceRequestSchema } from '@hotelqr/contracts';
import type { CreateServiceRequest } from '@hotelqr/contracts';
import { CartService } from '../cart/cart.service.js';
import { ServiceCallService } from './service.service.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { z } from 'zod';
import { Departments, operators, leads, setting, teamSchema } from './teams.js';
import { CurrentUser, GuestSession } from '../common/decorators/request.decorators.js';
import type { GuestSessionData, StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

@Controller('api/v1/service')
@UseGuards(GuestSessionGuard)
export class ServiceController {
  constructor(
    private readonly serviceCall: ServiceCallService,
    private readonly cart: CartService,
  ) {}

  @Get('requests') tracking(@GuestSession() session: GuestSessionData) {
    return this.serviceCall.tracking(session.id);
  }
  @Get('catalogue')
  catalogue(@GuestSession() session: GuestSessionData) {
    return this.serviceCall.catalogue(session.propertyId, session.outletId);
  }

  @Post('cart')
  async addPaidService(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(CreateServiceRequestSchema)) body: CreateServiceRequest,
  ) {
    this.serviceCall.validateTime(body);
    const offers = await this.catalogue(session);
    const offer = offers.find((row) => row.type === body.type);
    if (!offer?.available || !offer.outletMenuItemId || offer.priceMinor <= 0)
      throw new ConflictException(
        'Service availability or pricing changed. Reopen Hotel services.',
      );
    const notes = [body.details, body.requestedFor && 'Preferred time (UTC): ' + body.requestedFor]
      .filter(Boolean)
      .join(' · ');
    if (notes.length > 500)
      throw new ConflictException('Shorten the service details before adding to your order.');
    return this.cart.addItem(session.id, session.outletId, {
      outletMenuItemId: offer.outletMenuItemId,
      quantity: body.type === 'towels' ? body.quantity! : 1,
      notes: notes || null,
      selectedModifiers: [],
      allergenAcknowledgements: [],
    });
  }

  @Post('call')
  callWaiter(@GuestSession() session: GuestSessionData) {
    return this.serviceCall.create(session.id, 'waiter');
  }

  @Post('bill-request')
  requestBill(@GuestSession() session: GuestSessionData) {
    return this.serviceCall.create(session.id, 'bill');
  }

  @Post('requests')
  request(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(CreateServiceRequestSchema)) body: CreateServiceRequest,
  ) {
    return this.serviceCall.create(session.id, body);
  }
}

@Controller('api/v1/staff/service-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StaffServiceRequestController {
  constructor(
    private readonly serviceCall: ServiceCallService,
    private teams: Departments,
  ) {}
  @Get()
  @Roles(...operators)
  async list(
    @Query('outletId', ParseUUIDPipe) oid: string,
    @Query('status') status: string | undefined,
    @CurrentUser() u: StaffUserData,
  ) {
    const c = await this.teams.context(oid, u);
    const rows = await this.serviceCall.list(oid, status);
    const tasks = await this.teams.tasks(c, status === 'completed' ? 365 : 0);
    const byId = new Map(tasks.map((x) => [x.id, x]));
    return rows.filter((r) => byId.has(r.id)).map((r) => ({ ...r, ...byId.get(r.id) }));
  }
  @Get('summary')
  @Roles(...operators)
  async summary(@Query('outletId', ParseUUIDPipe) oid: string, @CurrentUser() u: StaffUserData) {
    const c = await this.teams.context(oid, u);
    return (await this.serviceCall.summary(oid)).filter((r) =>
      c.list.some((t) => t.team === r.department.toLowerCase()),
    );
  }
  @Post(':id/claim')
  @Roles(...operators)
  async claim(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: StaffUserData) {
    await this.teams.access(id, u);
    return this.serviceCall.claim(id, u.id);
  }
  @Post(':id/complete')
  @Roles(...operators)
  async complete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: StaffUserData,
    @Body('note', new ZodValidationPipe(z.string().trim().max(300).optional())) note?: string,
  ) {
    await this.teams.access(id, u);
    return this.serviceCall.complete(id, u.id, note);
  }
}
const product = z
  .object({
    type: z.enum(['maintenance', 'laundry']),
    name: z.string().trim().min(2).max(70),
    price: z.number().int().min(0).max(100000000),
    sku: z
      .string()
      .trim()
      .regex(/^[A-Z0-9-]{3,45}$/),
  })
  .strict();
const feedback = z
  .object({
    team: teamSchema,
    action: z.enum(['submitted', 'unconfirmed', 'cancelled', 'failed', 'confirmed', 'missing']),
    job: z.string().uuid(),
  })
  .strict();
const assignment = z
  .object({
    id: z.string().uuid(),
    staff: z.string().uuid().nullable(),
    previous: z.string().uuid().nullable(),
  })
  .strict();
const documentInput = z
  .object({
    team: teamSchema,
    id: z.string().uuid().optional(),
    auto: z.boolean().default(false),
    days: z.number().int().min(0).max(90).default(0),
  })
  .strict();
@Controller('api/v1/staff/outlets/:outletId/departments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DepartmentController {
  constructor(private teams: Departments) {}
  @Get()
  @Roles(...operators)
  async read(@Param('outletId', ParseUUIDPipe) oid: string, @CurrentUser() u: StaffUserData) {
    const c = await this.teams.context(oid, u);
    return {
      lead: c.lead,
      teams: c.list.map((t) => ({ ...t, members: c.lead ? t.members : [] })),
      crew: c.lead ? await this.teams.crew(c) : [],
    };
  }
  @Post('catalogue')
  @Roles('property_admin', 'group_admin')
  async create(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Body(new ZodValidationPipe(product)) v: z.infer<typeof product>,
  ) {
    return this.teams.addProduct(await this.teams.context(oid, u), v.type, v.name, v.price, v.sku);
  }
  @Post('result')
  @Roles(...operators)
  async result(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Body(new ZodValidationPipe(feedback)) v: z.infer<typeof feedback>,
  ) {
    return this.teams.outcome(await this.teams.context(oid, u), v.team, v.action, v.job);
  }
  @Post('settings')
  @Roles(...leads)
  async edit(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Body(new ZodValidationPipe(setting)) body: z.infer<typeof setting>,
  ) {
    return this.teams.setup(await this.teams.context(oid, u), body);
  }
  @Post('assign')
  @Roles(...leads)
  async assign(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Body(new ZodValidationPipe(assignment)) body: z.infer<typeof assignment>,
  ) {
    return this.teams.assign(await this.teams.context(oid, u), body.id, body.staff, body.previous);
  }
  @Get('report')
  @Roles(...leads)
  async report(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Query('days', new ZodValidationPipe(z.coerce.number().int().min(1).max(90))) days: number,
  ) {
    return this.teams.report(await this.teams.context(oid, u), days);
  }
  @Post('print')
  @Roles(...operators)
  async print(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Body(new ZodValidationPipe(documentInput)) body: z.infer<typeof documentInput>,
  ) {
    const c = await this.teams.context(oid, u);
    return this.teams.document(c, body.team, body.id, body.auto, body.days);
  }
}
