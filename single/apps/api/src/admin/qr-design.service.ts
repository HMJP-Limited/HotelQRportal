import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { QrCardDesignSchema, UpdateQrDesignSchema } from '@hotelqr/contracts';
import type { UpdateQrDesign, QrDesignPreviewQuery } from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { buildQrSvg } from './qr-artwork.js';
import { resolveArtworkBrand } from './brand-artwork.js';

@Injectable()
export class QrDesignService {
  constructor(private readonly prisma: PrismaClient) {}

  async authorize(propertyId: string, actor: StaffUserData, outletId?: string) {
    if (
      actor.grants?.some(
        (g) => g.propertyId === propertyId && !g.outletId && g.tasks.includes('qr.print'),
      )
    )
      return;
    if (
      actor.roles.some(
        (role) =>
          ['group_admin', 'property_admin'].includes(role.role) &&
          role.propertyId === propertyId &&
          (!role.outletId || role.outletId === outletId),
      )
    )
      return;
    const anchors = actor.roles
      .filter((role) => role.role === 'group_admin' && !role.outletId)
      .map((role) => role.propertyId);
    if (anchors.length) {
      const target = await this.prisma.property.findUnique({
        where: { id: propertyId },
        select: { groupId: true },
      });
      if (
        target?.groupId &&
        (await this.prisma.property.count({
          where: { id: { in: anchors }, groupId: target.groupId },
        }))
      )
        return;
    }
    throw new ForbiddenException('Hotel administrator access is required for this property');
  }

  async authorizeOutlet(outletId: string, actor: StaffUserData) {
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      select: { propertyId: true },
    });
    if (!outlet) throw new NotFoundException('Outlet not found');
    await this.authorize(outlet.propertyId, actor, outletId);
  }

  async authorizeToken(tokenId: string, actor: StaffUserData) {
    const token = await this.prisma.qrToken.findUnique({
      where: { id: tokenId },
      select: { outletId: true },
    });
    if (!token) throw new NotFoundException('QR card not found');
    await this.authorizeOutlet(token.outletId, actor);
  }

  async read(propertyId: string, actor: StaffUserData) {
    await this.authorize(propertyId, actor);
    const property = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');
    return {
      propertyId,
      activeDesign: QrCardDesignSchema.parse(property.qrCardDesign),
      revision: property.qrCardDesignRevision,
    };
  }

  async update(propertyId: string, input: UpdateQrDesign, actor: StaffUserData) {
    if (!actor.roles.some((role) => role.role === 'group_admin' && !role.outletId)) {
      throw new ForbiddenException(
        'Only the Hotel Super Admin can select the active QR card design.',
      );
    }
    const data = UpdateQrDesignSchema.parse(input);
    await this.authorize(propertyId, actor);
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.property.findUnique({ where: { id: propertyId } });
      if (!before) throw new NotFoundException('Property not found');
      if (before.qrCardDesignRevision !== data.expectedRevision) throw this.stale();
      if (before.qrCardDesign === data.design)
        return { propertyId, activeDesign: data.design, revision: before.qrCardDesignRevision };
      const changed = await tx.property.updateMany({
        where: { id: propertyId, qrCardDesignRevision: data.expectedRevision },
        data: { qrCardDesign: data.design, qrCardDesignRevision: { increment: 1 } },
      });
      if (changed.count !== 1) throw this.stale();
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          action: 'admin.qr.design.updated',
          targetType: 'property',
          targetId: propertyId,
          before: { design: before.qrCardDesign, revision: before.qrCardDesignRevision },
          after: { design: data.design, revision: before.qrCardDesignRevision + 1 },
        },
      });
      return { propertyId, activeDesign: data.design, revision: before.qrCardDesignRevision + 1 };
    });
  }

  async preview(propertyId: string, input: QrDesignPreviewQuery, actor: StaffUserData) {
    await this.authorize(propertyId, actor);
    const property = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');
    return {
      design: input.design,
      svg: await buildQrSvg(
        {
          label: input.type === 'room' ? 'Room 001' : 'Table 1',
          outletName: input.type === 'room' ? 'Rooms' : 'Restaurant',
          type: input.type,
          placement: input.type === 'room' ? 'nightstand' : 'table_tent',
          url: 'https://example.invalid/hotelqr-design-preview',
        },
        await resolveArtworkBrand(this.prisma, property),
        input.design,
        true,
      ),
    };
  }

  private stale() {
    return new ConflictException({
      error: {
        code: 'QR_DESIGN_CONFLICT',
        message: 'The active design changed. Review the latest setting and save again.',
      },
    });
  }
}
