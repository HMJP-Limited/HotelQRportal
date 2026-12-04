import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { StaffManagementService } from '../auth/staff-management.service.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

const kinds = z.enum(['departments', 'jobTitles']);
type Kind = z.infer<typeof kinds>;
const entry = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .transform((n) => n.replace(/\s+/gu, ' ')),
  })
  .strict();

@Controller('api/v1/admin/properties/:propertyId/staff-directory-options')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class StaffDirectoryOptionsController {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly staff: StaffManagementService,
  ) {}

  @Get()
  async list(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    await this.staff.assertPropertyScope(actor, propertyId);
    const query = {
      where: { propertyId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, _count: { select: { users: true } } },
    } as const;
    const [departments, jobTitles] = await Promise.all([
      this.prisma.staffDepartment.findMany(query),
      this.prisma.staffJobTitle.findMany(query),
    ]);
    return { departments, jobTitles };
  }

  @Post(':kind')
  create(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('kind', new ZodValidationPipe(kinds)) kind: Kind,
    @Body(new ZodValidationPipe(entry)) body: { name: string },
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.change(propertyId, actor, kind, undefined, body.name);
  }

  @Patch(':kind/:id')
  rename(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('kind', new ZodValidationPipe(kinds)) kind: Kind,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(entry)) body: { name: string },
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.change(propertyId, actor, kind, id, body.name);
  }

  @Delete(':kind/:id')
  remove(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('kind', new ZodValidationPipe(kinds)) kind: Kind,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.change(propertyId, actor, kind, id);
  }

  private async change(
    propertyId: string,
    actor: StaffUserData,
    kind: Kind,
    id?: string,
    name?: string,
  ) {
    await this.staff.assertPropertyScope(actor, propertyId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const where = { id, propertyId };
        const before = id
          ? kind === 'departments'
            ? await tx.staffDepartment.findFirst({ where })
            : await tx.staffJobTitle.findFirst({ where })
          : undefined;
        if (id && !before) throw new NotFoundException('Directory entry was not found.');
        const action = !id ? 'created' : name ? 'renamed' : 'deleted';
        let saved;
        if (name && !id) {
          const data = { propertyId, name };
          saved =
            kind === 'departments'
              ? await tx.staffDepartment.create({ data })
              : await tx.staffJobTitle.create({ data });
        } else {
          const target = { id: before!.id, propertyId, name: before!.name };
          if (name) {
            saved =
              kind === 'departments'
                ? await tx.staffDepartment.update({ where: target, data: { name } })
                : await tx.staffJobTitle.update({ where: target, data: { name } });
          } else {
            saved =
              kind === 'departments'
                ? await tx.staffDepartment.delete({ where: target })
                : await tx.staffJobTitle.delete({ where: target });
          }
        }
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorType: 'staff',
            propertyId,
            targetType: kind,
            targetId: saved.id,
            action: `staff.directory.${kind}.${action}`,
            before: before ? { name: before.name } : undefined,
            after: name ? { name } : undefined,
          },
        });
        return { id: saved.id, name: saved.name };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002')
          throw new ConflictException('This name already exists in this property.');
        if (error.code === 'P2003')
          throw new ConflictException('Reassign all staff using this entry before deleting it.');
        if (error.code === 'P2025')
          throw new ConflictException('This entry changed. Refresh the directory and try again.');
      }
      throw error;
    }
  }
}
