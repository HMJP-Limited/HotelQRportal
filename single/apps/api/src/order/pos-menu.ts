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
  UseGuards,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { resolveGuestPresentation } from '@hotelqr/contracts';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

const section = z.enum(['food', 'drinks', 'services']);
export const menuRule = z
  .object({
    order: z.array(section).min(1).max(3),
    first: z.enum(['auto', 'food', 'drinks', 'services']),
    hideEmpty: z.boolean(),
  })
  .strict()
  .refine(
    (v) =>
      new Set(v.order).size === v.order.length && (v.first === 'auto' || v.order.includes(v.first)),
    'Choose distinct menus and an enabled starting menu',
  );
const overrides = z
  .object({ hotel: menuRule.optional(), outlets: z.record(z.string().uuid(), menuRule) })
  .strict();
const config = z
  .object({
    hotel: menuRule,
    outlets: z.record(z.string().uuid(), menuRule),
    channels: z
      .object({
        windows: overrides.optional(),
        android: overrides.optional(),
        web: overrides.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
const writeSchema = z.object({ revision: z.number().int().nonnegative(), policy: config }).strict();
async function read(db: Prisma.TransactionClient, p: string): Promise<z.infer<typeof writeSchema>> {
  const [current] = await db.$queryRaw<
    { revision: number; policy: unknown }[]
  >`SELECT revision, policy FROM pos_menu_settings WHERE "propertyId"=${p}`;
  return current
    ? writeSchema.parse(current)
    : {
        revision: 0,
        policy: {
          hotel: { order: ['food', 'drinks', 'services'], first: 'auto', hideEmpty: true },
          outlets: {},
        },
      };
}
export function resolveMenus(
  policy: z.infer<typeof config>,
  id: string,
  channel: 'windows' | 'android' | 'web',
) {
  const specific = policy.channels?.[channel];
  return specific?.outlets[id] ?? specific?.hotel ?? policy.outlets[id] ?? policy.hotel;
}
export async function posRule(
  db: Prisma.TransactionClient,
  p: string,
  id: string,
  actor: StaffUserData,
) {
  const { policy } = await read(db, p);
  return resolveMenus(policy, id, await staffChannel(db, actor));
}
export function posInitial(
  rule: z.infer<typeof menuRule>,
  branding: unknown,
  id: string,
  type: string,
) {
  const guest = resolveGuestPresentation(
    (branding as { guestExperience?: unknown } | null)?.guestExperience,
    id,
  ).defaultMenu;
  const preferred = rule.first === 'auto' ? guest : rule.first;
  return preferred === 'auto'
    ? ['pool_bar', 'lobby_bar'].includes(type)
      ? 'drinks'
      : 'food'
    : preferred;
}
@Controller('api/v1/superadmin/pos-menus/:propertyId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class PosMenusController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  private async check(actor: StaffUserData, p: string) {
    const roles = actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (!roles.length || !(await resolveStaffTenantScope(this.db, roles)).propertyIds.has(p))
      throw new ForbiddenException();
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  async get(@CurrentUser() actor: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    await this.check(actor, p);
    return read(this.db, p);
  }
  @Post()
  async save(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') step: string,
    @Body(new ZodValidationPipe(writeSchema)) body: z.infer<typeof writeSchema>,
  ) {
    await this.check(actor, p);
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to change POS menus.' },
      });
    return this.db.$transaction(async (tx) => {
      const ids = [
        ...new Set(
          [body.policy, ...Object.values(body.policy.channels ?? {})].flatMap((group) =>
            Object.keys(group?.outlets ?? {}),
          ),
        ),
      ];
      if (
        ids.length &&
        (await tx.outlet.count({ where: { id: { in: ids }, propertyId: p } })) !== ids.length
      )
        throw new BadRequestException('Invalid outlet');
      const before = await read(tx, p);
      const policy = JSON.stringify(body.policy);
      if (
        before.revision !== body.revision ||
        !(await tx.$executeRaw`INSERT INTO pos_menu_settings ("propertyId",revision,policy) VALUES (${p},1,${policy}::jsonb) ON CONFLICT ("propertyId") DO UPDATE SET policy=EXCLUDED.policy,revision=pos_menu_settings.revision+1 WHERE pos_menu_settings.revision=${body.revision}`)
      )
        throw new ConflictException('Menu settings changed. Reload and try again.');
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          propertyId: p,
          actorType: 'staff',
          action: 'pos.menus.updated',
          targetId: p,
          targetType: 'property',
          before: before.policy,
          after: body.policy,
        },
      });
      return { revision: body.revision + 1, policy: body.policy };
    });
  }
}

// Use the authenticated session to enforce the outlet policy even for a
// restored draft. Never trust a channel supplied by a client.
export async function staffChannel(db: Prisma.TransactionClient, actor: StaffUserData) {
  if (!actor.familyId) return 'web';
  const session = await db.staffRefreshSession.findUnique({
    where: { id: actor.familyId },
    select: { mobilePlatform: true, mobileDeviceId: true },
  });
  return session?.mobileDeviceId &&
    (session.mobilePlatform === 'windows' || session.mobilePlatform === 'android')
    ? session.mobilePlatform
    : 'web';
}
export { writeSchema as posMenuSchema };
