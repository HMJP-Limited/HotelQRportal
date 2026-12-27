import { AllowTask } from '../staff/tasks.js';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { FastifyReply } from 'fastify';
import {
  blankGuestCard,
  GuestCardSchema,
  GuestCardPrintQuery,
  SaveGuestCardSchema,
  type GuestCard,
  type GuestCardSettings,
} from '@hotelqr/contracts';
import type { z } from 'zod';
import { Roles } from '../auth/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { guestCardLogo, guestCardPages, exportGuestCard, paperPreview } from './artwork.js';

@Controller('api/v1/admin/properties/:id/guest-information')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin', 'property_admin')
export class GuestInformationController {
  constructor(private readonly db: PrismaClient) {}
  private async authorize(id: string, actor: StaffUserData, write = false) {
    if (
      !write &&
      actor.grants?.some(
        (g) => !g.outletId && g.propertyId === id && g.tasks.includes('information.print'),
      )
    )
      return;
    const roles = actor.roles.filter(
      (r) => (r.role === 'group_admin' && !r.outletId) || (!write && r.role === 'property_admin'),
    );
    const scoped = await resolveStaffTenantScope(this.db, roles);
    if (!scoped.propertyIds.has(id))
      throw new ForbiddenException('Guest information is outside your access.');
  }
  private async settings(id: string): Promise<GuestCardSettings> {
    const row = await this.db.property.findUnique({
      where: { id },
      select: {
        name: true,
        baseCurrency: true,
        guestInformationCard: true,
        guestInformationRevision: true,
      },
    });
    if (!row) throw new NotFoundException('Hotel not found');
    return {
      propertyName: row.name,
      currency: row.baseCurrency,
      revision: row.guestInformationRevision,
      card:
        row.guestInformationCard === null
          ? blankGuestCard()
          : GuestCardSchema.parse(row.guestInformationCard),
    };
  }
  @Get()
  @AllowTask('information.print')
  @Header('Cache-Control', 'private, no-store')
  async read(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: StaffUserData) {
    await this.authorize(id, actor);
    return this.settings(id);
  }
  @Put()
  @Roles('group_admin')
  async save(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(SaveGuestCardSchema)) input: z.infer<typeof SaveGuestCardSchema>,
  ) {
    await this.authorize(id, actor, true);
    if (!input.card.contacts.length && !input.card.notices.length)
      throw new BadRequestException('Add a contact or notice before saving.');
    await this.db.$transaction(async (tx) => {
      const result = await tx.property.updateMany({
        where: { id, guestInformationRevision: input.expectedRevision },
        data: { guestInformationCard: input.card, guestInformationRevision: { increment: 1 } },
      });
      if (!result.count)
        throw new ConflictException(
          'Another administrator saved this card. Reload the latest version before saving.',
        );
      await tx.auditLog.create({
        data: {
          propertyId: id,
          actorId: actor.id,
          actorType: 'staff',
          targetType: 'property',
          targetId: id,
          action: 'guest_information.updated',
          after: {
            revision: input.expectedRevision + 1,
            design: input.card.design,
            contacts: input.card.contacts.length,
            notices: input.card.notices.length,
          },
        },
      });
    });
    return { revision: input.expectedRevision + 1 };
  }
  private async artwork(id: string, card: GuestCard, propertyName: string) {
    const asset = await this.db.brandAsset.findUnique({
      where: { propertyId_kind: { propertyId: id, kind: 'logo' } },
      select: { data: true },
    });
    const logo = asset ? await guestCardLogo(asset.data) : undefined;
    return guestCardPages(card, propertyName, logo);
  }
  private page(pages: string[], page: number) {
    const svg = pages[page - 1];
    if (!svg) throw new BadRequestException('Choose an available page.');
    return svg;
  }
  @Post('preview')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Roles('group_admin')
  async preview(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(GuestCardSchema)) card: GuestCard,
    @Query(new ZodValidationPipe(GuestCardPrintQuery)) query: z.infer<typeof GuestCardPrintQuery>,
  ) {
    await this.authorize(id, actor, true);
    const { propertyName } = await this.settings(id);
    const pages = await this.artwork(id, card, propertyName);
    return {
      svg: paperPreview(this.page(pages, query.page), query.paper),
      pages: pages.length,
      page: query.page,
    };
  }
  @Get('print')
  @AllowTask('information.print')
  async print(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Query(new ZodValidationPipe(GuestCardPrintQuery)) query: z.infer<typeof GuestCardPrintQuery>,
    @Res() reply: FastifyReply,
  ) {
    await this.authorize(id, actor);
    const data = await this.settings(id);
    if (query.revision !== undefined && query.revision !== data.revision)
      throw new ConflictException('The published card changed. Reload the print page.');
    if (!data.card.contacts.length && !data.card.notices.length)
      throw new BadRequestException('Publish at least one contact or notice first.');
    const pages = await this.artwork(id, data.card, data.propertyName);
    const svg = this.page(pages, query.page);
    reply.header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff');
    if (query.format === 'preview')
      return reply.send({
        svg: paperPreview(svg, query.paper),
        pages: pages.length,
        page: query.page,
      });
    const bytes = await exportGuestCard(pages, query.format, query.paper, query.page - 1);
    const ext = query.format === 'jpeg' ? 'jpg' : query.format;
    return reply
      .type(query.format === 'pdf' ? 'application/pdf' : 'image/' + query.format)
      .header(
        'Content-Disposition',
        'attachment; filename="guest-information-' +
          query.paper +
          (query.format === 'pdf' ? '' : '-p' + query.page) +
          '.' +
          ext +
          '"',
      )
      .send(bytes);
  }
}
