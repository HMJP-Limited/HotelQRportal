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
  @Post('received')
  acknowledge(@GuestSession() session: GuestSessionData, @Body('id', ParseUUIDPipe) id: string) {
    return this.serviceCall.acknowledge(session.id, id);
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
    const c = await this.teams.access(id, u);
    return this.serviceCall.claim(
      id,
      u.id,
      c.list.map((t) => t.team),
    );
  }
  @Post(':id/complete')
  @Roles(...operators)
  async complete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: StaffUserData,
    @Body('note', new ZodValidationPipe(z.string().trim().max(300).optional())) note?: string,
    @Body(
      'photo',
      new ZodValidationPipe(
        z
          .string()
          .regex(/^[A-Za-z0-9+/]+=*$/)
          .max(850000)
          .optional(),
      ),
    )
    photo?: string,
  ) {
    await this.teams.access(id, u);
    return this.serviceCall.complete(id, u.id, note, photo);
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
    request: z.string().uuid().optional(),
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
    preview: z.boolean().default(false),
    jobs: z.array(z.string().uuid()).min(1).max(3).optional(),
    station: z.string().trim().min(1).max(80).optional(),
    page: z.number().int().min(1).max(10000).default(1),
    days: z.number().int().min(0).max(365).default(0),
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
      teams: c.list.map((t) => ({
        ...t,
        exclusive: c.lead ? t.exclusive : [],
        members: c.lead ? t.members : [],
      })),
      crew: c.lead ? await this.teams.crew(c) : [],
    };
  }
  @Post('pulse')
  @Roles(...operators)
  async pulse(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            team: teamSchema,
            station: z.string().trim().min(1).max(80),
            state: z.enum(['ready', 'calibrate', 'inspect', 'paused', 'paper']),
          })
          .strict(),
      ),
    )
    v: { team: string; station: string; state: string },
  ) {
    return this.teams.pulse(await this.teams.context(oid, u), v);
  }
  @Get('dashboard')
  @Roles(...leads)
  async dashboard(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Query('days', new ZodValidationPipe(z.coerce.number().int().min(1).max(365).default(7)))
    days: number,
  ) {
    return this.teams.dashboard(await this.teams.context(oid, u), days);
  }
  @Get('history/:request')
  @Roles(...operators)
  async history(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Param('request', ParseUUIDPipe) id: string,
  ) {
    return this.teams.history(await this.teams.context(oid, u), id);
  }
  @Post('decision')
  @Roles(...leads)
  async decision(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            id: z.string().uuid(),
            action: z.enum(['approve', 'return', 'route']),
            team: teamSchema.optional(),
          })
          .strict(),
      ),
    )
    v: { id: string; action: string; team?: string },
  ) {
    return this.teams.decision(
      await this.teams.context(oid, u),
      v.id,
      v.action,
      v.action === 'route' ? v.team : undefined,
    );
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
  @Get('jobs')
  @Roles(...operators)
  async jobs(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Query('page', new ZodValidationPipe(z.coerce.number().int().min(1).max(10000).default(1)))
    page: number,
  ) {
    return this.teams.jobs(await this.teams.context(oid, u), page);
  }
  @Get('ledger')
  @Roles(...leads)
  async ledger(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Query('days', new ZodValidationPipe(z.coerce.number().int().min(1).max(365).default(7)))
    days: number,
    @Query('page', new ZodValidationPipe(z.coerce.number().int().min(1).max(10000).default(1)))
    page: number,
  ) {
    return this.teams.ledger(await this.teams.context(oid, u), days, page);
  }
  @Post('opened')
  @Roles(...operators)
  async opened(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Body('request', ParseUUIDPipe) id: string,
  ) {
    return this.teams.opened(await this.teams.context(oid, u), id);
  }
  @Post('result')
  @Roles(...operators)
  async result(
    @Param('outletId', ParseUUIDPipe) oid: string,
    @CurrentUser() u: StaffUserData,
    @Body(new ZodValidationPipe(feedback)) v: z.infer<typeof feedback>,
  ) {
    return this.teams.outcome(await this.teams.context(oid, u), v.team, v.action, v.job, v.request);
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
    @Query('days', new ZodValidationPipe(z.coerce.number().int().min(1).max(365))) days: number,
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
    return this.teams.document(
      c,
      body.team,
      body.id,
      body.auto,
      body.days,
      body.jobs,
      body.station,
      body.page,
      body.preview,
    );
  }
}
export { assignment as serviceAssignmentSchema };
