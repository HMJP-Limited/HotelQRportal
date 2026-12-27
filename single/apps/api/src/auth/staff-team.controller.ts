import { AllowTask } from '../staff/tasks.js';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CreateStaffInvitationSchema, UpdateStaffStatusSchema } from '@hotelqr/contracts';
import { PrismaClient, Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  CurrentUser,
  type StaffUserData as Actor,
} from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { AuthService } from './auth.service.js';
import { StaffManagementService, applyStaffStatus } from './staff-management.service.js';
import { criteria, selectSales } from '../manager/sales-retirement.js';
import { teamScope } from './team-scope.js';
import { permits, reportingRoles } from '../manager/oversight-access.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';

const invite = CreateStaffInvitationSchema.omit({
  propertyId: true,
  expiresInHours: true,
}).strict();
const profile = invite.omit({ email: true, role: true, outletId: true });
const revision = z.object({
  updatedAt: z.iso.datetime(),
  reason: UpdateStaffStatusSchema.shape.reason,
});
const change = z.discriminatedUnion('action', [
  revision
    .extend({
      action: z.literal('convert'),
      toTest: z.boolean(),
      reviewed: z.literal(true),
      reason: z.string().trim().min(8).max(500),
    })
    .strict(),
  revision.extend({ action: z.literal('profile'), profile }).strict(),
  revision
    .extend({ action: z.literal('status'), status: UpdateStaffStatusSchema.shape.status })
    .strict(),
  revision
    .extend({
      action: z.literal('assignment'),
      assignment: z.uuid(),
      role: z.string(),
      outletId: z.uuid().nullable(),
    })
    .strict(),
]);
const summary = {
  id: true,
  name: true,
  employeeNumber: true,
  department: true,
  jobTitle: true,
  employmentType: true,
  status: true,
  updatedAt: true,
} as const;
const assignment = { id: true, role: true, outletId: true } as const;
@Controller('api/v1/staff/oversight/:propertyId/team')
@UseGuards(JwtAuthGuard)
export class StaffTeamController {
  constructor(
    private db: PrismaClient,
    private staff: StaffManagementService,
    private auth: AuthService,
    private phones: PhoneEncryptionService,
  ) {}
  private async scope(db: Prisma.TransactionClient, a: Actor, p: string, testing = false) {
    if (a.lockedStation || !a.roles.some((r) => r.propertyId === p)) throw new ForbiddenException();
    const { roles, config } = await reportingRoles(db, a, p);
    const scope = teamScope(roles, p, testing, a.grants);
    // Never combine a narrow export grant with a broader directory scope.
    const exporter = (outlet?: string) =>
      roles.some(
        (r) =>
          (!r.outletId || r.outletId === outlet) &&
          (permits(r.role, config, 'export') ||
            (r.role === 'property_admin' && config.profile === 'default')) &&
          ['manager', 'director', 'accountant', 'group_admin', 'property_admin'].includes(r.role),
      ) ||
      !!a.grants?.some(
        (g) =>
          g.propertyId === p &&
          (!g.outletId || g.outletId === outlet) &&
          g.tasks.includes('team.export'),
      );
    const canExport = scope.full
      ? exporter()
      : scope.outlets.length > 0 && scope.outlets.every((o) => exporter(o));
    const history =
      canExport &&
      roles.some(
        (r) =>
          !r.outletId && ['director', 'group_admin', 'property_admin', 'manager'].includes(r.role),
      );
    return { ...scope, canExport, history };
  }
  private verify(a: Actor, token?: string) {
    if (!this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify this staff change.' },
      });
  }
  @Get()
  @AllowTask('team.read', 'team.export')
  @Header('Cache-Control', 'private, no-store')
  async list(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query('testing') testing?: string,
  ) {
    const scope = await this.scope(this.db, a, p, testing === 'true');
    const property = { propertyId: p };
    const now = new Date();
    const [hotel, outlets, staff, writable, departments, titles] = await Promise.all([
      this.db.property.findUniqueOrThrow({
        where: { id: p },
        select: { timeZone: true, name: true },
      }),
      this.db.outlet.findMany({
        where: { ...property, ...(!scope.full && { id: { in: scope.outlets } }) },
        select: { id: true, nameI18n: true },
      }),
      this.db.user.findMany({
        where: scope.visibleUser,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: {
          ...summary,
          email: true,
          staffPhoneEnc: true,
          createdAt: true,
          invitedAt: true,
          activatedAt: true,
          lastAuthenticatedAt: true,
          suspendedAt: true,
          deactivatedAt: true,
          roleAssignments: { where: scope.visible, select: assignment },
          staffShifts: {
            where: {
              ...property,
              ...(!scope.full && { OR: [{ outletId: null }, { outletId: { in: scope.outlets } }] }),
              status: { not: 'cancelled' },
              endsAt: { gt: now },
            },
            orderBy: { startsAt: 'asc' },
            take: 1,
            select: {
              startsAt: true,
              endsAt: true,
              outletId: true,
              origin: true,
              extensions: {
                where: { status: 'pending', propertyId: p },
                select: { requestedEnd: true },
                take: 1,
              },
            },
          },
        },
      }),
      scope.readOnly ? [] : this.db.user.findMany({ where: scope.writable, select: { id: true } }),
      scope.readOnly
        ? []
        : this.db.staffDepartment.findMany({
            where: property,
            select: { name: true },
            orderBy: { name: 'asc' },
          }),
      scope.readOnly
        ? []
        : this.db.staffJobTitle.findMany({
            where: property,
            select: { name: true },
            orderBy: { name: 'asc' },
          }),
    ]);
    const edit = new Set(writable.map((r) => r.id));
    return {
      hotel,
      readOnly: scope.readOnly,
      canExport: scope.canExport,
      canHistory: scope.history,
      canTest: scope.owner,
      testing: testing === 'true',
      full: scope.full,
      manageFull: scope.manageFull,
      managedOutlets: scope.managedOutlets,
      roles: scope.assignable,
      departments: departments.map((r) => r.name),
      titles: titles.map((r) => r.name),
      outlets: outlets.map((o) => ({ id: o.id, name: (o.nameI18n as { en?: string }).en || o.id })),
      staff: staff.map(({ staffShifts, staffPhoneEnc, ...u }) => {
        const shift = staffShifts[0];
        const contact = scope.canViewContact(u.roleAssignments);
        return {
          ...u,
          contact,
          email: contact ? u.email : null,
          lastAuthenticatedAt: contact ? u.lastAuthenticatedAt : null,
          phone: contact && staffPhoneEnc ? this.phones.decrypt(staffPhoneEnc) : null,
          editable: edit.has(u.id) && u.id !== a.id,
          shift: shift ?? null,
          inShift: u.status === 'active' && !!shift && shift.startsAt <= now,
        };
      }),
    };
  }
  @Get('reports/:kind')
  @AllowTask('team.read', 'team.export')
  @Header('Cache-Control', 'private, no-store')
  async report(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('kind') kind: string,
    @Query('employee') employee?: string,
    @Query('testing') testing?: string,
  ) {
    if (
      !['directory', 'biodata', 'shifts', 'full'].includes(kind) ||
      (kind !== 'directory' && !z.uuid().safeParse(employee).success)
    )
      throw new BadRequestException('Choose a staff report.');
    const scope = await this.scope(this.db, a, p, testing === 'true');
    if (!scope.canExport) throw new ForbiddenException('Staff export permission required.');
    const d = await this.list(a, p, testing);
    const target = kind === 'directory' ? null : d.staff.find((x) => x.id === employee);
    if (!d.canExport || (kind !== 'directory' && !target)) throw new ForbiddenException();
    const shifts =
      target && (kind === 'shifts' || kind === 'full')
        ? await this.db.staffShift.findMany({
            where: {
              userId: target.id,
              propertyId: p,
              ...(!scope.full && { OR: [{ outletId: null }, { outletId: { in: scope.outlets } }] }),
            },
            select: {
              startsAt: true,
              endsAt: true,
              role: true,
              outletId: true,
              status: true,
              origin: true,
              section: true,
              floor: true,
            },
            orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
          })
        : [];
    // Authentication sessions belong to an identity, not an outlet. Never return tokens, addresses or family IDs.
    const history = !!(
      target &&
      kind === 'full' &&
      scope.history &&
      d.canHistory &&
      target.contact &&
      (await this.db.user.findFirst({
        where: {
          id: target.id,
          OR: [{ propertyId: null }, { propertyId: p }],
          roleAssignments: { none: { propertyId: { not: p } } },
        },
        select: { id: true },
      }))
    );
    const logins =
      target && history
        ? await this.db.$queryRaw<{ at: Date; platform: string | null; mfa: boolean }[]>`
      SELECT "createdAt" as at, "mobilePlatform" as platform, ("mfaAt" is not null) as mfa
      FROM staff_refresh_sessions WHERE "userId"=${target.id} AND id="familyId" ORDER BY "createdAt" DESC`
        : [];
    await this.db.auditLog.create({
      data: {
        propertyId: p,
        actorId: a.id,
        actorType: 'staff',
        action: 'staff.team.report',
        targetType: 'user',
        targetId: target?.id,
        after: { kind, history, testing: d.testing, shifts: shifts.length, signIns: logins.length },
      },
    });
    return {
      hotel: d.hotel,
      outlets: d.outlets,
      testing: d.testing,
      history,
      shifts,
      logins,
      people: target
        ? [target]
        : d.staff.map(
            ({ id, name, jobTitle, department, employeeNumber, status, roleAssignments }) => ({
              id,
              name,
              jobTitle,
              department,
              employeeNumber,
              status,
              roleAssignments,
            }),
          ),
    };
  }
  @Get('conversions')
  @Header('Cache-Control', 'private, no-store')
  async conversions(@CurrentUser() a: Actor, @Param('propertyId', ParseUUIDPipe) p: string) {
    await this.scope(this.db, a, p, true);
    return this.db.$queryRaw`SELECT l.id,l."createdAt" AS at,l.after->>'name' AS name,
      l."targetId" AS target,l.after->>'isTestAccount'='true' AS "toTest",
      l.reason,COALESCE(l.after->>'operator',u.name) AS actor
      FROM audit_logs l LEFT JOIN users u ON u.id=l."actorId"
      WHERE l."propertyId"=${p} AND l.action='staff.team.convert'
      ORDER BY l."createdAt" DESC,l.id DESC`;
  }

  @Get('test-orders')
  @Header('Cache-Control', 'private, no-store')
  async testOrders(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(criteria)) filters: z.infer<typeof criteria>,
  ) {
    await this.scope(this.db, a, p, true);
    const hotel = await this.db.property.findUniqueOrThrow({
      where: { id: p },
      select: { timeZone: true },
    });
    return selectSales(this.db, p, hotel.timeZone, { ...filters, origin: 'test' });
  }

  @Post('invite')
  async invite(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(invite)) b: z.infer<typeof invite>,
    @Headers('x-step-up-token') token?: string,
    @Query('testing') testing?: string,
  ) {
    (await this.scope(this.db, a, p, testing === 'true')).checkGrant(b.role, b.outletId ?? null);
    this.verify(a, token);
    return this.staff.inviteTeamMember(a, { ...b, propertyId: p }, testing === 'true');
  }
  @Post(':userId/resend-test')
  async resendTest(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('userId', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.strictObject({ email: z.email(), invitedAt: z.iso.datetime() })))
    body: { email: string; invitedAt: string },
    @Headers('x-step-up-token') token?: string,
  ) {
    return this.replaceInvite(a, p, id, body, true, token);
  }
  @Post(':userId/resend')
  async resend(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('userId', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.strictObject({ email: z.email(), invitedAt: z.iso.datetime() })))
    body: { email: string; invitedAt: string },
    @Headers('x-step-up-token') token?: string,
  ) {
    return this.replaceInvite(a, p, id, body, false, token);
  }
  private async replaceInvite(
    a: Actor,
    p: string,
    id: string,
    body: { email: string; invitedAt: string },
    testing: boolean,
    token?: string,
  ) {
    const scope = await this.scope(this.db, a, p, testing);
    if (!scope.owner) throw new ForbiddenException();
    this.verify(a, token);
    const target = await this.db.user.findFirst({
      where: { ...scope.writable, id, status: 'invited' },
      select: {
        credentialTokens: {
          where: { purpose: 'invite' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: { expiresAt: true, revokedAt: true },
        },
      },
    });
    const link = target?.credentialTokens[0];
    if (!link) throw new ForbiddenException();
    return this.staff.replaceInvitation(link.revokedAt ? 'reissue' : 'resend', a, id, {
      ...body,
      propertyId: p,
    });
  }
  @Post(':userId')
  async manage(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('userId', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(change)) b: z.infer<typeof change>,
    @Headers('x-step-up-token') token?: string,
    @Query('testing') testing?: string,
  ) {
    if (a.id === id || (await this.scope(this.db, a, p, testing === 'true')).readOnly)
      throw new ForbiddenException();
    if (b.action === 'convert') {
      await this.scope(this.db, a, p, true);
      if (b.toTest === (testing === 'true'))
        throw new BadRequestException('Choose the other account type.');
    }
    this.verify(a, token);
    return this.db
      .$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(712833013)`;
          const scope = await this.scope(tx, a, p, testing === 'true');
          const current = await tx.user.findFirst({
            where: { ...scope.writable, id },
            select: {
              ...summary,
              activatedAt: true,
              isTestAccount: true,
              email: true,
              roleAssignments: { select: assignment },
            },
          });
          if (!current || scope.readOnly)
            throw new ForbiddenException('This staff record is outside your management access.');
          const { email, activatedAt, ...before } = current;
          if (current.updatedAt.toISOString() !== b.updatedAt)
            throw new ConflictException('Staff details changed. Refresh and review again.');
          if (b.action === 'convert') {
            // Recheck both the live owner grant and the scope of this global identity.
            if (
              !scope.owner ||
              current.isTestAccount === b.toTest ||
              !(await tx.roleAssignment.count({
                where: { userId: a.id, propertyId: p, role: 'group_admin', outletId: null },
              }))
            )
              throw new ForbiddenException();
            const changed = await tx.user.updateMany({
              where: { id, updatedAt: current.updatedAt, isTestAccount: !b.toTest },
              data: { isTestAccount: b.toTest, authVersion: { increment: 1 } },
            });
            if (changed.count !== 1)
              throw new ConflictException('Account changed. Refresh and review again.');
            await tx.staffRefreshSession.updateMany({
              where: { userId: id, revokedAt: null },
              data: { revokedAt: new Date() },
            });
            await tx.staffAuthChallenge.deleteMany({ where: { userId: id } });
          } else if (b.action === 'status') {
            if (
              (current.status === 'invited' && !(testing === 'true' && b.status === 'inactive')) ||
              current.status === b.status ||
              (b.status === 'active' &&
                !activatedAt &&
                current.status === 'inactive' &&
                testing === 'true')
            )
              throw new BadRequestException('Check the current status before continuing.');
            await applyStaffStatus(tx, { id, email, activatedAt }, b.status);
          } else if (b.action === 'profile') {
            await tx.user.update({ where: { id }, data: b.profile });
          } else {
            scope.checkGrant(b.role, b.outletId);
            if (b.role === 'director' || current.roleAssignments.some((r) => r.role === 'director'))
              throw new ForbiddenException();
            if (
              !current.roleAssignments.every((r) => scope.assignable.includes(r.role)) ||
              !current.roleAssignments.some((r) => r.id === b.assignment)
            )
              throw new ForbiddenException();
            if (
              b.outletId &&
              !(await tx.outlet.count({ where: { id: b.outletId, propertyId: p } }))
            )
              throw new ForbiddenException();
            if (current.roleAssignments.some((r) => r.role === b.role && r.outletId === b.outletId))
              throw new BadRequestException('This role is already assigned at that location.');
            await tx.roleAssignment.update({
              where: { id: b.assignment, userId: id, propertyId: p },
              data: {
                role: b.role,
                outletId: b.outletId,
                scope: b.outletId ? 'outlet' : 'property',
              },
            });
            await tx.user.update({ where: { id }, data: { authVersion: { increment: 1 } } });
            await tx.staffRefreshSession.updateMany({
              where: { userId: id, revokedAt: null },
              data: { revokedAt: new Date() },
            });
            await tx.staffAuthChallenge.deleteMany({ where: { userId: id } });
          }
          const after = await tx.user.findUniqueOrThrow({
            where: { id },
            select: { ...summary, isTestAccount: true, roleAssignments: { select: assignment } },
          });
          await tx.auditLog.create({
            data: {
              propertyId: p,
              actorId: a.id,
              actorType: 'staff',
              action: 'staff.team.' + b.action,
              targetType: 'user',
              targetId: id,
              reason: b.reason,
              before: { ...before, updatedAt: b.updatedAt },
              after: {
                ...after,
                ...(b.action === 'convert' && { operator: a.name }),
                updatedAt: after.updatedAt.toISOString(),
              },
            },
          });
          return { id, status: after.status };
        },
        { isolationLevel: 'Serializable' },
      )
      .catch((e) => {
        if (
          e instanceof Prisma.PrismaClientKnownRequestError &&
          ['P2002', 'P2003', 'P2034'].includes(e.code)
        )
          throw new ConflictException(
            'Check the staff number, directory options and assignment. Refresh before retrying.',
          );
        throw e;
      });
  }
}
