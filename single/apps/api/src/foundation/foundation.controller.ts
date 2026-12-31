import { auditExport } from '../foundation/export-audit.js';
import { lodgingReport, reportQuery } from './lodging-reports.js';
import { randomUUID } from 'node:crypto';
import { guides } from './guides.js';
import { workforce } from './workforce.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { activation } from './activation.js';
import { closeCommand, dailyReview, reviewRights } from './daily-review.js';
import { financialReview, statementAction } from './statements.js';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { inventoryPlan } from './inventory-onboarding.js';
import { context, permit, input, type Input } from './model.js';
import { rollout, rolloutAccess, rolloutRequest, type RolloutInput } from './rollout.js';
import { lock } from './finance.js';
import { timedRooms, pricedRooms, quotes, quoteQuery } from './availability.js';
import { command, read } from './controls.js';

const intervalQuery = z.strictObject({
  start: z.iso.datetime({ offset: true }),
  end: z.iso.datetime({ offset: true }),
  room: z.string().uuid().optional(),
});
const priceQuery = quoteQuery.extend({ room: z.string().uuid(), plan: z.string().min(1).max(20) });
@Controller('api/v1/staff/hotel-controls')
@UseGuards(JwtAuthGuard)
export class FoundationController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
    private encryption: PhoneEncryptionService,
  ) {}
  @Post(':propertyId/lodging-reports')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  lodging(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(reportQuery)) q: z.infer<typeof reportQuery>,
  ) {
    return auditExport(this.db, actor, p, q.download ? 'lodging.report.export' : null, async () => {
      return this.db.$transaction(async (tx) => lodgingReport(await context(tx, p, actor), q), {
        isolationLevel: 'RepeatableRead',
        timeout: 20000,
      });
    });
  }
  @Get([':propertyId/guides', ':propertyId/guides/:guide'])
  @Header('Cache-Control', 'private, no-store')
  library(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('guide') guide?: string,
    @Query('view') view?: string,
  ) {
    return this.db.$transaction(
      (tx) => guides(tx, p, actor, this.encryption, guide, false, view === 'reader'),
      {
        isolationLevel: 'RepeatableRead',
      },
    );
  }
  @Post(':propertyId/guides/:guide/acknowledge')
  @HttpCode(200)
  acknowledge(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('guide') id: string,
    @Body() body?: { answer?: number },
  ) {
    return this.db.$transaction(async (tx) => {
      await lock(tx, p);
      return guides(tx, p, actor, this.encryption, id, true, false, body?.answer);
    });
  }
  @Get(':propertyId/people')
  @Header('Cache-Control', 'no-store')
  people(@CurrentUser() actor: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.db.$transaction((tx) => workforce(tx, p, actor, this.encryption), {
      isolationLevel: 'RepeatableRead',
      timeout: 15000,
    });
  }
  @Post(':propertyId/people')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  submitPeople(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(
      new ZodValidationPipe(
        input.extend({
          scan: z.string().max(800000).optional(),
          fields: z
            .record(
              z
                .string()
                .trim()
                .regex(/^[A-Za-z ]{1,32}$/),
              z.string().trim().max(12000),
            )
            .refine((d) => Object.keys(d).length <= 45),
        }),
      ),
    )
    body: Input & { scan?: string },
    @Headers('x-step-up-token') step?: string,
  ) {
    if (
      !['Request', 'ApplyLeave', 'ClockIn', 'ClockOut', 'MissedPunch'].includes(body.kind) &&
      !this.auth.verifyStepUp(step, actor.id)
    )
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity before continuing.' },
      });
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        if (body.kind === 'BulkEntry') {
          const kind = body.fields.batchType;
          const switches = await tx.$queryRaw<
            { sealed: string }[]
          >`select sealed from workforce_records where property_id=${p} and kind='ModuleSwitch' and decision='Approved' order by decided desc`;
          if (
            switches
              .map((x) => JSON.parse(this.encryption.decrypt(x.sealed)).fields)
              .find((f) => f.featureName === 'Bulk import')?.activation === 'Paused'
          )
            throw new ForbiddenException();
          if (
            ![
              'Employee',
              'Salary',
              'Adjustment',
              'Duty',
              'Time',
              'Grade',
              'Contract',
              'ParallelLedger',
            ].includes(kind)
          )
            throw new ForbiddenException();
          let raw: unknown;
          try {
            raw = JSON.parse(body.fields.providerLines);
          } catch {
            raw = null;
          }
          const entries = z.array(input.shape.fields).min(1).max(25).safeParse(raw);
          if (!entries.success) throw new BadRequestException('Check batch size and values');
          const seen = new Set<string>();
          for (const [i, fields] of entries.data.entries()) {
            const key =
              kind === 'Employee'
                ? fields.number
                : kind === 'Salary'
                  ? fields.employee + fields.start
                  : fields.reference;
            if (!key || seen.has(key))
              throw new BadRequestException('Duplicate or missing batch identifier');
            seen.add(key);
            await workforce(tx, p, actor, this.encryption, {
              id: i === 0 ? body.id : randomUUID(),
              kind,
              fields,
              reason: 'Batch ' + body.id,
            });
          }
          return { ok: true };
        }
        return workforce(tx, p, actor, this.encryption, body);
      },
      { timeout: 15000 },
    );
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  async properties(@CurrentUser() actor: StaffUserData) {
    if (!actor.familyId || actor.lockedStation) return [];
    const list = await this.db.$queryRaw<
      { id: string; name: string }[]
    >`select distinct p.id,p.name from properties p join role_assignments r on r."propertyId"=p.id left join hotel_duties d on d.assignment=r.id and d.property_id=p.id where p.status='active' and r."userId"=${actor.id} and r."outletId" is null and coalesce(r.scope,'')<>'unassigned' and ((r.role='director' and r.scope='property') or r.role in ('group_admin','property_admin','accountant','front_desk') or d.duty is not null or exists(select from staff_effective_grants g where g.assignment_id=r.id and g.user_id=r."userId" and g.property_id=p.id and g.role=r.role and g.outlet_id is null and exists(select from unnest(g.tasks) t where t like 'repair.%'))) order by p.name`;
    return list.filter((p) => actor.roles.some((r) => r.propertyId === p.id && !r.outletId));
  }
  @Get(':propertyId/rollout/access')
  @Header('Cache-Control', 'no-store')
  access(@CurrentUser() user: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.db.$transaction(async (tx) => {
      const access = await rolloutAccess(tx, p, user);
      return {
        visible: !!access,
        financial: !!access?.financial,
        inventory: !!access,
      };
    });
  }
  @Get(':propertyId/inventory-onboarding')
  @Header('Cache-Control', 'no-store')
  onboarding(@CurrentUser() user: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.db.$transaction(
      async (tx) => {
        const access = await rolloutAccess(tx, p, user);
        if (!access) throw new ForbiddenException();
        const plan = await inventoryPlan(tx, p);
        // Match the existing Stores cost boundary even when a manager can sign off.
        if (!access.accounts) {
          for (const item of plan.products) {
            item.cost = null;
            item.recipeCost = null;
          }
        }
        return { ...plan, ...(await activation(tx, p, plan)) };
      },
      { isolationLevel: 'RepeatableRead', timeout: 20000 },
    );
  }
  @Get(':propertyId/daily/access')
  @Header('Cache-Control', 'no-store')
  accessDaily(@CurrentUser() user: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.db.$transaction(async (tx) => ({ visible: !!(await reviewRights(tx, p, user)) }));
  }
  @Get(':propertyId/daily')
  @Header('Cache-Control', 'no-store')
  getDaily(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query('from') from?: string,
    @Query('through') through?: string,
  ) {
    return this.db.$transaction((tx) => dailyReview(tx, p, user, from, through), {
      isolationLevel: 'RepeatableRead',
      timeout: 25000,
    });
  }
  @Post(':propertyId/daily')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async postDaily(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(closeCommand)) body: z.infer<typeof closeCommand>,
    @Headers('x-step-up-token') proof?: string,
  ) {
    if (!this.auth.verifyStepUp(proof, user.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to continue.' },
      });
    await this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        await dailyReview(tx, p, user, body.from, body.through, body);
      },
      { isolationLevel: 'Serializable', timeout: 25000 },
    );
    return { recorded: true };
  }
  @Get(':propertyId/statements')
  @Header('Cache-Control', 'no-store')
  statements(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query('from') from?: string,
    @Query('through') through?: string,
  ) {
    return this.db.$transaction((tx) => financialReview(tx, p, user, from, through), {
      isolationLevel: 'RepeatableRead',
      timeout: 25000,
    });
  }

  @Post(':propertyId/statements')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async review(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(statementAction)) input: z.infer<typeof statementAction>,
    @Headers('x-step-up-token') proof?: string,
  ) {
    if (!this.auth.verifyStepUp(proof, user.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to continue.' },
      });
    await this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        await financialReview(tx, p, user, input.from, input.through, input);
      },
      { isolationLevel: 'Serializable', timeout: 25000 },
    );
    return { recorded: true };
  }

  @Get(':propertyId/rollout')
  @Header('Cache-Control', 'no-store')
  readiness(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query('through') through?: string,
  ) {
    return this.db.$transaction((tx) => rollout(tx, p, user, through), {
      isolationLevel: 'RepeatableRead',
      timeout: 20000,
    });
  }
  @Post(':propertyId/rollout')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  record(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(rolloutRequest)) input: RolloutInput,
    @Headers('x-step-up-token') proof?: string,
  ) {
    if (!['accounts', 'stock'].includes(input.action) && !this.auth.verifyStepUp(proof, user.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to continue.' },
      });
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        return rollout(tx, p, user, input.through, input);
      },
      { isolationLevel: 'Serializable', timeout: 20000 },
    );
  }
  @Get(':propertyId/availability/interval')
  @Header('Cache-Control', 'no-store')
  interval(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(intervalQuery)) query: z.infer<typeof intervalQuery>,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const c = await context(tx, p, actor);
        permit(c.access.front);
        const start = new Date(query.start),
          end = new Date(query.end);
        if (
          start.getTime() < Date.now() ||
          end <= start ||
          end.getTime() - start.getTime() > 365 * 86400000
        )
          throw new BadRequestException('Choose a future interval up to 365 days.');
        return timedRooms(tx, p, query.room ?? null, start, end, 'interval');
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  @Get(':propertyId/quotation')
  @Header('Cache-Control', 'no-store')
  quotation(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(priceQuery)) q: z.infer<typeof priceQuery>,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const c = await context(tx, p, actor);
        permit(c.access.front);
        const offer = pricedRooms(c, [{ id: q.room, number: '' }], q.start, q.end, q.guests).find(
          (x) => x.plan === q.plan,
        );
        if (!offer) throw new BadRequestException('No matching price for these dates and guests.');
        return offer;
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  @Get(':propertyId/availability')
  @Header('Cache-Control', 'no-store')
  availability(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(quoteQuery)) query: z.infer<typeof quoteQuery>,
  ) {
    return this.db.$transaction(async (tx) => quotes(await context(tx, p, actor), query), {
      isolationLevel: 'RepeatableRead',
    });
  }
  @Get(':propertyId')
  @Header('Cache-Control', 'no-store')
  show(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query('day') day?: string,
  ) {
    if (
      day !== undefined &&
      (!z.iso.date().safeParse(day).success || day < '1900-01-01' || day >= '2200-01-01')
    )
      throw new BadRequestException('Invalid day');
    return this.db.$transaction(async (tx) => read(await context(tx, p, actor), day), {
      isolationLevel: 'RepeatableRead',
      timeout: 15000,
    });
  }
  @Post(':propertyId')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  change(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(input)) body: Input,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (
      [
        'Duty',
        'OpenDrawer',
        'DrawerOut',
        'ReviewOut',
        'CloseDrawer',
        'AcceptDrawer',
        'ResolveDrawer',
        'ClearRepair',
        'VerifyRepair',
        'Retention',
        'Policy',
        'Enforce',
        'Approve',
        'Pilot',
        'RestoreTest',
        'AccessMonth',
      ].includes(body.kind) &&
      !this.auth.verifyStepUp(step, actor.id)
    )
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity before confirming this change.',
        },
      });
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        if (body.kind === 'Arrival') {
          const name = body.fields.guest;
          if (!name || name.length > 120)
            throw new BadRequestException('Enter the registered guest name.');
          body.fields.guest = this.encryption.blindIndex('room-charge-guest-name', name);
        }
        return command(await context(tx, p, actor), body);
      },
      { timeout: 15000 },
    );
  }
}
