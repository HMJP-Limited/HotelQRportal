import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import {
  BrandAssetKindSchema,
  BrandAssetUploadSchema,
  BrandRevisionSchema,
  UpdateBrandSettingsSchema,
} from '@hotelqr/contracts';
import type { BrandAssetKind, BrandAssetUpload, UpdateBrandSettings } from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { BrandService } from './brand.service.js';

@Controller('api/v1/admin/properties/:propertyId/brand')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin', 'property_admin')
export class BrandController {
  constructor(private readonly brands: BrandService) {}
  @Get()
  read(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.brands.read(propertyId, actor);
  }
  @Put()
  update(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body(new ZodValidationPipe(UpdateBrandSettingsSchema)) body: UpdateBrandSettings,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.brands.update(propertyId, body, actor);
  }
  @Post('assets/:kind')
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  upload(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('kind', new ZodValidationPipe(BrandAssetKindSchema)) kind: BrandAssetKind,
    @Body(new ZodValidationPipe(BrandAssetUploadSchema)) body: BrandAssetUpload,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.brands.upload(propertyId, kind, body, actor);
  }
  @Delete('assets/:kind')
  remove(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('kind', new ZodValidationPipe(BrandAssetKindSchema)) kind: BrandAssetKind,
    @Body(new ZodValidationPipe(BrandRevisionSchema)) body: { expectedRevision: number },
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.brands.remove(propertyId, kind, body, actor);
  }
  @Get('kit')
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  async kit(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() actor: StaffUserData,
    @Res() reply: FastifyReply,
  ) {
    const bytes = await this.brands.kit(propertyId, actor);
    return reply
      .header('Cache-Control', 'no-store')
      .header('Content-Disposition', 'attachment; filename="hotelqr-brand-kit.zip"')
      .type('application/zip')
      .send(bytes);
  }
}

@Controller('api/v1/brand-assets')
export class BrandAssetController {
  constructor(private readonly brands: BrandService) {}
  @Get(':propertyId/:kind/:filename')
  async image(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('kind', new ZodValidationPipe(BrandAssetKindSchema)) kind: BrandAssetKind,
    @Param('filename') filename: string,
    @Res() reply: FastifyReply,
  ) {
    const asset = await this.brands.image(propertyId, kind, filename);
    return reply
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .header('ETag', `"${asset.sha256}"`)
      .type(asset.contentType)
      .send(Buffer.from(asset.data));
  }
}
