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
import { teamScope } from './team-scope.js';
import { reportingRoles } from '../manager/oversight-access.js';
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
    const { roles } = await reportingRoles(db, a, p);
    if (await db.user.count({ where: { id: a.id, isTestAccount: true } }))
      throw new ForbiddenException('Live test accounts cannot manage staff.');
    return teamScope(roles, p, testing);
  }
  private verify(a: Actor, token?: string) {
    if (!this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify this staff change.' },
      });
  }
  @Get()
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
      scope.director ? [] : this.db.user.findMany({ where: scope.writable, select: { id: true } }),
      scope.director
        ? []
        : this.db.staffDepartment.findMany({
            where: property,
            select: { name: true },
            orderBy: { name: 'asc' },
          }),
      scope.director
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
      readOnly: scope.director,
      canTest: scope.owner,
      testing: testing === 'true',
      full: scope.full,
      roles: scope.assignable,
      departments: departments.map((r) => r.name),
      titles: titles.map((r) => r.name),
      outlets: outlets.map((o) => ({ id: o.id, name: (o.nameI18n as { en?: string }).en || o.id })),
      staff: staff.map(({ staffShifts, staffPhoneEnc, ...u }) => {
        const shift = staffShifts[0];
        return {
          ...u,
          phone: staffPhoneEnc ? this.phones.decrypt(staffPhoneEnc) : null,
          editable: edit.has(u.id) && u.id !== a.id,
          shift: shift ?? null,
          inShift: u.status === 'active' && !!shift && shift.startsAt <= now,
        };
      }),
    };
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
    const scope = await this.scope(this.db, a, p, true);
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
    if (a.id === id || (await this.scope(this.db, a, p, testing === 'true')).director)
      throw new ForbiddenException();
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
              email: true,
              roleAssignments: { select: assignment },
            },
          });
          if (!current || scope.director)
            throw new ForbiddenException('This staff record is outside your management access.');
          const { email, activatedAt, ...before } = current;
          if (current.updatedAt.toISOString() !== b.updatedAt)
            throw new ConflictException('Staff details changed. Refresh and review again.');
          if (b.action === 'status') {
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
            select: { ...summary, roleAssignments: { select: assignment } },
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
              after: { ...after, updatedAt: after.updatedAt.toISOString() },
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
